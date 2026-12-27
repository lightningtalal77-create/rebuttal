import { locate, wordCount } from "./checks";
import {
  band,
  eyeContact,
  gestures,
  handTracks,
  MIN_SECONDS,
  noPresence,
  readPresence,
  SKILLS,
  unread,
  type Baseline,
  type PresenceFacts,
  type Reading,
  type Skill,
} from "./presence";
import { OPPONENT_IDS, type OpponentId } from "./types";
import type { Frame } from "./vision";

/** One slice of the microphone, about 20 a second. Pitch is in hertz, or 0 when there is no clear note. */
export type Sound = { t: number; level: number; pitch: number };
/** How many characters of the speech had been heard by a given moment. */
export type Mark = { t: number; chars: number };

/** Everything recorded while the user spoke. Times are in seconds on one clock. */
export type Recording = {
  from: number;
  to: number;
  frames: Frame[];
  baseline: Baseline | null;
  sound: Sound[];
  marks: Mark[];
};

/**
 * Joins the stretches when the microphone was on into one continuous recording, so that stopping
 * to think with it off does not count as a pause. The tail after the last word is dropped too.
 */
export function joinTakes(rec: Omit<Recording, "from" | "to">, takes: [number, number][]): Recording {
  const last = rec.marks.at(-1);
  const kept = takes
    .map(([a, b]): [number, number] => [a, last && last.t <= b && last.t >= a ? Math.min(b, last.t + 0.6) : b])
    .filter(([a, b]) => b > a);
  const starts: number[] = [];
  let sum = 0;
  for (const [a, b] of kept) {
    starts.push(sum);
    sum += b - a;
  }
  const move = <T extends { t: number }>(xs: T[]) =>
    xs.flatMap((x) => {
      const i = kept.findIndex(([a, b]) => x.t >= a && x.t <= b);
      return i < 0 ? [] : [{ ...x, t: starts[i] + x.t - kept[i][0] }];
    });
  return {
    from: 0,
    to: sum,
    baseline: rec.baseline,
    frames: move(rec.frames),
    sound: move(rec.sound),
    marks: move(rec.marks),
  };
}

export type PointDelivery = {
  id: string;
  seconds: number;
  contact: number | null;
  gestures: number | null;
  pace: number;
};
export type Delivery = {
  seconds: number;
  readings: Record<Skill, Reading>;
  /** Average of whatever could be measured, or null if hardly anything could. */
  score: number | null;
  facts: PresenceFacts | null;
  fillers: string[];
  points: PointDelivery[];
};

/**
 * Pitch by autocorrelation. Returns 0 for silence, breath and noise.
 * Takes the first strong repeat, which avoids landing an octave too low.
 */
export function pitchOf(buf: Float32Array, rate: number): number {
  let power = 0;
  for (const s of buf) power += s * s;
  if (Math.sqrt(power / buf.length) < 0.008) return 0;
  const min = Math.floor(rate / 420);
  const max = Math.min(Math.floor(rate / 65), (buf.length >> 1) - 1);
  const n = buf.length - max - 1;
  const c = new Float32Array(max + 2);
  let best = 0;
  for (let lag = min; lag <= max + 1; lag++) {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = [buf[i], buf[i + lag]];
      ab += x * y;
      aa += x * x;
      bb += y * y;
    }
    c[lag] = ab / (Math.sqrt(aa * bb) || 1);
    best = Math.max(best, c[lag]);
  }
  if (best < 0.6) return 0;
  for (let lag = min + 1; lag <= max; lag++) {
    if (c[lag] > best * 0.9 && c[lag] >= c[lag - 1] && c[lag] >= c[lag + 1]) {
      const bend = c[lag - 1] - 2 * c[lag] + c[lag + 1];
      return rate / (lag + (bend ? (c[lag - 1] - c[lag + 1]) / (2 * bend) : 0));
    }
  }
  return 0;
}

const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * q)] ?? 0;

export function readSound(sound: Sound[]) {
  if (sound.length < 40) return null;
  const levels = sound.map((s) => s.level);
  // The quiet floor and the loud voice both depend on the room and microphone, so the line sits between them.
  const floor = quantile(levels, 0.08);
  const loud = quantile(levels, 0.9);
  if (loud < 0.01 || loud < floor * 2) return null;
  const gate = floor + (loud - floor) * 0.18;

  const pauses: number[] = [];
  let quiet: number | null = null;
  let started = false;
  for (const s of sound) {
    if (s.level > gate) {
      if (started && quiet !== null && s.t - quiet >= 0.35) pauses.push(s.t - quiet);
      started = true;
      quiet = null;
    } else quiet ??= s.t;
  }

  const voiced = sound.filter((s) => s.pitch > 0 && s.level > gate).map((s) => s.pitch);
  let tone: number | null = null;
  if (voiced.length >= 40) {
    const mid = quantile(voiced, 0.5);
    // Semitones treat high and low voices the same. Far-off values are tracking slips.
    const semis = voiced.map((p) => 12 * Math.log2(p / mid)).filter((s) => Math.abs(s) < 9);
    const avg = semis.reduce((a, b) => a + b, 0) / semis.length;
    tone = Math.sqrt(semis.reduce((a, s) => a + (s - avg) ** 2, 0) / semis.length);
  }
  return { pauses, tone };
}

const FILLER = /\b(?:um+|uh+|erm+|er|hmm+|you know|i mean|sort of|kind of|basically|literally)\b/gi;
export const fillersIn = (text: string) => (text.match(FILLER) ?? []).map((f) => f.toLowerCase());

