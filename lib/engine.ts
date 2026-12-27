import { parse as parsePartial } from "partial-json";
import type { z } from "zod";
import { callJson, FriendlyError, MODEL_FAST, MODEL_JUDGE, streamJson, usesLocalAi } from "./anthropic";
import { discardedCount, finaliseScore, isTooShort, sentencesIn, tooShortScore } from "./checks";
import {
  judgeOutput,
  judgePrompt,
  matchOutput,
  matchPrompt,
  onePointOutput,
  onePointPrompt,
  opponentOutput,
  opponentPrompt,
  ParseOutput,
  overallOutput,
  parsePrompt,
  bare,
  pointsOutput,
  pointsPrompt,
  reviewOutput,
  reviewPrompt,
  STILL_PROMPT,
  stillOutput,
} from "./prompts";
import {
  LIMITS,
  OPPONENT_IDS,
  OpeningSchema,
  ParseResultSchema,
  type Opening,
  type OpeningDraft,
  type OpponentRequest,
  type ParseRequest,
  type Point,
  type PointsRequest,
  type Review,
  type ReviewRequest,
  type ParseResult,
  type Score,
  type ScoreRequest,
} from "./types";

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

function toDraft(text: string): OpeningDraft | null {
  let p: Partial<z.infer<ReturnType<typeof opponentOutput>>>;
  try {
    p = parsePartial(text);
  } catch {
    return null;
  }
  if (!p?.motionAccepted) return null;
  return {
    steelman: p.steelman,
    intro: p.intro,
    claims: OPPONENT_IDS.flatMap((id) =>
      p.claims?.[id]?.headline ? [{ id, text: p.claims[id].headline, speech: p.claims[id].speech ?? "" }] : [],
    ),
    closing: p.closing,
  };
}

export async function generateOpening(
  req: OpponentRequest,
  onDraft: (draft: OpeningDraft) => void = () => {},
  signal?: AbortSignal,
): Promise<Opening> {
  const ids = OPPONENT_IDS.slice(0, req.points.length || 3);
  let last = 0;
  const out = await streamJson({
    model: MODEL_FAST,
    ...opponentPrompt(req),
    schema: opponentOutput(ids),
    temperature: 0.7,
    signal,
    onText(text) {
      if (Date.now() - last < 60) return;
      last = Date.now();
      const draft = toDraft(text);
      if (draft) onDraft(draft);
    },
  });
  if (!out.motionAccepted) {
    throw new FriendlyError(out.declineReason || "That motion won't work here. Try a debatable policy question.", 422);
  }
  const opening = OpeningSchema.safeParse({
    steelman: req.steelman ? clip(out.steelman, 1200) : "",
    intro: clip(out.intro, 800),
    claims: ids.map((id) => ({
      id,
      speaker: "opponent",
      text: clip(out.claims[id].headline, 600),
      speech: clip(out.claims[id].speech, 1200),
      targets: [],
      warrant: clip(out.claims[id].warrant, 800) || null,
      evidence: usesLocalAi()
        ? { type: "none", text: "", verifiable: false }
        : { ...out.claims[id].evidence, text: clip(out.claims[id].evidence.text, 600) },
    })),
    closing: clip(out.closing, 800),
    strongestClaimId: out.strongestClaimId,
  });
  if (!opening.success) throw new FriendlyError("The opponent lost their notes. Start the round again.");
  return opening.data;
}

/** For small models: the sentences are cut in code, and the model only says what each one answers. */
async function matchSentences(req: ParseRequest, signal?: AbortSignal): Promise<z.infer<typeof ParseOutput>> {
  const said = sentencesIn(req.rebuttal, LIMITS.maxUserClaims);
  const { sentences } = await callJson({
    model: MODEL_FAST,
    ...matchPrompt(req, said),
    schema: matchOutput(
      req.opponentClaims.map((c) => c.id),
      said.length,
    ),
    temperature: 0,
    signal,
  });
  return {
    claims: said.map((text, i) => {
      const { answers, also_answers, has_reason, reason, support, checkable } = sentences[`U${i + 1}`];
      const given = has_reason === "yes";
      return {
        text,
        quote: text,
        targets: given ? [answers, also_answers].filter((a) => a !== "none") : [],
        warrant: given ? reason : null,
        evidence: { type: support, text: support === "none" ? "" : text, verifiable: checkable === "yes" },
      };
    }),
  };
}

export async function parseRebuttal(req: ParseRequest, signal?: AbortSignal): Promise<ParseResult> {
  if (isTooShort(req.rebuttal)) return { claims: [] };
  const out = usesLocalAi()
    ? await matchSentences(req, signal)
    : await callJson({ model: MODEL_FAST, ...parsePrompt(req), schema: ParseOutput, signal });
  return ParseResultSchema.parse({
    claims: out.claims
      .filter((c) => c.text.trim())
      .slice(0, LIMITS.maxUserClaims)
      .map((c, i) => ({
        id: `U${i + 1}`,
        speaker: "user",
        quote: clip(c.quote, 1200),
        text: clip(c.text, 600),
        // Only points that are really on the table.
        targets: [...new Set(c.targets)].filter((t) => req.opponentClaims.some((o) => o.id === t)),
        warrant: c.warrant ? clip(c.warrant, 800) : null,
        evidence: { ...c.evidence, text: clip(c.evidence.text, 600) },
      })),
  });
}

