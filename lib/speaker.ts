import { wordStarts, type Line } from "./speech";

export type Spoken = { line: number; word: number };
type Ready = { buffer: AudioBuffer; starts: number[] };
type Listener = {
  onWord: (at: Spoken) => void;
  onEnd: () => void;
  /** The browser is holding the sound back until the person clicks something. */
  onBlocked: (blocked: boolean) => void;
};

/** Silence between sentences, and the longer breath before a new point. */
const GAP = 0.2;
const NEW_POINT = 0.55;

/** Cut the silence off both ends, so that the gaps between lines are ours to set. */
function trim(ctx: AudioContext, b: AudioBuffer): AudioBuffer {
  const d = b.getChannelData(0);
  const quiet = 0.012;
  let from = 0;
  let to = d.length - 1;
  while (from < to && Math.abs(d[from]) < quiet) from++;
  while (to > from && Math.abs(d[to]) < quiet) to--;
  from = Math.max(0, from - Math.floor(b.sampleRate * 0.02));
  to = Math.min(d.length, to + Math.floor(b.sampleRate * 0.09));
  const out = ctx.createBuffer(1, Math.max(1, to - from), b.sampleRate);
  const o = out.getChannelData(0);
  o.set(d.subarray(from, to));
  const fade = Math.floor(b.sampleRate * 0.012);
  for (let i = 0; i < fade && i < o.length; i++) {
    o[i] *= i / fade;
    o[o.length - 1 - i] *= i / fade;
  }
  return out;
}

/** The smoothest English voice this device has. Online "Natural" voices beat the built-in ones. */
export function bestDeviceVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const rank = (v: SpeechSynthesisVoice) =>
    (/natural|premium|enhanced|neural/i.test(v.name) ? 8 : 0) +
    (/google uk english|samantha|daniel|serena|aria|ryan|sonia/i.test(v.name) ? 4 : 0) +
    (v.lang.startsWith("en-GB") ? 1 : 0);
  return voices.filter((v) => v.lang.startsWith("en")).sort((a, b) => rank(b) - rank(a))[0];
}

/**
 * Reads lines aloud without gaps. Lines are fetched ahead of time and placed on one audio
 * clock, and the same clock says which word is being spoken, so captions cannot drift.
 * If the natural voice is not available, the device's own voice reads from that line on.
 */
export class Speaker {
  private ctx = new AudioContext();
  private meter = this.ctx.createAnalyser();
  private out = this.ctx.createGain();
  private bins = new Uint8Array(1024);
  private lines: Line[] = [];
  private audio: (Promise<Ready | null> | undefined)[] = [];
  private closed = false;
  private abort = new AbortController();
  private next = 0;
  private playing = false;
  private finished = false;
  private device = false;
  private paused = false;
  private timers = new Set<ReturnType<typeof setInterval>>();

  constructor(
    natural: boolean,
    private listener: Listener,
  ) {
    this.device = !natural;
    this.meter.fftSize = 1024;
    this.out.connect(this.meter);
    this.meter.connect(this.ctx.destination);
    this.ctx.resume().catch(() => {});
    if (natural) {
      const check = () => {
        if (!this.closed) this.listener.onBlocked(this.ctx.state !== "running" && !this.paused);
      };
      this.ctx.onstatechange = check;
      setTimeout(check, 700);
    }
  }

  /** Give it every line known so far. Call again as more are written, then once with `finished`. */
  feed(lines: Line[], finished: boolean) {
    if (this.closed) return;
    this.lines = lines;
    this.finished = finished;
    this.fetchAhead();
    void this.play();
  }

  private fetchAhead() {
    if (this.device) return;
    for (let i = this.next; i < Math.min(this.lines.length, this.next + 4); i++) this.audio[i] ??= this.load(i);
  }

