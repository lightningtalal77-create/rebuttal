import { SKILL_LABEL, DIMENSION_LABEL } from "./labels";
import { SKILLS, type Skill } from "./presence";
import { DIMENSIONS, type Dimension } from "./types";
import type { PastRound } from "./history";

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const RECENT = 5;

export type Average = { key: string; label: string; value: number; change: number | null };

/** Average over the last five debates that measured it, on a 0 to 100 scale, against everything before. */
function average(key: string, label: string, values: number[]): Average[] {
  if (!values.length) return [];
  const recent = mean(values.slice(0, RECENT));
  const before = values.slice(RECENT);
  return [
    { key, label, value: Math.round(recent), change: before.length >= 2 ? Math.round(recent - mean(before)) : null },
  ];
}

/** Everything the track record page shows. Rounds come newest first. */
export function summarise(rounds: PastRound[]) {
  const results = rounds.flatMap((r) => r.points.map((p) => p.result));
  const count = (...xs: string[]) => results.filter((r) => xs.includes(r)).length;
  const argument = DIMENSIONS.flatMap((d: Dimension) =>
    average(
      d,
      DIMENSION_LABEL[d],
      rounds.flatMap((r) => (r.skills ? [r.skills[d] * 25] : [])),
    ),
  );
  const delivery = SKILLS.flatMap((s: Skill) =>
    average(
      s,
      SKILL_LABEL[s],
      rounds.flatMap((r) => r.delivery?.skills[s] ?? []),
    ),
  );
  const lowest = [...argument, ...delivery].sort((a, b) => a.value - b.value)[0];
  return {
    trend: rounds.map((r, i) => ({ n: rounds.length - i, total: r.total, motion: r.motion })).reverse(),
    points: {
      won: count("won"),
      contested: count("contested"),
      lost: count("lost", "unanswered"),
      all: results.length,
    },
    argument,
    delivery,
    focus: lowest && lowest.value < 85 ? lowest : null,
  };
}