type Verdicts = z.infer<ReturnType<typeof judgeOutput>>;

/** The same judgement in short steps, for models that cannot hold the whole brief at once. */
async function judgeInSteps(req: ScoreRequest, signal?: AbortSignal): Promise<Verdicts> {
  const points: Partial<Verdicts["points"]> = {};
  const decided: string[] = [];
  for (const claim of req.opponentClaims) {
    const p = await callJson({
      model: MODEL_JUDGE,
      ...onePointPrompt(req, claim),
      schema: onePointOutput(req),
      signal,
    });
    points[claim.id] = { ...p, stronger: bare(p.stronger) };
    const answered = req.userClaims.some((c) => c.targets.includes(claim.id));
    const better = !answered || p.better === "opponent" ? "the opponent" : p.better === "you" ? "the user" : "neither";
    decided.push(`"${claim.text}": better argument: ${better}. ${answered ? p.why : "The user never answered it."}`);
  }
  const rest = await callJson({
    model: MODEL_JUDGE,
    ...judgePrompt(req, decided.join("\n")),
    schema: overallOutput,
    signal,
  });
  return { ...rest, points } as Verdicts;
}

export async function scoreRebuttal(req: ScoreRequest, signal?: AbortSignal): Promise<Score> {
  const ids = req.opponentClaims.map((c) => c.id);
  if (isTooShort(req.rebuttal)) return tooShortScore(req.rebuttal, ids);
  if (usesLocalAi()) return finaliseScore(await judgeInSteps(req, signal), req.rebuttal, req.userClaims, ids, true);
  const judge = async () =>
    finaliseScore(
      await callJson({ model: MODEL_JUDGE, ...judgePrompt(req), schema: judgeOutput(ids), signal }),
      req.rebuttal,
      req.userClaims,
      ids,
    );
  const first = await judge();
  if (!discardedCount(first)) return first;
  // A quote could not be found in the rebuttal. Judge once more and keep the better-supported result.
  const second = await judge().catch(() => first);
  const best = discardedCount(second) < discardedCount(first) ? second : first;
  if (discardedCount(best) === 4) throw new FriendlyError("The judge could not back up its scores. Try again.");
  return best;
}

export async function writePoints(req: PointsRequest, signal?: AbortSignal): Promise<Omit<Point, "id">[]> {
  const out = await callJson({
    model: MODEL_FAST,
    ...pointsPrompt(req),
    schema: pointsOutput(req.motion, usesLocalAi()),
    temperature: 0.7,
    signal,
  });
  if (!out.accepted || !out.points.length) {
    throw new FriendlyError(out.declineReason || "That can't be argued both ways. Try wording it as a question.", 422);
  }
  return out.points.slice(0, req.own ? 1 : 4).map((p) => ({
    title: clip(p.title, 160),
    caseFor: clip(bare(p.caseFor), 700),
    caseAgainst: clip(bare(p.caseAgainst), 700),
    own: !!req.own,
  }));
}

/** Pictures fill a small model's memory, so it sees a few of them, one at a time. */
async function reviewInSteps(req: ReviewRequest, signal?: AbortSignal): Promise<Review> {
  const review = await reviewDelivery({ ...req, stills: [] }, signal);
  const n = Math.min(3, req.stills.length);
  for (let i = 0; i < n; i++) {
    const still = req.stills[Math.floor(((i + 0.5) * req.stills.length) / n)];
    const { visible, note } = await callJson({
      model: MODEL_JUDGE,
      system: STILL_PROMPT,
      prompt: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: still.jpeg } },
        { type: "text", text: "Describe the speaker in this picture." },
      ],
      schema: stillOutput,
      signal,
    });
    review.moments.push({ at: still.at, note: `${visible} ${note}` });
  }
  return review;
}

/** What the measurements, and any stills the user shared, say about the delivery. Nothing is stored. */
export async function reviewDelivery(req: ReviewRequest, signal?: AbortSignal): Promise<Review> {
  if (usesLocalAi() && req.stills.length) return reviewInSteps(req, signal);
  const { system, prompt } = reviewPrompt(req);
  const images = req.stills.flatMap((s, i) => [
    { type: "text" as const, text: `Still ${i + 1}` },
    { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: s.jpeg } },
  ]);
  const out = await callJson({
    model: MODEL_JUDGE,
    system,
    prompt: [...images, { type: "text", text: prompt }],
    schema: reviewOutput(req.skills, images.length > 0),
    signal,
  });
  const moments = (out as { moments?: { still: number; note: string }[] }).moments ?? [];
  return {
    summary: out.summary,
    skills: out.skills,
    // Drop anything that points at a still that was never sent.
    moments: moments.flatMap((m) => {
      const still = req.stills[m.still - 1];
      return still ? [{ at: still.at, note: m.note }] : [];
    }),
    strength: out.strength,
    improve: out.improve,
  };
}
