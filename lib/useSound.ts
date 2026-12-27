"use client";

import { useCallback, useEffect, useRef } from "react";
import { pitchOf, type Sound } from "./delivery";

/** Loudness and pitch from the microphone, about 20 times a second. No audio is kept. */
export function useSound(stream: MediaStream | null) {
  const samples = useRef<Sound[]>([]);
  const level = useRef(0);
  useEffect(() => {
    if (!stream) return;
    const ctx = new AudioContext();
    const meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(meter);
    const buf = new Float32Array(meter.fftSize);
    const id = setInterval(() => {
      meter.getFloatTimeDomainData(buf);
      let power = 0;
      for (const s of buf) power += s * s;
      const rms = Math.sqrt(power / buf.length);
      level.current = Math.min(1, rms * 7);
      samples.current.push({ t: performance.now() / 1000, level: rms, pitch: pitchOf(buf, ctx.sampleRate) });
    }, 50);
    return () => {
      clearInterval(id);
      level.current = 0;
      void ctx.close();
    };
  }, [stream]);
  const take = useCallback(() => samples.current.splice(0), []);
  return { level, take };
}