/** When a stretch of the transcript was spoken. */
export function spanTimes(marks: Mark[], from: number, start: number, end: number): [number, number] | null {
  const when = (chars: number) => {
    const i = marks.findIndex((m) => m.chars >= chars);
    if (i < 0) return null;
    const a = i ? marks[i - 1] : { t: from, chars: 0 };
    const b = marks[i];
    return b.chars === a.chars ? b.t : a.t + ((b.t - a.t) * (chars - a.chars)) / (b.chars - a.chars);
  };
  const [a, b] = [when(start), when(end)];
  return a === null || b === null || b - a < 1 ? null : [a, b];
}

function readVoice(rec: Recording, transcript: string): Record<"pace" | "pauses" | "tone", Reading> {
  const seconds = rec.to - rec.from;
  if (rec.marks.length < 2 || seconds < MIN_SECONDS) {
    const r = unread(`Speak your answer for at least ${MIN_SECONDS} seconds to measure this.`);
    return { pace: r, pauses: r, tone: r };
  }
  const pace = Math.round((wordCount(transcript) * 60) / seconds);
  const heard = readSound(rec.sound);
  const long = heard?.pauses.filter((p) => p > 2.5).length ?? 0;
  const short = (heard?.pauses.length ?? 0) - long;
  const rate = (short * 60) / seconds;
  return {
    pace: {
      score: band(pace, 60, 115, 145, 170, 240),
      value: `${pace} words a minute`,
      note:
        pace > 170
          ? "Fast. Slow down on the sentence you most want remembered."
          : pace < 115
            ? "On the slow side. Keep the links between ideas moving."
            : "Easy to follow.",
    },
    pauses: heard
      ? {
          score: Math.max(0, band(rate, 0, 6, 14, 26, 50) - long * 15),
          value: `${short} short, ${long} long`,
          note: long
            ? `${long === 1 ? "One pause" : `${long} pauses`} ran past 2.5 seconds, long enough to lose the thread.`
            : rate < 6
              ? "You hardly paused. Stop for a beat after each main point."
              : rate > 26
                ? "Lots of stops. Try saying one full sentence per breath."
                : "Your pauses gave your points room.",
        }
      : unread("The microphone was too quiet to measure this."),
    tone:
      heard && heard.tone !== null
        ? {
            score: band(heard.tone, 0.6, 2.2, 3.5, 5.5, 9),
            value:
              heard.tone < 1.6
                ? "Flat"
                : heard.tone < 2.2
                  ? "Fairly even"
                  : heard.tone <= 5.5
                    ? "Varied"
                    : "Very varied",
            note:
              heard.tone < 2.2
                ? "Your pitch stayed close to one note. Lift it on the words that matter."
                : "Your pitch moved enough to hold attention.",
          }
        : unread("There was too little clear voice to measure this."),
  };
}

export function buildDelivery(
  rec: Recording,
  transcript: string,
  claims: { quote: string; targets: string[] }[],
): Delivery {
  const { facts, ...body } = rec.baseline
    ? readPresence(rec.frames, rec.baseline)
    : noPresence("Turn the camera on to measure this.");
  const readings = { ...body, ...readVoice(rec, transcript) };
  const scores = Object.values(readings).flatMap((r) => (r.score === null ? [] : [r.score]));

  // Line each point up with the moments when the user was talking about it.
  const points = new Map<string, PointDelivery>();
  const contact = rec.baseline ? eyeContact(rec.frames, rec.baseline) : [];
  const moves = rec.baseline ? gestures(handTracks(rec.frames)) : [];
  for (const c of claims) {
    const at = rec.marks.length > 1 ? locate(c.quote, transcript) : null;
    const span = at && spanTimes(rec.marks, rec.from, at.start, at.end);
    if (!span) continue;
    const [a, b] = span;
    const inside = (f: Frame) => f.t >= a && f.t <= b;
    const looks = contact.filter((v, i) => v !== null && inside(rec.frames[i]));
    const bodySeen = rec.frames.filter((f) => f.body && inside(f)).length > 5;
    for (const id of c.targets) {
      if (points.has(id)) continue;
      points.set(id, {
        id,
        seconds: Math.round(b - a),
        contact: looks.length > 10 ? Math.round((100 * looks.filter(Boolean).length) / looks.length) : null,
        gestures: bodySeen ? moves.filter((g) => g.from < b && g.to > a).length : null,
        pace: Math.round((wordCount(c.quote) * 60) / (b - a)),
      });
    }
  }
  return {
    seconds: Math.round(rec.to - rec.from),
    readings,
    score: scores.length >= 2 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    facts,
    fillers: fillersIn(transcript),
    points: [...points.values()],
  };
}

/** The ratings and measurements in plain words, for the AI to explain. `titles` are the points in order. */
export function describeFacts(d: Delivery, titles: string[]) {
  const rated = SKILLS.flatMap((k) => {
    const r = d.readings[k];
    return r.score === null ? [] : [`${k}: rated ${Math.round(r.score / 10)} out of 10. ${r.value}. ${r.note}`];
  });
  // Only what stands out from the rest of the speech is worth linking to an argument.
  const moments = d.points.flatMap((p) => {
    const facts = [
      p.contact !== null && `eye contact ${p.contact}%`,
      p.gestures !== null && (p.gestures ? `${p.gestures} hand gestures` : "no hand gestures"),
      `${p.pace} words a minute`,
    ].filter(Boolean);
    const title = titles[OPPONENT_IDS.indexOf(p.id as OpponentId)];
    return title ? [`While answering "${title}": ${facts.join(", ")}.`] : [];
  });
  const fillers = d.fillers.length ? [`Filler words: ${d.fillers.length}, such as "${d.fillers[0]}".`] : [];
  return [...rated, ...moments, ...fillers].join("\n").slice(0, 4000);
}
