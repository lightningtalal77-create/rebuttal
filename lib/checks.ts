import type { z } from "zod";
import type { judgeOutput } from "./prompts";
import {
  LIMITS,
  type Claim,
  type DimensionScore,
  type Fallacy,
  type OpponentId,
  type PointResult,
  type Score,
} from "./types";
import { roomVote } from "./vote";

type Judged = z.infer<ReturnType<typeof judgeOutput>>;

export const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
export const isTooShort = (rebuttal: string) => wordCount(rebuttal) < LIMITS.minWords;

/** Same length as the input, so positions still line up with the original text. */
const fold = (s: string) =>
  s
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s/g, " ")
    .replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * Find a quote in the rebuttal and return the rebuttal's own characters, or null.
 * Only curly quotes, dashes, spacing and ASCII case may differ: the words must match.
 */
export function locate(quote: string, rebuttal: string): { start: number; end: number } | null {
  const words = fold(quote).trim().split(/ +/).filter(Boolean);
  if (!words.length) return null;
  const pattern = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(" +");
  // Word boundaries stop a stray "a" from matching inside another word.
  const match = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "u").exec(fold(rebuttal));
  return match && { start: match.index, end: match.index + match[0].length };
}

const exact = (quote: string, rebuttal: string) => {
  const at = locate(quote, rebuttal);
  return at && rebuttal.slice(at.start, at.end);
};

export function coverage(claims: Pick<Claim, "targets">[], all: readonly OpponentId[]) {
  const addressed = new Set(claims.flatMap((c) => c.targets));
  const dropped = all.filter((id) => !addressed.has(id));
  return { score: Math.round((4 * (all.length - dropped.length)) / all.length), dropped };
}

export const clampMomentum = (n: number) => Math.max(-100, Math.min(100, Math.round(n) || 0));

const clipWords = (s: string, max: number) => {
  const words = s.trim().split(/\s+/);
  return words.length <= max
    ? s.trim()
    : `${words
        .slice(0, max)
        .join(" ")
        .replace(/[,;:.]$/, "")}…`;
};

/** A score above 0 has to point at real words in the rebuttal, otherwise it is thrown out. */
function checkDimension(raw: Judged["logic"], rebuttal: string): DimensionScore {
  const quote = exact(raw.quote, rebuttal);
  if (quote === null && (raw.quote.trim() || raw.score > 0)) {
    return {
      score: 0,
      quote: "",
      rationale: "Not scored: the judge could not back this up with an exact quote from your rebuttal.",
      discarded: true,
    };
  }
  return { score: raw.score, quote: quote ?? "", rationale: clipWords(raw.rationale, 30), discarded: false };
}

const cap = (d: DimensionScore, max: number, why: string): DimensionScore =>
  d.score > max ? { ...d, score: max, rationale: why } : d;

function coverageDimension(claims: Pick<Claim, "targets">[], ids: readonly OpponentId[]) {
  const { score, dropped } = coverage(claims, ids);
  const answered = ids.length - dropped.length;
  return {
    dropped,
    dimension: {
      score,
      quote: "",
      rationale: `You answered ${answered} of ${ids.length} opposing ${ids.length === 1 ? "point" : "points"}. In debate, an unanswered point counts as conceded.`,
      discarded: false,
    } satisfies DimensionScore,
  };
}

