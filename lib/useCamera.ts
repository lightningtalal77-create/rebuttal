"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { calibrate, liveCue, type Baseline } from "./presence";
import { toFrame, type Frame, type RawFrame } from "./vision";

export type CameraState = "off" | "starting" | "aim" | "measuring" | "ready" | "failed";
export type Still = { at: number; jpeg: string };

const now = () => performance.now() / 1000;
const PROBLEM: Record<string, string> = {
  NotAllowedError: "The camera is blocked. Allow it in your browser's site settings, then try again.",
  NotFoundError: "No camera was found.",
  NotReadableError: "Another app is using the camera. Close it, then try again.",
};
const KEEP_STILLS = 24;

/**
 * Camera, on-device tracking and the short "look at the lens" measurement.
 * Video is never recorded or uploaded. A few small stills are held in memory, and they
 * leave the device only if the user later asks for AI notes on them.
 */
export function useCamera() {
  const [state, setState] = useState<CameraState>("off");
  const [problem, setProblem] = useState<string | null>(null);
  const [cue, setCue] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const latest = useRef<RawFrame | null>(null);
  const run = useRef<{ stop: () => void } | null>(null);
  const baseline = useRef<Baseline | null>(null);
  const recent = useRef<Frame[]>([]);
  const measuring = useRef<Frame[] | null>(null);
  const recording = useRef<{ from: number; frames: Frame[]; stills: Still[]; nextStill: number; gap: number } | null>(
    null,
  );

  const stop = useCallback(() => {
    run.current?.stop();
    run.current = null;
    baseline.current = null;
    latest.current = null;
    recording.current = null;
    measuring.current = null;
    recent.current = [];
    setStream(null);
    setCue(null);
    setState("off");
  }, []);

  const start = useCallback(async () => {
    run.current?.stop();
    setProblem(null);
    setState("starting");
    let cancelled = false;
    let media: MediaStream | null = null;
    let worker: Worker | null = null;
    let frameId = 0;
    const me = {
      stop() {
        cancelled = true;
        cancelAnimationFrame(frameId);
        worker?.terminate();
        media?.getTracks().forEach((t) => t.stop());
      },
    };
    run.current = me;
    const fail = (message: string) => {
      if (cancelled) return;
      me.stop();
      setStream(null);
      setProblem(message);
      setState("failed");
    };

    try {
      if (!navigator.mediaDevices) throw new Error("This browser cannot use the camera here.");
      media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: "user" },
      });
    } catch (e) {
      return fail(PROBLEM[(e as Error).name] ?? "The camera could not start. Try again.");
    }
    if (cancelled) return me.stop();
    media.getVideoTracks()[0].onended = () => fail("The camera was disconnected.");
    setStream(media);

    const source = document.createElement("video");
    source.muted = true;
    source.playsInline = true;
    source.srcObject = media;
    await source.play().catch(() => {});
    video.current = source;

    const canvas = document.createElement("canvas");
    const takeStill = (at: number) => {
      const w = Math.min(512, source.videoWidth);
      canvas.width = w;
      canvas.height = Math.round((w * source.videoHeight) / source.videoWidth);
      canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
      return { at, jpeg: canvas.toDataURL("image/jpeg", 0.7).split(",")[1] };
    };

    let busy = true;
    let sent = 0;
    const tick = () => {
      frameId = requestAnimationFrame(tick);
      const t = now();
      // About 20 looks a second is enough for hands, and leaves the rest of the machine alone.
      if (busy || t - sent < 0.045 || source.readyState < 2) return;
      busy = true;
      sent = t;
      createImageBitmap(source).then(
        (bitmap) => (cancelled ? bitmap.close() : worker!.postMessage({ bitmap, t }, [bitmap])),
        () => (busy = false),
      );
    };

    worker = new Worker("/vision-worker.js", { type: "module" });
    worker.onerror = () => fail("Body tracking could not load. Check your connection, then try again.");
    worker.onmessage = ({ data }) => {
      if (cancelled) return;
      if (data.type === "failed") {
        console.warn("Vision worker:", data.message);
        return fail("Body tracking could not run on this device. You can still speak without it.");
      }
      if (data.type === "ready") {
        busy = false;
        setState("aim");
      }
      if (data.type !== "frame") return;
      busy = false;
      latest.current = data.frame;
      const frame = toFrame(data.frame);
      measuring.current?.push(frame);
      recent.current = [...recent.current.filter((f) => frame.t - f.t < 1.6), frame];
      const rec = recording.current;
      if (!rec) return;
      rec.frames.push(frame);
      if (frame.t >= rec.nextStill) {
        rec.stills.push(takeStill(frame.t - rec.from));
        // On a long speech, thin the stills out and take them less often, so they always span the whole thing.
        if (rec.stills.length > KEEP_STILLS) {
          rec.stills = rec.stills.filter((_, i) => i % 2 === 0);
          rec.gap *= 2;
        }
        rec.nextStill = frame.t + rec.gap;
      }
      if (baseline.current) setCue(liveCue(recent.current, baseline.current));
    };
    tick();
  }, []);

  /** About two and a half seconds of looking at the lens. Everything later is compared with this. */
  const measure = useCallback(async () => {
    if (!run.current) return;
    const me = run.current;
    setProblem(null);
    setState("measuring");
    measuring.current = [];
    // A slow device gets more time, so that everyone is measured on enough frames.
    const from = now();
    while (now() - from < 2.5 || ((measuring.current?.length ?? 99) < 25 && now() - from < 8)) {
      await new Promise((r) => setTimeout(r, 100));
      if (run.current !== me) return;
    }
    const result = calibrate(measuring.current ?? []);
    measuring.current = null;
    if (result.ok) {
      baseline.current = result.baseline;
      setState("ready");
    } else {
      setProblem(result.problem);
      setState("aim");
    }
  }, []);

  const record = useCallback((from: number) => {
    recording.current = { from, frames: [], stills: [], nextStill: from + 1.5, gap: 2.5 };
  }, []);

  const finish = useCallback(() => {
    const rec = recording.current;
    recording.current = null;
    setCue(null);
    return { frames: rec?.frames ?? [], stills: rec?.stills ?? [], baseline: baseline.current };
  }, []);

  useEffect(() => () => run.current?.stop(), []);
  return { state, problem, cue, stream, latest, start, stop, measure, record, finish };
}
export type Camera = ReturnType<typeof useCamera>;
