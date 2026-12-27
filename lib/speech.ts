import type { OpeningDraft, OpponentId } from "./types";

/** One breath of the opponent's speech. `part` says which point it belongs to. */
export type Line = { part: "intro" | OpponentId | "closing"; text: string };

const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|U\.S|U\.N|U\.K|No)\.$/;

export function sentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?…]+["'”’)]*(?=\s|$)/g)) {
    const end = m.index + m[0].length;
    const piece = text.slice(from, end).trim();
    if (ABBREVIATION.test(piece)) continue;
    if (piece) out.push(piece);
    from = end;
  }
  const rest = text.slice(from).trim();
  if (rest) out.push(rest);
  return out;
}

/**
 * The lines that are safe to say now. While the speech is still being written, the last
 * sentence may be unfinished, so it is held back. The result only ever grows.
 */
export function linesOf(draft: OpeningDraft | null, finished: boolean): Line[] {
  if (!draft) return [];
  const parts: [Line["part"], string | undefined][] = [
    ["intro", draft.intro],
    ...draft.claims.map((c): [Line["part"], string] => [c.id, c.speech]),
    ["closing", draft.closing],
  ];
  const lines = parts.flatMap(([part, text]) => sentences(text ?? "").map((t) => ({ part, text: t })));
  return finished ? lines : lines.slice(0, -1);
}

/**
 * When each word starts, as a share of the line from 0 to 1. Longer words take longer,
 * and a comma is a short breath. Lines are a few seconds long, so the drift stays small.
 */
export function wordStarts(text: string): number[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weight = words.map((w) => {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, "").length;
    return 1.6 + letters + (/[,;:–—]$/.test(w) ? 4 : 0);
  });
  const sum = weight.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  return weight.map((w) => {
    const start = at / sum;
    at += w;
    return start;
  });
}
