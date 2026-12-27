"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildDelivery, describeFacts, type Delivery, type Recording } from "./delivery";
import { saveRound } from "./history";
import { SKILLS } from "./presence";
import { LIMITS } from "./types";
import type {
  Opening,
  OpeningDraft,
  OpponentFrame,
  OpponentRequest,
  ParseResult,
  Review,
  Score,
  UserClaim,
} from "./types";

export type Phase = "setup" | "opening" | "rebuttal" | "parsing" | "scoring" | "done";
export type RoundConfig = OpponentRequest;
/** What the camera and microphone measured, with the words as they were first heard. */
export type Performance = {
  recording: Recording;
  heard: string;
  stills: { at: number; jpeg: string }[];
  /** Whether the AI may see the stills. */
  share: boolean;
};

type Round = {
  id: number;
  phase: Phase;
  config: RoundConfig | null;
  draft: OpeningDraft | null;
  opening: Opening | null;
  rebuttal: string;
  claims: UserClaim[] | null;
  score: Score | null;
  performance: Performance | null;
  delivery: Delivery | null;
  /** The written analysis of the delivery. It arrives a little after the results. */
  review: Review | "busy" | null;
  reviewProblem: string | null;
  error: string | null;
};

const EMPTY: Round = {
  id: 0,
  phase: "setup",
  config: null,
  draft: null,
  opening: null,
  rebuttal: "",
  claims: null,
  score: null,
  performance: null,
  delivery: null,
  review: null,
  reviewProblem: null,
  error: null,
};

const OFFLINE = "Could not reach the server. Check your connection, then try again.";

export async function post(path: string, body: unknown, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    throw signal?.aborted ? e : new Error(OFFLINE);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? "The server had a problem. Try again in a moment.");
  }
  return res;
}

async function* readFrames(res: Response): AsyncGenerator<OpponentFrame> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

export function useRound() {
  const [round, setRound] = useState<Round>(EMPTY);
  const request = useRef<AbortController | null>(null);
  const patch = useCallback((p: Partial<Round>) => setRound((r) => ({ ...r, ...p })), []);

  const begin = useCallback(() => {
    request.current?.abort();
    return (request.current = new AbortController()).signal;
  }, []);

  useEffect(() => () => request.current?.abort(), []);

  const start = useCallback(
    async (config: RoundConfig) => {
      const signal = begin();
      window.scrollTo({ top: 0 });
      setRound((r) => ({ ...EMPTY, id: r.id + 1, phase: "opening", config }));
      try {
        for await (const frame of readFrames(await post("/api/opponent", config, signal))) {
          if (signal.aborted) return;
          if (frame.type === "draft") patch({ draft: frame.draft });
          else if (frame.type === "done")
            return patch({ phase: "rebuttal", opening: frame.opening, draft: frame.opening });
          else throw new Error(frame.message);
        }
        throw new Error("The opening was cut off. Try again.");
      } catch (e) {
        if (signal.aborted) return;
        patch({ error: e instanceof TypeError ? OFFLINE : (e as Error).message });
      }
    },
    [begin, patch],
  );

  const analyse = useCallback(
    async (
      about: { delivery: Delivery | null; performance: Performance | null; text: string },
      config: RoundConfig,
      titles: string[],
      signal: AbortSignal,
    ) => {
      const { delivery, performance, text } = about;
      const skills = SKILLS.filter((k) => delivery && delivery.readings[k].score !== null);
      if (!delivery || !skills.length) return;
      // Spread evenly, so that the notes cover the whole speech and not only the start.
      const all = performance?.share ? performance.stills : [];
      const n = Math.min(LIMITS.maxStills, all.length);
      const stills = Array.from({ length: n }, (_, i) => all[Math.floor(((i + 0.5) * all.length) / n)]);
      patch({ review: "busy", reviewProblem: null });
      try {
        const body = {
          stills,
          skills,
          measured: describeFacts(delivery, titles),
          motion: config.motion,
          rebuttal: text,
        };
        patch({ review: await (await post("/api/review", body, signal)).json() });
      } catch (e) {
        if (!signal.aborted) patch({ review: null, reviewProblem: (e as Error).message });
      }
    },
    [patch],
  );

  /** Parse, then score. If scoring fails, trying again reuses the finished parse. */
  const submit = useCallback(
    async (text: string, performance: Performance | null = round.performance) => {
      const { config, opening } = round;
      if (!config || !opening) return;
      const rebuttal = text.trim();
      const signal = begin();
      let claims = round.rebuttal === rebuttal ? round.claims : null;
      const body = { motion: config.motion, userSide: config.userSide, opponentClaims: opening.claims, rebuttal };
      patch({ rebuttal, claims, performance, error: null, phase: claims ? "scoring" : "parsing" });
      try {
        if (!claims) {
          const parsed: ParseResult = await (await post("/api/parse", body, signal)).json();
          claims = parsed.claims;
          patch({ claims, phase: "scoring" });
        }
        const score: Score = await (
          await post("/api/score", { ...body, strongestClaimId: opening.strongestClaimId, userClaims: claims }, signal)
        ).json();
        const delivery = performance && buildDelivery(performance.recording, performance.heard, claims);
        patch({ score, delivery, phase: "done" });
        const titles = opening.claims.map((c, i) => config.points[i] ?? c.text);
        saveRound(config, titles, score, delivery);
        void analyse({ delivery, performance, text: rebuttal }, config, titles, signal);
      } catch (e) {
        if (signal.aborted) return;
        patch({ error: (e as Error).message, phase: "rebuttal" });
      }
    },
    [round, begin, patch, analyse],
  );

  const reviewAgain = useCallback(
    (share = round.performance?.share ?? false) => {
      const { config, opening, performance, delivery, rebuttal } = round;
      if (!config || !opening || !performance) return;
      const changed = { ...performance, share };
      patch({ performance: changed });
      const titles = opening.claims.map((c, i) => config.points[i] ?? c.text);
      void analyse({ delivery, performance: changed, text: rebuttal }, config, titles, begin());
    },
    [round, begin, patch, analyse],
  );

  const reset = useCallback(() => {
    begin();
    setRound((r) => ({ ...EMPTY, id: r.id }));
  }, [begin]);

  return {
    ...round,
    start,
    submit,
    reset,
    reviewAgain: () => reviewAgain(),
    lookAtStills: () => reviewAgain(true),
  };
}
export type RoundState = ReturnType<typeof useRound>;
