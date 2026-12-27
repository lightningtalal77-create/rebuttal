import type { Frame } from "./vision";

/** How this person looks when they face the camera and sit naturally. Everything else is measured from here. */
export type Baseline = { gazeX: number; gazeY: number; tilt: number; neck: number | null; width: number | null };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const pct = (share: number) => Math.round(100 * share);

export type Calibration = { ok: true; baseline: Baseline } | { ok: false; problem: string };

export function calibrate(frames: Frame[]): Calibration {
  const faces = frames.filter((f) => f.gaze && !f.blink);
  if (frames.length < 12)
    return { ok: false, problem: "Tracking is running too slowly to measure. Close other heavy apps, then try again." };
  if (faces.length < frames.length * 0.6)
    return { ok: false, problem: "Your face was not clear enough. Face the camera, with light in front of you." };
  const gazeX = median(faces.map((f) => f.gaze!.x));
  const gazeY = median(faces.map((f) => f.gaze!.y));
  const spread = median(faces.map((f) => Math.hypot(f.gaze!.x - gazeX, f.gaze!.y - gazeY)));
  if (spread > 6) return { ok: false, problem: "You moved while it was measuring. Look at the camera and hold still." };
  if (Math.abs(gazeX) > 28 || Math.abs(gazeY) > 30)
    return { ok: false, problem: "You seem to be looking away from the camera. Look straight into the lens." };
  const bodies = frames.filter((f) => f.body);
  const enough = bodies.length > frames.length * 0.6;
  return {
    ok: true,
    baseline: {
      gazeX,
      gazeY,
      tilt: enough ? median(bodies.map((f) => f.body!.tilt)) : 0,
      neck: enough ? median(bodies.map((f) => f.body!.neck)) : null,
      width: enough ? median(bodies.map((f) => f.body!.width)) : null,
    },
  };
}

/** Degrees from the lens that still count as looking at it. */
const LOOK = { x: 11, y: 10 };
export const gazeOffset = (g: { x: number; y: number }, b: Baseline) =>
  Math.hypot((g.x - b.gazeX) / LOOK.x, (g.y - b.gazeY) / LOOK.y);

/** Looking at the camera or not, per frame. Null when the face was not visible. */
export function eyeContact(frames: Frame[], b: Baseline): (boolean | null)[] {
  let on = true;
  const recent: { x: number; y: number }[] = [];
  return frames.map((f) => {
    if (!f.gaze) {
      recent.length = 0;
      return null;
    }
    if (f.blink) return on; // Eyes are shut for a moment, which says nothing about where they point.
    recent.push(f.gaze);
    if (recent.length > 3) recent.shift();
    const g = { x: median(recent.map((r) => r.x)), y: median(recent.map((r) => r.y)) };
    // It takes a clearer look away to lose contact than to keep it, so the edge does not flicker.
    on = gazeOffset(g, b) < (on ? 1.2 : 0.95);
    return on;
  });
}

export type Gesture = { from: number; to: number; size: number };
export type Track = { t: number; x: number; y: number }[];

/** Follows each hand across frames, relative to the shoulders, so that swaying is not a gesture. */
export function handTracks(frames: Frame[]): Track[] {
  const live: Track[] = [];
  const done: Track[] = [];
  for (const f of frames) {
    const { body } = f;
    if (!body) continue;
    const hands = f.hands.map((h) => ({ x: (h.x - body.x) / body.width, y: (h.y - body.y) / body.width }));
    const free = new Set(hands.keys());
    for (let i = live.length - 1; i >= 0; i--) {
      const last = live[i].at(-1)!;
      if (f.t - last.t >= 0.45) {
        done.push(...live.splice(i, 1));
        continue;
      }
      let best = -1;
      let bestD = 0.9;
      for (const j of free) {
        const d = Math.hypot(hands[j].x - last.x, hands[j].y - last.y);
        if (d < bestD) [best, bestD] = [j, d];
      }
      if (best >= 0) {
        free.delete(best);
        live[i].push({ t: f.t, ...hands[best] });
      }
    }
    for (const j of free) live.push([{ t: f.t, ...hands[j] }]);
  }
  return [...done, ...live].filter((t) => t.length >= 4);
}

const smooth = (track: Track): Track =>
  track.map((p, i) => {
    const near = track.slice(Math.max(0, i - 1), i + 2);
    return { t: p.t, x: mean(near.map((q) => q.x)), y: mean(near.map((q) => q.y)) };
  });

/** Shoulder-widths per second to begin and end a gesture, and how far it has to travel. */
const START = 0.9;
const END = 0.45;
const MIN_REACH = 0.28;