/** Cuts a speech into at most `most` sentences. Very short ones stay with the sentence before. */
export function sentencesIn(speech: string, most: number): string[] {
  const out: string[] = [];
  // Full stops inside numbers and abbreviations such as 1.5 and U.S. are not followed by a space and a capital.
  for (const s of speech.trim().split(/(?<=[.!?]["”']?)\s+(?=["“'A-Z0-9])|\n+/)) {
    if (!s.trim()) continue;
    if (out.length && wordCount(s) < 4) out[out.length - 1] += ` ${s.trim()}`;
    else out.push(s.trim());
  }
  while (out.length > most) {
    // Join the shortest neighbours, so that a long speech is still covered from start to finish.
    let at = 0;
    for (let i = 1; i < out.length - 1; i++)
      if (out[i].length + out[i + 1].length < out[at].length + out[at + 1].length) at = i;
    out.splice(at, 2, `${out[at]} ${out[at + 1]}`);
  }
  return out;
}

const NTH = ["first", "second", "third", "fourth", "fifth"];
/** Labels such as O2 and U1 mean nothing to the reader. */
export const plain = (s: string) =>
  s
    .replace(/\(?\bO([1-5])\b\)?/g, (_, n) => `their ${NTH[n - 1]} point`)
    .replace(/\bU([1-9])\b/g, "your answer")
    .replace(/^[a-z]/, (c) => c.toUpperCase());

const rating = (n: number) => Math.max(0, Math.min(10, Math.round(n) || 0));

/** One point, with the ratings and the decision made to agree. */
function judgedPoint(id: OpponentId, p: Judged["points"][OpponentId], dropped: boolean): PointResult {
  const [theirs, stronger] = [plain(p.theirs), plain(p.stronger)];
  const ratings = [rating(p.yourRating), rating(p.theirRating)];
  if (dropped) {
    return {
      id,
      result: "unanswered",
      theirs,
      yours: "You never answered this, so there is no argument of yours to weigh.",
      why: "Theirs is the better argument because it is the only one. An unanswered point counts as conceded.",
      yourRating: 0,
      theirRating: Math.max(1, ratings[1]),
      stronger,
    };
  }
  const [low, high] = [Math.min(...ratings), Math.max(...ratings)];
  const even = Math.round((low + high) / 2);
  const gap = low === high ? (high < 10 ? [low, high + 1] : [low - 1, high]) : [low, high];
  // Ratings that point the other way mean the judge was torn, so neither side gets the point.
  const torn = ratings[0] !== ratings[1] && ratings[0] > ratings[1] !== (p.better === "you");
  const better = p.better === "even" || torn ? "even" : p.better;
  const [yourRating, theirRating] =
    better === "even" ? [even, even] : better === "you" ? [gap[1], gap[0]] : [gap[0], gap[1]];
  const result = better === "even" ? "contested" : better === "you" ? "won" : "lost";
  return { id, result, theirs, yours: plain(p.yours), why: plain(p.why), yourRating, theirRating, stronger };
}

/** The judge's closing words, unless they name a different winner from the points themselves. */
function finalVerdict(raw: Judged, points: PointResult[]) {
  const { leader, counts } = roomVote({ points });
  if (raw.winner === leader && raw.verdict.trim()) return plain(raw.verdict);
  let decisive = [...points].sort(
    (a, b) => Math.abs(b.yourRating - b.theirRating) - Math.abs(a.yourRating - a.theirRating),
  )[0];
  if (decisive.result === "unanswered") decisive = points.find((p) => p.result !== "unanswered") ?? decisive;
  const tally = `You had the better argument on ${counts.yes} of ${points.length} ${points.length === 1 ? "point" : "points"}.`;
  const missed = points.filter((p) => p.result === "unanswered").length;
  return [
    tally,
    missed &&
      `You left ${missed === points.length ? "every point" : missed === 1 ? "one point" : `${missed} points`} unanswered, which counts as conceding.`,
    decisive.result !== "unanswered" && decisive.why,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * `keepInLine` is for small models, which judge two arguments well but then hand out top marks overall.
 * It stops a score for the whole speech from going above what the arguments in it were rated.
 */
export function finaliseScore(
  raw: Judged,
  rebuttal: string,
  claims: Claim[],
  ids: readonly OpponentId[],
  keepInLine = false,
): Score {
  const { dimension, dropped } = coverageDimension(claims, ids);
  // The map decides what was answered. A point nobody answered cannot be won, whatever the judge says.
  const points = ids.map((id) => judgedPoint(id, raw.points[id], dropped.includes(id)));

  const answered = points.filter((p) => p.result !== "unanswered");
  const average = answered.reduce((sum, p) => sum + p.yourRating, 0) / (answered.length || 1);
  const inLine = (d: DimensionScore) =>
    keepInLine
      ? cap(
          d,
          Math.round((average * 4) / 10),
          `Kept in line with your arguments, which averaged ${Math.round(average)} out of 10 on the points you answered.`,
        )
      : d;

  let responsiveness = inLine(checkDimension(raw.responsiveness, rebuttal));
  if (dimension.score === 0)
    responsiveness = cap(responsiveness, 0, "None of your points answered anything the opponent said.");

  let evidence = checkDimension(raw.evidence, rebuttal);
  if (!claims.some((c) => c.evidence.type !== "none" && c.evidence.verifiable))
    evidence = cap(evidence, 2, "Capped at 2: nothing here names a source or example that a listener could check.");

  const fallacies: Fallacy[] = [];
  for (const f of raw.fallacies) {
    const span = exact(f.span, rebuttal);
    if (span) fallacies.push({ type: f.type, span, explanation: plain(f.explanation) });
  }

  return {
    points,
    responsiveness,
    logic: inLine(checkDimension(raw.logic, rebuttal)),
    evidence,
    impact: inLine(checkDimension(raw.impact, rebuttal)),
    coverage: dimension,
    droppedClaimIds: dropped,
    fallacies,
    verdict: finalVerdict(raw, points),
    momentumDelta: clampMomentum(raw.momentumDelta),
    biggestStrength: plain(raw.biggestStrength),
    biggestMiss: plain(raw.biggestMiss),
    nextStep: plain(raw.nextStep),
  };
}

export const discardedCount = (s: Score) =>
  [s.responsiveness, s.logic, s.evidence, s.impact].filter((d) => d.discarded).length;

/** Fixed result for an empty or near-empty rebuttal. No model call. */
export function tooShortScore(rebuttal: string, ids: readonly OpponentId[]): Score {
  const n = wordCount(rebuttal);
  const zero: DimensionScore = {
    score: 0,
    quote: "",
    rationale: `Only ${n} ${n === 1 ? "word" : "words"}: too short to judge.`,
    discarded: false,
  };
  const { dimension, dropped } = coverageDimension([], ids);
  return {
    points: ids.map((id) => ({
      id,
      result: "unanswered",
      theirs: "",
      yours: "You never answered this, so there is no argument of yours to weigh.",
      why: "Theirs is the better argument because it is the only one. An unanswered point counts as conceded.",
      yourRating: 0,
      theirRating: 5,
      stronger: "",
    })),
    responsiveness: zero,
    logic: zero,
    evidence: zero,
    impact: zero,
    coverage: dimension,
    droppedClaimIds: dropped,
    fallacies: [],
    verdict: "Your opponent won, because there was not enough of an answer to weigh against their arguments.",
    momentumDelta: -60,
    biggestStrength: "Nothing to credit yet: there was not enough of an argument to judge.",
    biggestMiss: "Every opposing point went unanswered, so all of them are conceded.",
    nextStep: 'Pick one point and answer it in two sentences: "They said X. That fails because Y."',
  };
}
