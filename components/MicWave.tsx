"use client";

import { useEffect, useRef, type RefObject } from "react";

/** The last few seconds of sound, so you can see at a glance that the microphone hears you. */
export function MicWave({ level, on }: { level: RefObject<number>; on: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const bars: number[] = [];
    let frame = 0;
    let last = 0;
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw);
      const w = (el.width = el.clientWidth * 2);
      const h = (el.height = el.clientHeight * 2);
      const gap = 12;
      const room = Math.floor(w / gap);
      if (t - last > 45) {
        last = t;
        bars.push(on ? Math.sqrt(level.current) : 0);
        while (bars.length > room) bars.shift();
      }
      ctx.lineCap = "round";
      ctx.lineWidth = 6;
      for (let i = 0; i < room; i++) {
        const v = bars[bars.length - room + i] ?? 0;
        const tall = Math.max(3, v * h * 0.8);
        ctx.strokeStyle = v > 0.06 ? "#009edb" : "#c4d7e3";
        ctx.beginPath();
        ctx.moveTo(i * gap + 5, (h - tall) / 2);
        ctx.lineTo(i * gap + 5, (h + tall) / 2);
        ctx.stroke();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level, on]);
  return <canvas ref={canvas} className="h-12 w-full" aria-hidden />;
}