export function gestures(tracks: Track[]): Gesture[] {
  const all: Gesture[] = [];
  for (const raw of tracks) {
    const t = smooth(raw);
    let from = -1;
    for (let i = 1; i < t.length; i++) {
      const v = Math.hypot(t[i].x - t[i - 1].x, t[i].y - t[i - 1].y) / Math.max(0.01, t[i].t - t[i - 1].t);
      if (from < 0 && v > START) from = i - 1;
      if (from >= 0 && (v < END || i === t.length - 1)) {
        const part = t.slice(from, i + 1);
        const size = Math.max(...part.map((p) => Math.hypot(p.x - part[0].x, p.y - part[0].y)));
        if (size >= MIN_REACH) all.push({ from: part[0].t, to: part.at(-1)!.t, size });
        from = -1;
      }
    }
  }
  // Two hands moving together are one gesture.
  all.sort((a, b) => a.from - b.from);
  const merged: Gesture[] = [];
  for (const g of all) {
    const prev = merged.at(-1);
    if (prev && g.from < prev.to + 0.15) {
      prev.to = Math.max(prev.to, g.to);
      prev.size = Math.max(prev.size, g.size);
    } else merged.push({ ...g });
  }
  return merged;
}

/** Share of two-second windows with lots of small back-and-forth that goes nowhere. */
export function fidgetShare(tracks: Track[]): number {
  let windows = 0;
  let busy = 0;
  for (const raw of tracks) {
    const t = smooth(raw);
    for (let start = t[0].t; start + 2 <= t.at(-1)!.t; start += 1) {
      const w = t.filter((p) => p.t >= start && p.t <= start + 2);
      if (w.length < 10) continue;
      windows++;
      let path = 0;
      let turns = 0;
      let heading: { x: number; y: number } | null = null;
      let anchor = w[0];
      for (const p of w.slice(1)) {
        const d = { x: p.x - anchor.x, y: p.y - anchor.y };
        const step = Math.hypot(d.x, d.y);
        // Landmarks tremble a little on a still hand. Ignore steps that small.
        if (step < 0.03) continue;
        path += step;
        if (heading && heading.x * d.x + heading.y * d.y < 0) turns++;
        heading = d;
        anchor = p;
      }
      const xs = w.map((p) => p.x);
      const ys = w.map((p) => p.y);
      const extent = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      if (turns >= 4 && extent < 0.3 && path > 0.4) busy++;
    }
  }
  return windows ? busy / windows : 0;
}

/**
 * A rating in straight lines: 0 at the outer limits, 75 at the edges of the good range and 100 at the ideal,
 * so that full marks mean more than "nothing wrong". Without a `high`, more is never worse.
 */
export function band(v: number, zeroLow: number, low: number, ideal: number, high?: number, zeroHigh?: number) {
  const part = (from: number, to: number) => Math.max(0, Math.min(1, (v - from) / (to - from)));
  if (v < low) return Math.round(75 * part(zeroLow, low));
  if (v <= ideal) return Math.round(75 + 25 * part(low, ideal));
  if (high === undefined || zeroHigh === undefined) return 100;
  return Math.round(v <= high ? 75 + 25 * part(high, ideal) : 75 * part(zeroHigh, high));
}

export const SKILLS = ["eyes", "posture", "hands", "steadiness", "pace", "pauses", "tone"] as const;
export type Skill = (typeof SKILLS)[number];
/** `score` is null when the camera or microphone did not see enough to judge fairly. */
export type Reading = { score: number | null; value: string; note: string };
export const unread = (note: string, value = "Not measured"): Reading => ({ score: null, value, note });

export const MIN_SECONDS = 8;

export type PresenceFacts = {
  contact: number;
  longestAway: number;
  upright: number;
  gestures: number;
  open: number;
  fidget: number;
};

/** Frame rate varies with the machine, so shares are worked out over time and not over frames. */
function shareOfTime(frames: Frame[], test: (f: Frame, i: number) => boolean | null) {
  let on = 0;
  let known = 0;
  for (let i = 1; i < frames.length; i++) {
    const r = test(frames[i], i);
    if (r === null) continue;
    const dt = Math.min(0.4, frames[i].t - frames[i - 1].t);
    known += dt;
    if (r) on += dt;
  }
  const total = frames.length > 1 ? frames.at(-1)!.t - frames[0].t : 0;
  return { share: known ? on / known : 0, seen: total ? known / total : 0 };
}

function longestAway(frames: Frame[], on: (boolean | null)[]) {
  let best = 0;
  let from: number | null = null;
  frames.forEach((f, i) => {
    if (on[i] === false) best = Math.max(best, f.t - (from ??= f.t));
    else from = null;
  });
  return best;
}

type Presence = Record<"eyes" | "posture" | "hands" | "steadiness", Reading> & { facts: PresenceFacts | null };
export const noPresence = (why: string): Presence => {
  const r = unread(why);
  return { eyes: r, posture: r, hands: r, steadiness: r, facts: null };
};

