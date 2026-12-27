import type { Score } from "./types";

/**
 * How the room leans. Built only from the judge's result on each point, so that the hall, the
 * headline and the list of points can never disagree.
 */
export function roomVote(score: Pick<Score, "points">) {
  const n = score.points.length || 1;
  // Level on points, so the quality of the arguments decides.
  const margin = score.points.reduce((sum, p) => sum + p.yourRating - p.theirRating, 0);
  const count = (...r: string[]) => score.points.filter((p) => r.includes(p.result)).length;
  const yes = count("won");
  const part = count("contested");
  const no = count("lost", "unanswered");
  const headline =
    yes > no
      ? yes === n
        ? "You won every point"
        : "The room is with you"
      : no > yes
        ? no === n
          ? "Your opponent held every point"
          : "The room is with your opponent"
        : margin > 0
          ? "A close debate, and you edged it"
          : margin < 0
            ? "A close debate, and they edged it"
            : "The room is split";
  const leader = yes > no || (yes === no && margin > 0) ? "you" : no > yes || margin < 0 ? "opponent" : "even";
  return { yes: yes / n, part: part / n, no: no / n, counts: { yes, part, no }, headline, leader };
}
export type RoomVote = ReturnType<typeof roomVote>;