  private async load(i: number): Promise<Ready | null> {
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: this.lines[i].text }),
        signal: this.abort.signal,
      });
      if (!res.ok) return null;
      const buffer = trim(this.ctx, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      return { buffer, starts: wordStarts(this.lines[i].text) };
    } catch {
      return null;
    }
  }

  private async play() {
    if (this.playing) return;
    this.playing = true;
    while (!this.closed && this.next < this.lines.length) {
      const i = this.next++;
      this.fetchAhead();
      const ready = this.device ? null : await (this.audio[i] ??= this.load(i));
      if (this.closed) return;
      if (ready) await this.say(i, ready);
      else {
        this.device = true;
        await this.sayOnDevice(i);
      }
      const more = this.lines[i + 1];
      if (!this.closed && more) await this.wait(more.part === this.lines[i].part ? GAP : NEW_POINT);
    }
    this.playing = false;
    if (this.finished && !this.closed && this.next >= this.lines.length) this.listener.onEnd();
  }

  /** Waits on the audio clock, so a pause also holds the gap between sentences. */
  private wait(seconds: number) {
    const until = this.ctx.currentTime + seconds;
    return this.poll(() => this.ctx.currentTime >= until);
  }

  private poll(done: () => boolean) {
    return new Promise<void>((resolve) => {
      const id = setInterval(() => {
        if (!this.closed && !done()) return;
        clearInterval(id);
        this.timers.delete(id);
        resolve();
      }, 30);
      this.timers.add(id);
    });
  }

  private say(line: number, { buffer, starts }: Ready) {
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.out);
    const from = this.ctx.currentTime + 0.02;
    node.start(from);
    let word = -1;
    return this.poll(() => {
      const share = (this.ctx.currentTime - from) / buffer.duration;
      while (word + 1 < starts.length && starts[word + 1] <= share) word++;
      this.listener.onWord({ line, word });
      return share >= 1;
    });
  }

  private async sayOnDevice(line: number) {
    const { text } = this.lines[line];
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    const voice = bestDeviceVoice(speechSynthesis.getVoices());
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? "en-GB";
    u.rate = 0.97;
    let over = false;
    let heard = false;
    const began = Date.now();
    u.onboundary = (e) => {
      heard = true;
      this.listener.onWord({
        line,
        word:
          text
            .slice(0, e.charIndex + 1)
            .trim()
            .split(/\s+/).length - 1,
      });
    };
    u.onstart = () => this.listener.onWord({ line, word: 0 });
    u.onend = u.onerror = () => (over = true);
    speechSynthesis.speak(u);
    const starts = wordStarts(text);
    const guess = 0.4 + text.length * 0.065;
    let held = 0;
    let before = Date.now();
    await this.poll(() => {
      const t = Date.now();
      if (this.paused) held += t - before;
      before = t;
      const passed = (t - began - held) / 1000;
      // Some voices never report word positions, so estimate them.
      if (!heard && passed > 0.6) {
        const at = starts.findLastIndex((s) => s <= passed / guess);
        this.listener.onWord({ line, word: Math.max(0, at) });
      }
      // And some never say they have finished.
      return over || passed > guess * 2.5 + 3;
    });
  }

  pause() {
    this.paused = true;
    this.ctx.suspend().catch(() => {});
    window.speechSynthesis?.pause();
  }
  resume() {
    this.paused = false;
    this.ctx.resume().catch(() => {});
    window.speechSynthesis?.resume();
  }

  /** Loudness right now, 0 to 1, for the hall to react to. */
  level() {
    if (this.paused) return 0;
    if (this.device) return window.speechSynthesis?.speaking ? 0.35 + 0.2 * Math.sin(Date.now() / 130) : 0;
    this.meter.getByteTimeDomainData(this.bins);
    let sum = 0;
    for (const b of this.bins) sum += ((b - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.bins.length) * 5);
  }

  stop() {
    this.closed = true;
    this.abort.abort();
    this.timers.forEach(clearInterval);
    if (this.device) window.speechSynthesis?.cancel();
    this.ctx.close().catch(() => {});
  }
}
