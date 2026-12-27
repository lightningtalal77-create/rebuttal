import assert from "node:assert/strict";
import { test } from "node:test";
import { fillersIn, joinTakes, pitchOf, spanTimes } from "../lib/delivery";
import { band, calibrate, fidgetShare, gestures, handTracks, readPresence, type Baseline } from "../lib/presence";
import { summarise } from "../lib/record";
import { linesOf, sentences, wordStarts } from "../lib/speech";
import type { Frame } from "../lib/vision";
import { roomVote } from "../lib/vote";

const FPS = 20;
/** A person facing the camera, sitting level, hands resting in view. Each test changes one thing. */
const film = (seconds: number, change: (t: number) => Partial<Frame> = () => ({})): Frame[] =>
  Array.from({ length: seconds * FPS }, (_, i) => ({
    t: i / FPS,
    gaze: { x: 3, y: -5 },
    blink: false,
    face: null,
    body: { x: 0.8, y: 0.7, width: 0.5, tilt: 1, neck: 0.6 },
    crossed: false,
    hands: [{ x: 0.7, y: 0.9, shape: "open" as const }],
    ...change(i / FPS),
  }));
const baseline = (): Baseline => {
  const c = calibrate(film(3));
  assert.ok(c.ok);
  return c.baseline;
};
const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

test("eye contact is the share of time spent on the lens, measured from the calibration", () => {
  const away = film(30, (t) => (t % 10 < 4 ? { gaze: { x: 25, y: -5 } } : {}));
  const { facts } = readPresence(away, baseline());
  near(facts!.contact, 60, 3);
  near(facts!.longestAway, 4, 0.3);
  assert.equal(readPresence(film(20), baseline()).facts!.contact, 100);
});

test("blinks and small eye movements do not count as looking away", () => {
  const f = film(20, (t) => ({ blink: t % 3 < 0.2, gaze: { x: 3 + 5 * Math.sin(t * 4), y: t % 3 < 0.2 ? -40 : -5 } }));
  assert.equal(readPresence(f, baseline()).facts!.contact, 100);
});

test("what the camera cannot see is left unscored instead of guessed", () => {
  const r = readPresence(
    film(20, (t) => ({ hands: [], gaze: t % 10 < 6 ? null : { x: 3, y: -5 } })),
    baseline(),
  );
  assert.equal(r.eyes.score, null);
  assert.equal(r.hands.score, null);
  assert.equal(readPresence(film(4), baseline()).posture.score, null);
});

test("posture finds a dropped shoulder, a slouch and crossed arms", () => {
  const body = { x: 0.8, y: 0.7, width: 0.5, tilt: 1, neck: 0.6 };
  const half = (bad: Partial<Frame>) =>
    readPresence(
      film(20, (t) => (t % 4 < 2 ? bad : {})),
      baseline(),
    ).posture;
  for (const [bad, word] of [
    [{ body: { ...body, tilt: 12 } }, /shoulder/],
    [{ body: { ...body, neck: 0.45 } }, /head sank/],
    [{ crossed: true }, /crossed/],
  ] as const) {
    const p = half(bad);
    assert.match(p.value, /(49|50|51)%/);
    assert.match(p.note, word);
  }
});

test("counts gestures, and ignores swaying and trembling", () => {
  // One clear lift of the hand every two seconds.
  const lift = (t: number) => {
    const u = t % 2;
    if (u < 0.4) return 0.3 * Math.sin((u / 0.4) * (Math.PI / 2));
    return u < 0.6 ? 0.3 : 0.3 * Math.max(0, 1 - (u - 0.6) / 1.4);
  };
  const moving = film(20, (t) => ({ hands: [{ x: 0.7, y: 0.9 - lift(t), shape: "open" }] }));
  near(gestures(handTracks(moving)).length, 10, 1);

  const sway = film(20, (t) => {
    const x = 0.1 * Math.sin(t * 3);
    return {
      body: { x: 0.8 + x, y: 0.7, width: 0.5, tilt: 1, neck: 0.6 },
      hands: [{ x: 0.7 + x, y: 0.9, shape: "open" }],
    };
  });
  assert.equal(gestures(handTracks(sway)).length, 0);
  assert.ok(readPresence(sway, baseline()).steadiness.score! < 80);

  const tremble = film(20, (t) => ({ hands: [{ x: 0.7 + 0.004 * Math.sin(t * 50), y: 0.9, shape: "open" }] }));
  assert.equal(gestures(handTracks(tremble)).length, 0);
  assert.equal(fidgetShare(handTracks(tremble)), 0);
});

