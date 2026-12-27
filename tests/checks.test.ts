import assert from "node:assert/strict";
import { test } from "node:test";
import { clampMomentum, coverage, finaliseScore, isTooShort, locate, sentencesIn, tooShortScore } from "../lib/checks";
import { rateLimit } from "../lib/rateLimit";
import { ClaimSchema, ParseRequestSchema, ScoreSchema, type Claim } from "../lib/types";

const IDS = ["O1", "O2", "O3"] as const;
const rebuttal = "Phones don’t teach self-control.  Schools in France removed them, and lessons went on.";

const claim = (targets: string[], verifiable = true): Claim =>
  ClaimSchema.parse({
    id: "U1",
    speaker: "user",
    text: "x",
    targets,
    warrant: null,
    evidence: { type: "example", text: "France", verifiable },
  });

const RATED = { won: [7, 4], contested: [6, 5], lost: [3, 7] } as const;
const point = (result: "won" | "contested" | "lost") => ({
  theirs: "t",
  yours: "y",
  why: "w",
  better: ({ won: "you", contested: "even", lost: "opponent" } as const)[result],
  yourRating: RATED[result][0] as number,
  theirRating: RATED[result][1] as number,
  stronger: "s",
});
const raw = (over = {}) => ({
  points: { O1: point("won"), O2: point("won"), O3: point("lost"), O4: point("won"), O5: point("won") },
  responsiveness: { quote: "Phones don't teach self-control", rationale: "r", score: 4 as const },
  logic: { quote: "lessons went on", rationale: "r", score: 2 as const },
  evidence: { quote: "Schools in France removed them", rationale: "r", score: 4 as const },
  impact: { quote: "", rationale: "r", score: 0 as const },
  fallacies: [],
  winner: "you" as const,
  verdict: "v",
  momentumDelta: 30,
  biggestStrength: "a",
  biggestMiss: "b",
  nextStep: "c",
  ...over,
});

test("quotes match through curly quotes and spacing, and come back as the user's own text", () => {
  const at = locate("phones don't teach self-control. Schools", rebuttal)!;
  assert.equal(rebuttal.slice(at.start, at.end), "Phones don’t teach self-control.  Schools");
});

test("quotes that are reworded, partial words or empty do not match", () => {
  assert.equal(locate("Phones never teach self-control", rebuttal), null);
  assert.equal(locate("hones", rebuttal), null);
  assert.equal(locate("  ", rebuttal), null);
  assert.equal(locate("(.*)", rebuttal), null);
});

test("a dimension with an invented quote is discarded", () => {
  const s = finaliseScore(
    raw({ logic: { quote: "never said", rationale: "r", score: 4 } }),
    rebuttal,
    [claim(["O1"])],
    IDS,
  );
  assert.deepEqual([s.logic.score, s.logic.discarded, s.logic.quote], [0, true, ""]);
  assert.equal(s.responsiveness.discarded, false);
});

test("a score above 0 with no quote is discarded", () => {
  const s = finaliseScore(raw({ impact: { quote: "", rationale: "r", score: 3 } }), rebuttal, [claim(["O1"])], IDS);
  assert.equal(s.impact.discarded, true);
});

test("coverage is round(4 * answered / total) and lists what was dropped", () => {
  assert.deepEqual(coverage([], IDS), { score: 0, dropped: ["O1", "O2", "O3"] });
  assert.deepEqual(coverage([claim(["O1"]), claim(["O1"])], IDS), { score: 1, dropped: ["O2", "O3"] });
  assert.deepEqual(coverage([claim(["O1", "O3"])], IDS), { score: 3, dropped: ["O2"] });
  assert.deepEqual(coverage([claim(["O1", "O2", "O3"])], IDS), { score: 4, dropped: [] });
});

test("evidence is capped at 2 when nothing is checkable", () => {
  assert.equal(finaliseScore(raw(), rebuttal, [claim(["O1"], false)], IDS).evidence.score, 2);
  assert.equal(finaliseScore(raw(), rebuttal, [claim(["O1"], true)], IDS).evidence.score, 4);
});

test("responsiveness is 0 when no opposing claim was answered", () => {
  assert.equal(finaliseScore(raw(), rebuttal, [claim([])], IDS).responsiveness.score, 0);
});

test("fallacy spans that are not in the rebuttal are removed", () => {
  const f = (span: string) => ({ type: "straw man" as const, span, explanation: "e" });
  const s = finaliseScore(raw({ fallacies: [f("made up"), f("Schools in France")] }), rebuttal, [claim(["O1"])], IDS);
  assert.deepEqual(
    s.fallacies.map((x) => x.span),
    ["Schools in France"],
  );
});

