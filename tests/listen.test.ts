import assert from "node:assert/strict";
import { test } from "node:test";
import { join, pack, RATE, Resampler, Segmenter, stretches, type Segment } from "../lib/listen";

const PIECE = 700;
/** Feeds sound through in small pieces, as the microphone does. */
function feed(sound: Float32Array) {
  const s = new Segmenter();
  const out: Segment[] = [];
  for (let i = 0; i < sound.length; i += PIECE) {
    const p = sound.slice(i, i + PIECE);
    out.push(...s.push(p, i / RATE, (i + p.length) / RATE));
  }
  const last = s.flush();
  return last ? [...out, last] : out;
}
/** `plan` lists [seconds, loudness]. Voices rise and fall, so this does too. */
const sound = (plan: [number, number][], hiss = 0.0005) =>
  Float32Array.from(
    plan.flatMap(([seconds, loud]) =>
      Array.from({ length: seconds * RATE }, (_, i) => {
        const syllable = 0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * i) / RATE);
        return loud * syllable * Math.sin((2 * Math.PI * 180 * i) / RATE) + hiss * Math.sin(i * 12.9898) * 2;
      }),
    ),
  );

test("speech is cut at pauses, with its start and end intact", () => {
  const got = feed(
    sound([
      [1, 0],
      [3, 0.1],
      [1.2, 0],
      [2, 0.1],
      [1, 0],
    ]),
  );
  assert.equal(got.length, 2);
  assert.ok(got[0].from <= 1 && got[0].from > 0.4);
  assert.ok(got[0].to >= 3.95 && got[1].from <= 5.2);
});

test("a very quiet voice and a noisy room still count as speech", () => {
  assert.equal(
    feed(
      sound(
        [
          [1, 0],
          [3, 0.004],
          [1, 0],
        ],
        0.0002,
      ),
    ).length,
    1,
  );
  assert.equal(
    feed(
      sound(
        [
          [2, 0],
          [3, 0.1],
          [1, 0],
        ],
        0.012,
      ),
    ).length,
    1,
  );
});

test("talking without a pause loses nothing", () => {
  const got = feed(sound([[40, 0.1]]));
  assert.ok(got.length >= 3);
  assert.equal(
    got.reduce((n, s) => n + s.samples.length, 0),
    40 * RATE,
  );
  assert.ok(got.every((s) => s.samples.length <= 14.1 * RATE));
});

test("silence is never sent", () => assert.equal(feed(sound([[10, 0]], 0)).length, 0));

test("every common microphone rate comes down to 16 kHz", () => {
  for (const rate of [44100, 48000, 16000, 96000]) {
    const r = new Resampler(rate);
    let n = 0;
    for (let i = 0; i < rate * 2; i += 2048) n += r.push(new Float32Array(Math.min(2048, rate * 2 - i))).length;
    assert.ok(Math.abs(n - 2 * RATE) <= 2, `${rate}: ${n}`);
  }
});

test("a quiet recording is made louder before it is sent", () => {
  const out = pack(Float32Array.from([0.02, -0.02, 0]));
  assert.ok(out[0] > 28000 && out[1] < -28000 && out[2] === 0);
});

test("new words join on with a space, and a capital after a full stop", () => {
  assert.equal(join("Habits come first.", "and families"), "Habits come first. And families");
  assert.equal(join("they said", "it fails"), "they said it fails");
  assert.equal(join("One. ", "two"), "One. Two");
  assert.equal(join("", "two"), "two");
  assert.equal(join("one", ""), "one");
});

test("sentences are put back into long stretches for a second listen, with nothing lost", () => {
  const seconds = [10, 12, 14, 9, 14, 3];
  const all = seconds.map((s, i) => ({ from: 0, to: s, samples: new Float32Array(s * RATE).fill(i) }));
  const got = stretches(all, 40);
  assert.deepEqual(
    got.map((g) => g.length / RATE),
    [36, 26],
  );
  assert.deepEqual([got[0][0], got[1][0], got[1].at(-1)], [0, 3, 5]);
  assert.deepEqual(stretches([], 40), []);
});
