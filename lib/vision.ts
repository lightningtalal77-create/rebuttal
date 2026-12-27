/**
 * Turns raw face, body and hand landmarks into a few plain measurements per video frame.
 * Everything is in un-mirrored camera space: +x is the right of the image, +y is down.
 * Distances are multiples of the image height, so a wide video does not stretch them.
 */
export type Landmark = { x: number; y: number; z: number; visibility?: number };

/** What the vision worker sends back for one frame. */
export type RawFrame = {
  t: number;
  aspect: number;
  face: { matrix: number[]; blend: Record<string, number>; box: [number, number, number, number] } | null;
  pose: Landmark[] | null;
  hands: { image: Landmark[]; world: Landmark[] }[];
};

type Pt = { x: number; y: number };
export type HandShape = "open" | "pointing" | "closed" | "relaxed";
export type Frame = {
  t: number;
  /** Degrees away from the camera lens, with head and eyes combined. +x is the image's right, +y is up. */
  gaze: Pt | null;
  blink: boolean;
  face: { x: number; y: number; h: number; roll: number } | null;
  body: { x: number; y: number; width: number; tilt: number; neck: number } | null;
  crossed: boolean;
  hands: { x: number; y: number; shape: HandShape }[];
};

const DEG = 180 / Math.PI;
/** How far the eyes turn, in degrees, when a look-direction signal reads 1. */
const EYE_X = 38;
const EYE_Y = 30;

/**
 * Angle between where the head points and where the camera is. Measuring to the camera, and not
 * to "straight ahead", keeps this right for someone sitting off to one side.
 */
export function headAngles(m: number[]): Pt & { roll: number } {
  const [fx, fy, fz] = [m[8], m[9], m[10]];
  const [cx, cy, cz] = [-m[12], -m[13], -m[14]];
  return {
    x: (Math.atan2(fx, fz) - Math.atan2(cx, cz)) * DEG,
    y: (Math.atan2(fy, Math.hypot(fx, fz)) - Math.atan2(cy, Math.hypot(cx, cz))) * DEG,
    roll: Math.atan2(m[1], m[5]) * DEG,
  };
}

/** The speaker's left eye is on the right of the image, so "out" for the left eye is +x. */
export function eyeAngles(b: Record<string, number>): Pt {
  const g = (k: string) => b[k] ?? 0;
  return {
    x: ((g("eyeLookOutLeft") - g("eyeLookInLeft") + g("eyeLookInRight") - g("eyeLookOutRight")) / 2) * EYE_X,
    y: ((g("eyeLookUpLeft") - g("eyeLookDownLeft") + g("eyeLookUpRight") - g("eyeLookDownRight")) / 2) * EYE_Y,
  };
}

const dist3 = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Which fingers are straight, from the hand's own 3D shape, so it works at any angle. */
export function handShape(world: Landmark[]): HandShape {
  const wrist = world[0];
  const fingers = [5, 9, 13, 17].map((base) => {
    const [knuckle, middle, , tip] = world.slice(base, base + 4);
    let bone = 0;
    for (let i = base; i < base + 3; i++) bone += dist3(world[i], world[i + 1]);
    const straight = dist3(knuckle, tip) / (bone || 1) > 0.9 && dist3(wrist, tip) > dist3(wrist, middle);
    return { straight, folded: dist3(wrist, tip) < dist3(wrist, middle) * 1.02 };
  });
  const [index, ...rest] = fingers;
  if (index.straight && rest.every((f) => !f.straight) && rest.some((f) => f.folded)) return "pointing";
  if (fingers.filter((f) => f.straight).length >= 3) return "open";
  if (fingers.filter((f) => f.folded).length >= 3) return "closed";
  return "relaxed";
}

const seen = (l: Landmark | undefined, min = 0.6) => !!l && (l.visibility ?? 1) >= min;

export function toFrame(raw: RawFrame): Frame {
  const at = (l: Landmark): Pt => ({ x: l.x * raw.aspect, y: l.y });
  const p = raw.pose;

  let body: Frame["body"] = null;
  let crossed = false;
  if (p && seen(p[11]) && seen(p[12])) {
    const [l, r] = [at(p[11]), at(p[12])];
    const width = Math.hypot(l.x - r.x, l.y - r.y);
    const mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
    const tilt = Math.atan2(l.y - r.y, l.x - r.x) * DEG;
    const neck = (mid.y - (p[7].y + p[8].y) / 2) / width;
    // Side-on shoulders make these ratios meaningless, and a lone hand is sometimes mistaken for a body.
    if (width > 0.12 && Math.abs(tilt) < 35 && neck > 0.15 && neck < 1.6) {
      body = { ...mid, width, tilt, neck };
      if (seen(p[15]) && seen(p[16]) && seen(p[13], 0.5) && seen(p[14], 0.5)) {
        const [lw, rw] = [at(p[15]), at(p[16])];
        const high = (w: Pt) => w.y > mid.y && w.y < mid.y + width * 1.5;
        // Each wrist has passed the other: the left one is on the right arm's side.
        crossed = lw.x < rw.x - width * 0.12 && high(lw) && high(rw) && Math.abs(lw.y - rw.y) < width * 0.45;
      }
    }
  }

  let face: Frame["face"] = null;
  let gaze: Frame["gaze"] = null;
  let blink = false;
  if (raw.face) {
    const [x, y, w, h] = raw.face.box;
    const head = headAngles(raw.face.matrix);
    const eyes = eyeAngles(raw.face.blend);
    blink = ((raw.face.blend.eyeBlinkLeft ?? 0) + (raw.face.blend.eyeBlinkRight ?? 0)) / 2 > 0.5;
    face = { x: (x + w / 2) * raw.aspect, y: y + h / 2, h, roll: head.roll };
    gaze = { x: head.x + eyes.x, y: head.y + eyes.y };
  }

  const hands = raw.hands.map((h) => {
    const pts = [0, 5, 9, 13, 17].map((i) => at(h.image[i]));
    return {
      x: pts.reduce((s, q) => s + q.x, 0) / pts.length,
      y: pts.reduce((s, q) => s + q.y, 0) / pts.length,
      shape: handShape(h.world),
    };
  });
  return { t: raw.t, gaze, blink, face, body, crossed, hands };
}
