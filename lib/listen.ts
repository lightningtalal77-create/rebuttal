/** What the speech model expects, in samples a second. */
export const RATE = 16000;

/** Brings sound down to 16 kHz piece by piece, carrying the remainder over so the joins are seamless. */
export class Resampler {
  private step: number;
  private sum = 0;
  private count = 0;
  private at = 0;
  constructor(from: number) {
    this.step = from / RATE;
  }
  push(input: Float32Array): Float32Array {
    const out = new Float32Array(Math.ceil(input.length / this.step) + 1);
    let n = 0;
    for (const s of input) {
      this.sum += s;
      this.count++;
      this.at++;
      if (this.at >= this.step) {
        out[n++] = this.sum / this.count;
        this.at -= this.step;
        this.sum = this.count = 0;
      }
    }
    return out.slice(0, n);
  }
}

/** A stretch of speech. `from` and `to` are seconds on the page's clock. */
export type Segment = { from: number; to: number; samples: Float32Array };
type Piece = { samples: Float32Array; level: number; from: number; to: number };

const LEAD = 0.45; // Kept from before the voice starts, so first sounds are not clipped.
const HANG = 0.7; // Silence that ends a segment.
const LONGEST = 14;

const rms = (s: Float32Array) => {
  let sum = 0;
  for (const x of s) sum += x * x;
  return Math.sqrt(sum / (s.length || 1));
};

/**
 * Cuts a live recording into sentences at the pauses. Every sound between the first word and the last
 * ends up in exactly one segment, so no words fall between two of them.
 */
export class Segmenter {
  private pieces: Piece[] = [];
  private levels: number[] = [];
  private speaking = false;
  private quietSince = 0;

  /** Returns the segments that this piece completed. */
  push(samples: Float32Array, from: number, to: number): Segment[] {
    const level = rms(samples);
    this.levels.push(level);
    if (this.levels.length > 120) this.levels.shift();
    // The room's own noise, taken from the quietest moments of the last few seconds.
    const floor = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length * 0.1)];
    const voiced = level > Math.min(0.02, Math.max(0.0005, floor * 2.2));
    this.pieces.push({ samples, level, from, to });

    if (voiced) {
      this.speaking = true;
      this.quietSince = to;
    }
    if (!this.speaking) {
      while (this.pieces.length && to - this.pieces[0].from > LEAD) this.pieces.shift();
      return [];
    }
    if (to - this.quietSince >= HANG) {
      const done = this.join(this.pieces);
      this.pieces = [];
      this.speaking = false;
      return [done];
    }
    if (to - this.pieces[0].from >= LONGEST) {
      // Nobody has paused for a while, so cut at the quietest moment of the last few seconds.
      let cut = this.pieces.length - 1;
      for (let i = this.pieces.length - 1; i > 0 && to - this.pieces[i].from < 5; i--)
        if (this.pieces[i].level < this.pieces[cut].level) cut = i;
      const done = this.join(this.pieces.slice(0, cut + 1));
      this.pieces = this.pieces.slice(cut + 1);
      return [done];
    }
    return [];
  }

  /** The sentence being spoken right now, if there is one. */
  current(): Segment | null {
    return this.speaking && this.pieces.length ? this.join(this.pieces) : null;
  }

  /** Whatever is left when the microphone is switched off. */
  flush(): Segment | null {
    const last = this.current();
    this.pieces = [];
    this.speaking = false;
    return last;
  }

  private join(pieces: Piece[]): Segment {
    const samples = new Float32Array(pieces.reduce((n, p) => n + p.samples.length, 0));
    let at = 0;
    for (const p of pieces) {
      samples.set(p.samples, at);
      at += p.samples.length;
    }
    return { from: pieces[0].from, to: Math.min(pieces.at(-1)!.to, this.quietSince + 0.1), samples };
  }
}

/** Puts sentences back together into stretches of up to `most` seconds. Words are easier to make out in context. */
export function stretches(segments: Segment[], most: number): Float32Array[] {
  const groups: Segment[][] = [];
  let size = Infinity;
  for (const s of segments) {
    if (size + s.samples.length > most * RATE) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1)!.push(s);
    size += s.samples.length;
  }
  return groups.map((g) => {
    const all = new Float32Array(g.reduce((n, s) => n + s.samples.length, 0));
    let at = 0;
    for (const s of g) {
      all.set(s.samples, at);
      at += s.samples.length;
    }
    return all;
  });
}

/** Makes a quiet voice louder, then packs it into 16-bit numbers for sending. */
export function pack(samples: Float32Array): Int16Array<ArrayBuffer> {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0 ? Math.min(60, 0.9 / peak) : 1;
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.round(samples[i] * gain * 32767);
  return out;
}

/** Adds newly heard words after the ones already there, with a space and a capital where they belong. */
export function join(before: string, words: string) {
  if (!before || !words) return before + words;
  const fresh = /[.!?]\s*$/.test(before) ? words[0].toUpperCase() + words.slice(1) : words;
  return /\s$/.test(before) ? before + fresh : `${before} ${fresh}`;
}