test("calibration refuses a moving, missing or turned-away face", () => {
  assert.equal(calibrate(film(3, () => ({ gaze: null }))).ok, false);
  assert.equal(calibrate(film(3, () => ({ gaze: { x: 40, y: 0 } }))).ok, false);
  assert.equal(calibrate(film(3, (t) => ({ gaze: { x: 20 * Math.sin(t * 9), y: 0 } }))).ok, false);
  assert.equal(calibrate(film(3).slice(0, 5)).ok, false);
});

test("reads the pitch of a voice, and nothing from silence", () => {
  const tone = (hz: number) =>
    Float32Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / 48000));
  for (const hz of [95, 130, 210, 300]) near(pitchOf(tone(hz), 48000), hz, hz * 0.02);
  assert.equal(pitchOf(new Float32Array(2048), 48000), 0);
});

test("pauses between takes are cut out", () => {
  const rec = {
    frames: film(30),
    baseline: null,
    sound: [],
    marks: [
      { t: 9.9, chars: 50 },
      { t: 29.8, chars: 90 },
    ],
  };
  const joined = joinTakes(rec, [
    [0, 10],
    [20, 30],
  ]);
  near(joined.to - joined.from, 20, 0.2);
  near(joined.marks[1].t - joined.marks[0].t, 9.9, 0.2);
});

test("finds when a quote was spoken", () => {
  const marks = [
    { t: 1, chars: 10 },
    { t: 3, chars: 30 },
    { t: 5, chars: 50 },
  ];
  const span = spanTimes(marks, 0, 10, 30)!;
  near(span[0], 1, 0.01);
  near(span[1], 3, 0.01);
  assert.equal(spanTimes(marks, 0, 10, 80), null);
});

test("hears fillers but not ordinary words", () => {
  assert.ok(fillersIn("um, so uh this matters").length >= 2);
  assert.equal(fillersIn("I like this umbrella policy").length, 0);
});

test("speech splits into sentences without breaking on abbreviations or losing words", () => {
  assert.deepEqual(sentences("Dr. Lee agrees. Does it work? Yes!"), ["Dr. Lee agrees.", "Does it work?", "Yes!"]);
  const draft = { intro: "One. Two.", claims: [{ id: "O1", text: "t", speech: "Three. Fou" }], closing: "" } as never;
  const early = linesOf(draft, false).map((l) => l.text);
  assert.deepEqual(early, ["One.", "Two.", "Three."], "an unfinished sentence waits");
  assert.equal(linesOf(draft, true).length, 4);
  const starts = wordStarts("a longer, sentence here");
  assert.equal(starts.length, 4);
  assert.ok(starts.every((s, i) => i === 0 || s > starts[i - 1]));
});

test("the room's headline always agrees with the points", () => {
  const vote = (...r: string[]) => roomVote({ points: r.map((result, i) => ({ id: `O${i + 1}`, result })) } as never);
  assert.equal(vote("won", "won").headline, "You won every point");
  assert.equal(vote("won", "lost", "contested").headline, "The room is split");
  assert.equal(vote("won", "lost", "unanswered").headline, "The room is with your opponent");
  const v = vote("won", "contested", "lost", "unanswered");
  assert.equal(v.yes + v.part + v.no, 1);
});

test("the track record averages the last five debates against the ones before", () => {
  const round = (logic: number) => ({
    at: 1,
    motion: "m",
    userSide: "for",
    champion: false,
    total: 10,
    delivery: null,
    points: [{ result: "won" }, { result: "unanswered" }],
    skills: { responsiveness: 4, logic, evidence: 4, impact: 4, coverage: 4 },
  });
  const r = summarise([4, 4, 4, 4, 4, 2, 2].map(round) as never);
  assert.equal(r.argument.find((a) => a.key === "logic")!.change, 50);
  assert.deepEqual([r.points.won, r.points.lost, r.points.all], [7, 7, 14]);
  assert.equal(summarise([]).focus, null);
});

test("ratings run from 0 to 100 and keep full marks for the ideal", () => {
  const pace = (v: number) => band(v, 60, 115, 145, 170, 240);
  assert.deepEqual([20, 60, 115, 145, 170, 240, 400].map(pace), [0, 0, 75, 100, 75, 0, 0]);
  // Some things cannot be overdone.
  const contact = (v: number) => band(v, 10, 60, 88);
  assert.deepEqual([0, 10, 35, 60, 88, 100].map(contact), [0, 0, 38, 75, 100, 100]);
});