export function readPresence(frames: Frame[], b: Baseline): Presence {
  const seconds = frames.length > 1 ? frames.at(-1)!.t - frames[0].t : 0;
  if (seconds < MIN_SECONDS)
    return noPresence(`Speak for at least ${MIN_SECONDS} seconds so there is enough to measure.`);

  const on = eyeContact(frames, b);
  const look = shareOfTime(frames, (_, i) => on[i]);
  const away = longestAway(frames, on);
  const contact = pct(look.share);
  const eyes: Reading =
    look.seen < 0.6
      ? unread("Your face was out of view too often to judge this.")
      : {
          score: band(contact, 10, 60, 88),
          value: `${contact}% of the time`,
          note:
            away >= 4
              ? `Your longest look away lasted ${Math.round(away)} seconds.`
              : contact >= 65
                ? "You kept coming back to the camera."
                : "Finish each sentence while looking into the lens.",
        };

  const slouched = (f: Frame) => b.neck !== null && f.body!.neck < b.neck * 0.86;
  const tilted = (f: Frame) => Math.abs(f.body!.tilt - b.tilt) > 7;
  const bodyShare = (test: (f: Frame) => boolean) => shareOfTime(frames, (f) => (f.body ? test(f) : null));
  const up = bodyShare((f) => !slouched(f) && !tilted(f) && !f.crossed);
  const bodySeen = b.neck !== null && up.seen >= 0.6;
  const upright = pct(up.share);
  const faults: [string, number][] = [
    ["Your head sank towards your shoulders at times. Sit tall.", bodyShare(slouched).share],
    ["One shoulder kept dropping. Level them before you start.", bodyShare(tilted).share],
    ["Your arms were crossed for part of it, which can look guarded.", bodyShare((f) => f.crossed).share],
  ];
  const posture: Reading = !bodySeen
    ? unread("Both shoulders need to be in view. Move back a little.")
    : {
        score: band(upright, 30, 85, 98),
        value: `Upright ${upright}% of the time`,
        note:
          upright >= 88
            ? "Level shoulders and a tall neck throughout."
            : faults.reduce((a, c) => (c[1] > a[1] ? c : a))[0],
      };

  const withHands = bodyShare((f) => f.hands.length > 0);
  const tracks = handTracks(frames);
  const moves = gestures(tracks);
  const perMinute = Math.round((moves.length * 60) / seconds);
  const fidget = fidgetShare(tracks);
  const shapes = frames.flatMap((f) => f.hands.map((h) => h.shape));
  const shapeShare = (s: string) => pct(shapes.filter((x) => x === s).length / (shapes.length || 1));
  const open = shapeShare("open");
  const hands: Reading = !bodySeen
    ? unread("Your upper body needs to be in view to judge this.")
    : withHands.share < 0.15
      ? unread(
          "Your hands were hardly in the picture, so they were not judged. Sit further back, or raise them to chest height.",
          "Out of view",
        )
      : {
          score: Math.round(band(perMinute, 0, 6, 16, 34, 70) * (1 - Math.min(0.6, fidget))),
          value: `${perMinute} gestures a minute`,
          note:
            fidget > 0.3
              ? "Your hands made lots of small, restless movements. Rest them between gestures."
              : perMinute < 6
                ? "Your hands stayed still. Let one gesture mark each main point."
                : perMinute > 34
                  ? "Your hands hardly rested. Save movement for the words that matter."
                  : shapeShare("pointing") > 25
                    ? "You pointed a lot. An open hand makes the same point more gently."
                    : open >= 45
                      ? `Your hands were open ${open}% of the time they were seen, which looks confident.`
                      : "Good amount of movement. Try opening your hands more.",
        };

  // Sway is the spread inside ten-second stretches, so shifting in your seat once does not count against you.
  const spreads: number[] = [];
  for (let s = frames[0].t; s < frames.at(-1)!.t; s += 10) {
    const xs = frames.filter((f) => f.body && f.t >= s && f.t < s + 10).map((f) => f.body!.x / (b.width ?? 1));
    if (xs.length > 12) spreads.push(Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2))));
  }
  const sway = mean(spreads);
  const steadiness: Reading =
    !bodySeen || !spreads.length
      ? unread("Both shoulders need to be in view. Move back a little.")
      : {
          score: band(sway, -2, -1, 0.015, 0.07, 0.35),
          value: sway <= 0.07 ? "Steady" : sway <= 0.16 ? "Some swaying" : "A lot of swaying",
          note: sway <= 0.07 ? "You held your ground." : "Plant both feet and let your hands do the moving.",
        };

  return {
    eyes,
    posture,
    hands,
    steadiness,
    facts: {
      contact,
      longestAway: Math.round(away * 10) / 10,
      upright,
      gestures: moves.length,
      open,
      fidget: pct(fidget),
    },
  };
}

/** The one live hint worth showing right now, or null when all is well. */
export function liveCue(recent: Frame[], b: Baseline): string | null {
  if (recent.length < 8) return null;
  const most = (test: (f: Frame) => boolean) => recent.filter(test).length > recent.length * 0.8;
  if (most((f) => !f.face)) return "Move into view";
  if (most((f) => !!f.gaze && !f.blink && gazeOffset(f.gaze, b) > 1.2)) return "Look at the camera";
  if (b.neck !== null && most((f) => !!f.body && f.body.neck < b.neck! * 0.86)) return "Sit tall";
  if (most((f) => f.crossed)) return "Uncross your arms";
  return null;
}