test("momentum is clamped and whole", () => {
  assert.deepEqual(
    [clampMomentum(400), clampMomentum(-101), clampMomentum(12.4), clampMomentum(NaN)],
    [100, -100, 12, 0],
  );
});

test("very short rebuttals score 0 everywhere without a model", () => {
  assert.equal(isTooShort("   "), true);
  assert.equal(isTooShort("That is simply wrong"), true);
  assert.equal(isTooShort(rebuttal), false);
  const s = ScoreSchema.parse(tooShortScore("No.", IDS));
  assert.equal(s.droppedClaimIds.length, 3);
  assert.match(s.logic.rationale, /Only 1 word:/);
});

test("over-long rebuttals are refused", () => {
  const r = ParseRequestSchema.shape.rebuttal.safeParse("a".repeat(2001));
  assert.equal(r.success, false);
});

test("rate limiter blocks past the limit and recovers after the window", () => {
  for (let i = 0; i < 3; i++) assert.equal(rateLimit("ip", 3, 1000 + i).ok, true);
  const blocked = rateLimit("ip", 3, 2000);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter > 0);
  assert.equal(rateLimit("other", 3, 2000).ok, true);
  assert.equal(rateLimit("ip", 3, 1000 + 11 * 60_000).ok, true);
});

test("a point that was never answered cannot be won, whatever the judge says", () => {
  const s = finaliseScore(raw(), rebuttal, [claim(["O1"])], IDS);
  assert.deepEqual(
    s.points.map((p) => p.result),
    ["won", "unanswered", "unanswered"],
  );
});

test("coverage works for one point and for five", () => {
  assert.equal(coverage([claim(["O1"])], ["O1"]).score, 4);
  assert.deepEqual(coverage([claim(["O1", "O5"])], ["O1", "O2", "O3", "O4", "O5"]), {
    score: 2,
    dropped: ["O2", "O3", "O4"],
  });
});

test("the ratings, the result and the reasons always agree", () => {
  const judge = (over: object) =>
    finaliseScore(
      raw({ points: { ...raw().points, O1: { ...point("won"), ...over } } }),
      rebuttal,
      [claim(["O1", "O2", "O3"])],
      IDS,
    ).points[0];
  const pick = (over: object) => {
    const p = judge(over);
    return [p.result, p.yourRating, p.theirRating];
  };
  assert.deepEqual(pick({ better: "you", yourRating: 7, theirRating: 4 }), ["won", 7, 4]);
  assert.deepEqual(pick({ better: "you", yourRating: 6, theirRating: 6 }), ["won", 7, 6]);
  assert.deepEqual(pick({ better: "opponent", yourRating: 10, theirRating: 10 }), ["lost", 9, 10]);
  // The judge named one side and rated the other higher, so it was torn.
  assert.deepEqual(pick({ better: "you", yourRating: 4, theirRating: 8 }), ["contested", 6, 6]);
  assert.deepEqual(pick({ better: "even", yourRating: 5, theirRating: 6 }), ["contested", 6, 6]);
  assert.deepEqual(pick({ better: "you", yourRating: 99, theirRating: -3 }), ["won", 10, 0]);
});

test("the verdict never names a winner that the points do not", () => {
  const all = [claim(["O1", "O2", "O3"])];
  const won = finaliseScore(raw({ verdict: "You won on O1." }), rebuttal, all, IDS);
  assert.equal(won.verdict, "You won on their first point.");
  const clash = finaliseScore(raw({ winner: "opponent", verdict: "They won." }), rebuttal, all, IDS);
  assert.match(clash.verdict, /^You had the better argument on 2 of 3 points\./);
});

test("sentences are cut without breaking numbers, and short ones stay with their neighbour", () => {
  assert.deepEqual(sentencesIn("It costs 1.5 times more. Who pays? Poor families pay for it.", 6), [
    "It costs 1.5 times more. Who pays?",
    "Poor families pay for it.",
  ]);
  const long = Array.from({ length: 11 }, (_, i) => `This is sentence number ${i}.`).join(" ");
  const cut = sentencesIn(long, 6);
  assert.equal(cut.length, 6);
  assert.equal(cut.join(" "), long);
  assert.deepEqual(sentencesIn("no full stops at all here", 6), ["no full stops at all here"]);
});

test("a small model cannot give top marks to a speech whose arguments it rated low", () => {
  const points = { ...raw().points, O1: point("lost"), O2: point("lost"), O3: point("lost") };
  const all = [claim(["O1", "O2", "O3"])];
  const s = finaliseScore(raw({ points }), rebuttal, all, IDS, true);
  assert.deepEqual([s.responsiveness.score, s.logic.score], [1, 1]);
  assert.equal(finaliseScore(raw({ points }), rebuttal, all, IDS).responsiveness.score, 4);
});
