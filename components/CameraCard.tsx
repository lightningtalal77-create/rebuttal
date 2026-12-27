"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef } from "react";
import type { Ai } from "@/lib/useAi";
import type { Camera } from "@/lib/useCamera";

const BODY = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
];
const FINGERS = [0, 5, 9, 13, 17].flatMap((base) =>
  base
    ? [
        [0, base],
        [base, base + 1],
        [base + 1, base + 2],
        [base + 2, base + 3],
      ]
    : [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
      ],
);

/** The user's own picture, mirrored like a looking glass, with the tracked lines drawn over it. */
export function CameraCard({
  camera,
  live,
  ai,
  share,
  onShare,
}: {
  camera: Camera;
  live: boolean;
  ai: Ai | null;
  share: boolean;
  onShare: (on: boolean) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const lines = useRef<HTMLCanvasElement>(null);
  const { state, stream, latest } = camera;
  const on = !!stream;

  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    if (!on) return;
    const el = lines.current!;
    const ctx = el.getContext("2d")!;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const w = (el.width = el.clientWidth * 1.5);
      const h = (el.height = el.clientHeight * 1.5);
      const raw = latest.current;
      if (!raw || performance.now() / 1000 - raw.t > 1) return;
      // The video fills the box and is cropped evenly, so the lines have to be too.
      const scale = Math.max(w / raw.aspect, h);
      const at = (p: { x: number; y: number }): [number, number] => [
        w / 2 + (p.x - 0.5) * raw.aspect * scale,
        h / 2 + (p.y - 0.5) * scale,
      ];
      const stroke = (pts: { x: number; y: number; visibility?: number }[], pairs: number[][]) => {
        ctx.beginPath();
        for (const [a, b] of pairs) {
          if ((pts[a].visibility ?? 1) < 0.6 || (pts[b].visibility ?? 1) < 0.6) continue;
          ctx.moveTo(...at(pts[a]));
          ctx.lineTo(...at(pts[b]));
        }
        ctx.stroke();
      };
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(132,208,244,0.75)";
      ctx.lineWidth = 4;
      if (raw.pose) stroke(raw.pose, BODY);
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2.5;
      // Hand points are always present once a hand is found, so their visibility is not used.
      for (const hand of raw.hands)
        stroke(
          hand.image.map(({ x, y }) => ({ x, y })),
          FINGERS,
        );
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [on, latest]);

  return (
    <section
      aria-label="Camera"
      className="relative aspect-video min-h-80 w-full overflow-hidden sm:min-h-0 rounded-2xl bg-deep/70 shadow-[0_24px_60px_-18px_rgb(2_20_34/0.8)] ring-1 ring-white/20"
    >
      {on && (
        <>
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            className="absolute inset-0 size-full -scale-x-100 object-cover"
          />
          <canvas ref={lines} className="absolute inset-0 size-full -scale-x-100" aria-hidden />
        </>
      )}

      {(state === "off" || state === "failed") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <h2 className="font-display text-2xl font-semibold">Get feedback on your body language</h2>
          <p className="max-w-md text-sky">
            Your eye contact, posture and hands are measured on this device, and the video is never recorded.{" "}
            {ai?.here
              ? "The AI that writes your feedback runs on this computer too, so nothing leaves it."
              : "Only the ratings go to the AI that writes your feedback."}
          </p>
          {ai && !ai.here && (
            <label className="flex max-w-md items-start gap-2.5 text-left text-sm">
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => onShare(e.target.checked)}
                className="mt-1 size-4 flex-none accent-[var(--color-un)]"
              />
              Also send it up to six still pictures, for notes on key moments. They are not stored by this app.
            </label>
          )}
          {camera.problem && (
            <p role="alert" className="max-w-md font-semibold text-brass">
              {camera.problem}
            </p>
          )}
          <button type="button" className="btn btn-hall" onClick={camera.start}>
            {state === "failed" ? "Try the camera again" : "Turn on the camera"}
          </button>
        </div>
      )}

      {state === "starting" && (
        <p role="status" className="absolute inset-0 flex items-center justify-center bg-deep/60 p-6 text-center">
          <span className="breathing text-lg font-semibold">Loading body tracking. The first time takes a moment.</span>
        </p>
      )}

      {(state === "aim" || state === "measuring") && (
        <div className="absolute inset-0 flex flex-col items-center justify-between bg-linear-to-b from-deep/80 via-transparent to-deep/85 p-5 text-center">
          <div className="flex flex-col items-center gap-1">
            <svg
              viewBox="0 0 36 36"
              className={`size-12 -rotate-90 ${state === "measuring" ? "measure-ring" : ""}`}
              aria-hidden
            >
              <circle
                cx="18"
                cy="18"
                r="15.9"
                fill="none"
                strokeWidth="3"
                stroke={state === "measuring" ? "#009edb" : "rgb(255 255 255 / 0.5)"}
              />
            </svg>
            <p role="status" className="font-semibold">
              {state === "measuring" ? "Hold still and look at the lens" : "Look straight at your camera lens"}
            </p>
          </div>
          <div>
            {camera.problem && (
              <p role="alert" className="mb-2 font-semibold text-brass">
                {camera.problem}
              </p>
            )}
            {state === "aim" && (
              <>
                <p className="mb-3 text-sky">Keep your shoulders and hands in view.</p>
                <div className="flex flex-wrap justify-center gap-3">
                  <button type="button" className="btn btn-main" onClick={camera.measure}>
                    I’m looking at the lens
                  </button>
                  <button type="button" className="btn btn-hall" onClick={camera.stop}>
                    Speak without it
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {state === "ready" && (
        <>
          <button
            type="button"
            onClick={camera.stop}
            className="absolute top-3 right-3 rounded-lg bg-deep/70 px-3 py-1.5 text-sm font-semibold hover:bg-deep"
          >
            Turn off
          </button>
          <AnimatePresence>
            <motion.p
              key={live ? (camera.cue ?? "ok") : "set"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className={`absolute bottom-3 left-3 rounded-lg px-3 py-1.5 font-semibold ${live && camera.cue ? "bg-brass text-ink" : "bg-deep/70"}`}
            >
              {live ? (camera.cue ?? "Looking good") : "Ready when you speak"}
            </motion.p>
          </AnimatePresence>
        </>
      )}
    </section>
  );
}
