"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { join, pack, Resampler, Segmenter, stretches, type Segment } from "./listen";
import type { ModelState } from "./models";
import { useBrowserDictation } from "./useBrowserDictation";

/**
 * New text for the box. `from` and `to` say when the latest words were spoken, after `kept` characters.
 * `better` means everything after that many characters was heard again and corrected.
 */
export type Hear = (text: string, when: { from: number; to: number; kept: number } | { better: number } | null) => void;
export type MicState = "off" | "opening" | "listening" | "finishing";
type Device = { id: string; label: string };
type Session = {
  stream: MediaStream | null;
  ctx: AudioContext;
  cutter: Segmenter;
  waiting: Segment[];
  /** Every sentence so far, for a second listen at the end. */
  heard: Segment[];
  before: string;
  kept: string;
  capturing: boolean;
  closed: boolean;
  pumping: Promise<void> | null;
};

const now = () => performance.now() / 1000;
const CHOICE = "rebuttal.microphone";
const PROBLEM: Record<string, string> = {
  NotAllowedError: "The microphone is blocked. Allow it in your browser's site settings, or type instead.",
  NotFoundError: "No microphone was found. Plug one in, or type instead.",
  NotReadableError: "Another app is using the microphone. Close it, then try again.",
};

async function words(samples: Float32Array, signal?: AbortSignal): Promise<string> {
  const res = await fetch("/api/listen", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: pack(samples),
    signal,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Speech recognition stopped working.");
  return (await res.json()).text;
}

/**
 * Speech to text that adds to what is already in the box. Sound is recorded without gaps and kept until
 * its words have come back, so slow recognition delays words but never loses them.
 */
export function useDictation(engine: ModelState, getText: () => string, hear: Hear) {
  const [state, setState] = useState<MicState>("off");
  const [problem, setProblem] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [silent, setSilent] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [device, setDevice] = useState("");
  const session = useRef<Session | null>(null);

  const refresh = useCallback(async () => {
    const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [];
    setDevices(
      all
        .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications" && d.label)
        .map((d) => ({ id: d.deviceId, label: d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, "") })),
    );
  }, []);

  const release = useCallback((s: Session) => {
    s.capturing = false;
    s.stream?.getTracks().forEach((t) => t.stop());
    s.ctx.close().catch(() => {});
    setStream(null);
    setSilent(null);
  }, []);

  /** Finished sentences go first, in order. The one being spoken is only a preview until it ends. */
  const pump = useCallback(
    (s: Session) => {
      s.pumping ??= (async () => {
        let shown = 0;
        while (!s.closed) {
          const done = s.waiting[0];
          const live = done ? null : s.capturing ? s.cutter.current() : null;
          if (!done && (!live || live.samples.length - shown < 8000)) {
            if (!s.capturing) break;
            await new Promise((r) => setTimeout(r, 120));
            if (!live) shown = 0;
            continue;
          }
          const piece = done ?? live!;
          let text = "";
          for (let attempt = 1; ; attempt++) {
            try {
              text = await words(piece.samples);
              if (!s.closed) setProblem(null);
              break;
            } catch (e) {
              if (s.closed) return;
              if (!done) break;
              setProblem((e as Error).message);
              if (attempt === 4) break;
              await new Promise((r) => setTimeout(r, 600 * attempt));
            }
          }
          if (s.closed) return;
          if (text) hear(join(s.kept, text), { from: piece.from, to: piece.to, kept: s.kept.length });
          // A preview that turned out to be noise comes off again.
          else if (done && getText() !== s.kept) hear(s.kept, null);
          if (done) {
            s.waiting.shift();
            // Read it back, because the box has a maximum length.
            if (text) {
              s.kept = getText();
              s.heard.push(done);
            }
            shown = 0;
          } else shown = piece.samples.length;
        }
        s.pumping = null;
      })();
      return s.pumping;
    },
    [getText, hear],
  );

  const start = useCallback(
    async (want?: string) => {
      if (session.current) return;
      setProblem(null);
      setState("opening");
      const ctx = new AudioContext();
      const s: Session = {
        stream: null,
        ctx,
        cutter: new Segmenter(),
        waiting: [],
        heard: [],
        before: getText(),
        kept: getText(),
        capturing: true,
        closed: false,
        pumping: null,
      };
      session.current = s;
      const fail = (message: string) => {
        if (session.current !== s) return;
        s.closed = true;
        session.current = null;
        release(s);
        setProblem(message);
        setState("off");
      };
      try {
        let chosen = want;
        try {
          chosen ??= localStorage.getItem(CHOICE) ?? undefined;
        } catch {}
        // The sound is taken as it is. Browser clean-up can swallow quiet words, and it hides loudness and pauses.
        const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        const open = (id?: string) =>
          navigator.mediaDevices.getUserMedia({ audio: id ? { ...raw, deviceId: { exact: id } } : raw });
        s.stream = await open(chosen).catch((e) => {
          if (!chosen || (e as Error).name === "NotAllowedError") throw e;
          return open(); // The microphone chosen last time is not plugged in.
        });
        if (s.closed) return release(s);
        const track = s.stream.getAudioTracks()[0];
        track.onended = () => fail("The microphone was disconnected. Your words so far are kept.");
        await ctx.audioWorklet.addModule("/mic-worklet.js");
        await ctx.resume();
        if (s.closed) return release(s);

        const node = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 });
        const resampler = new Resampler(ctx.sampleRate);
        const began = now();
        let loudest = 0;
        node.port.onmessage = ({ data }: { data: Float32Array }) => {
          if (!s.capturing) return;
          const to = now();
          const samples = resampler.push(data);
          for (const x of samples) loudest = Math.max(loudest, Math.abs(x));
          s.waiting.push(...s.cutter.push(samples, to - data.length / ctx.sampleRate, to));
          setSilent(to - began > 3 && loudest < 0.0015 ? track.label || "your microphone" : null);
        };
        ctx.createMediaStreamSource(s.stream).connect(node);
        setDevice(track.getSettings().deviceId ?? "");
        setStream(s.stream);
        setState("listening");
        void refresh();
        void pump(s);
      } catch (e) {
        fail(PROBLEM[(e as Error).name] ?? "The microphone could not start. Try again, or type instead.");
      }
    },
    [getText, pump, refresh, release],
  );

  /**
   * Listens to the whole speech once more in long stretches. With more context, fewer words are misheard
   * and the full stops land in better places.
   */
  const polish = useCallback(
    async (s: Session) => {
      if (s.heard.length < 2) return;
      try {
        let text = "";
        for (const stretch of stretches(s.heard, 55))
          text = join(text, await words(stretch, AbortSignal.timeout(15000)));
        const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
        const first = count(s.kept.slice(s.before.length));
        // Far fewer words means something went wrong, so the first version stays.
        if (s.closed || getText() !== s.kept || count(text) < first * 0.8) return;
        hear(join(s.before, text), { better: s.before.length });
      } catch {} // The first version is already in the box.
    },
    [getText, hear],
  );

  /** Switches off and waits for the last words to arrive. */
  const stop = useCallback(async () => {
    const s = session.current;
    if (!s || !s.capturing) return;
    const last = s.cutter.flush();
    if (last) s.waiting.push(last);
    release(s);
    setState("finishing");
    const gaveUp = new Promise((r) => setTimeout(r, 30000));
    const finish = async () => {
      if (s.waiting.length || s.pumping) await pump(s);
      await polish(s);
    };
    await Promise.race([finish(), gaveUp]);
    s.closed = true;
    if (session.current === s) {
      session.current = null;
      setState("off");
    }
  }, [pump, polish, release]);

  /** Switches off at once and keeps the box as it is, for when the user starts typing. */
  const cancel = useCallback(() => {
    const s = session.current;
    if (!s) return;
    s.closed = true;
    session.current = null;
    release(s);
    setState("off");
  }, [release]);

  const choose = useCallback(
    async (id: string) => {
      try {
        localStorage.setItem(CHOICE, id);
      } catch {}
      setDevice(id);
      if (!session.current) return;
      await stop();
      await start(id);
    },
    [start, stop],
  );

  useEffect(() => cancel, [cancel]);

  const old = useBrowserDictation(
    getText,
    useCallback(
      (text: string) => {
        const t = now();
        hear(text, { from: t, to: t, kept: text.length });
      },
      [hear],
    ),
  );
  if (engine.state === "off") {
    return {
      supported: old.supported,
      state: (old.listening ? "listening" : "off") as MicState,
      problem: old.problem,
      stream: old.stream,
      silent: null,
      devices: [] as Device[],
      device: "",
      choose,
      start: () => old.start(),
      stop: async () => {
        if (!old.listening) return;
        old.stop();
        await new Promise((r) => setTimeout(r, 900)); // The last words arrive a moment after it stops.
      },
      cancel: () => old.stop(true),
    };
  }
  return {
    supported: true,
    state,
    problem,
    stream,
    silent,
    devices,
    device,
    choose,
    start: () => start(),
    stop,
    cancel,
  };
}
