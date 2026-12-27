import { DIMENSIONS, type Dimension, type Score } from "../lib/types";

/** RFC 4180 CSV: quoted fields, doubled quotes, line breaks inside quotes, Excel's BOM. */
export function parseCsv(input: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let field = "";
  let quoted = false;
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') (field += '"'), i++;
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      rows.at(-1)!.push(field);
      field = "";
      if (c === "\n") rows.push([]);
    } else field += c;
  }
  rows.at(-1)!.push(field);
  const [head, ...body] = rows.filter((r) => r.some((f) => f.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

export type Human = Partial<Record<Dimension, number>>;

export function readHuman(row: Record<string, string>): Human {
  const out: Human = {};
  for (const d of DIMENSIONS) {
    const raw = row[`human_score_${d}`];
    if (!raw) continue;
    const n = Number(raw);
    if (!(n >= 0 && n <= 4)) throw new Error(`${row.rebuttal_id}: human_score_${d} is "${raw}". Use a number from 0 to 4.`);
    out[d] = n;
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Pearson's r, or null when there are under 3 pairs or one side never varies. */
export function pearson(pairs: [number, number][]): number | null {
  if (pairs.length < 3) return null;
  const mx = mean(pairs.map((p) => p[0]));
  const my = mean(pairs.map((p) => p[1]));
  let xy = 0, xx = 0, yy = 0;
  for (const [x, y] of pairs) {
    xy += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}

export type Result = { id: string; score: Score; human: Human };

export function compare(results: Result[], dims: readonly Dimension[]) {
  const pairs = results.flatMap((r) =>
    dims.flatMap((d): [number, number][] =>
      r.human[d] === undefined || r.score[d].discarded ? [] : [[r.score[d].score, r.human[d]!]],
    ),
  );
  if (!pairs.length) return null;
  const diffs = pairs.map(([ai, human]) => ai - human);
  return {
    n: pairs.length,
    bias: mean(diffs),
    error: mean(diffs.map(Math.abs)),
    withinOne: mean(diffs.map((d) => (Math.abs(d) <= 1 ? 1 : 0))),
    r: pearson(pairs),
  };
}
