import { useSyncExternalStore } from "react";
import type { Delivery } from "./delivery";
import type { Skill } from "./presence";
import { DIMENSIONS, type Dimension, type OpponentRequest, type PointResult, type Score, type Side } from "./types";

const KEY = "rebuttal.record.v2";
const OLD_KEY = "rebuttal.history.v1";
const KEEP = 200;

export type PastRound = {
  at: number;
  motion: string;
  userSide: Side;
  champion: boolean;
  total: number;
  /** Missing on rounds saved before the app kept them. */
  skills: Record<Dimension, number> | null;
  points: { title: string; result: PointResult["result"] }[];
  delivery: { score: number | null; skills: Partial<Record<Skill, number>> } | null;
};

export const total = (s: Score) => DIMENSIONS.reduce((sum, d) => sum + s[d].score, 0);

const NONE: PastRound[] = [];
let cache: PastRound[] | null = null;
const listeners = new Set<() => void>();

const load = (key: string): unknown[] => {
  const data = JSON.parse(localStorage.getItem(key) ?? "[]");
  return Array.isArray(data) ? data : [];
};
const usable = (r: unknown): r is PastRound => {
  const x = r as PastRound;
  return (
    typeof x?.motion === "string" && typeof x.total === "number" && typeof x.at === "number" && Array.isArray(x.points)
  );
};

function read(): PastRound[] {
  if (cache) return cache;
  try {
    const old = load(OLD_KEY).map((r) => ({
      champion: false,
      skills: null,
      points: [],
      delivery: null,
      ...(r as object),
    }));
    cache = [...load(KEY), ...old].filter(usable);
  } catch {
    cache = NONE;
  }
  return cache;
}

function write(rounds: PastRound[]) {
  cache = rounds;
  try {
    localStorage.setItem(KEY, JSON.stringify(rounds));
    localStorage.removeItem(OLD_KEY);
  } catch {
    // Private browsing or full storage: the record just lasts for this visit.
  }
  listeners.forEach((l) => l());
}

export function saveRound(config: OpponentRequest, titles: string[], score: Score, delivery: Delivery | null) {
  const round: PastRound = {
    at: Date.now(),
    motion: config.motion,
    userSide: config.userSide,
    champion: config.persona === "champion",
    total: total(score),
    skills: Object.fromEntries(DIMENSIONS.map((d) => [d, score[d].score])) as Record<Dimension, number>,
    points: score.points.map((p, i) => ({ title: titles[i] ?? p.id, result: p.result })),
    delivery: delivery && {
      score: delivery.score,
      skills: Object.fromEntries(
        Object.entries(delivery.readings).flatMap(([k, r]) => (r.score === null ? [] : [[k, r.score]])),
      ),
    },
  };
  write([round, ...read()].slice(0, KEEP));
}
export const clearHistory = () => write(NONE);

export const useHistory = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    read,
    () => NONE,
  );
