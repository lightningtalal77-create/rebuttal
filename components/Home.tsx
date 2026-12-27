"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRef, useState } from "react";
import { MOTIONS, PREFIX, toMotion } from "@/lib/motions";
import { LIMITS, type Side } from "@/lib/types";
import { useAi } from "@/lib/useAi";
import type { RoundConfig } from "@/lib/useRound";

export type Setup = Omit<RoundConfig, "points">;

/** One question on screen at a time: what is the motion, and which side are you on? */
export function Home({ last, onNext }: { last: Setup | null; onNext: (s: Setup) => void }) {
  const known = MOTIONS.findIndex((m) => m.text === last?.motion);
  const [at, setAt] = useState(Math.max(0, known));
  const [way, setWay] = useState(1);
  const [writing, setWriting] = useState(!!last && known < 0);
  const [custom, setCustom] = useState(last && known < 0 ? last.motion.slice(PREFIX.length) : "");
  const [champion, setChampion] = useState(last?.persona === "champion");
  const [steelman, setSteelman] = useState(last?.steelman ?? false);
  const [country, setCountry] = useState(last?.country ?? "");
  const spin = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ai = useAi();
  const ready = !writing || custom.trim().length >= 4;

  const move = (by: number) => {
    clearTimeout(spin.current);
    setWay(by);
    setAt((i) => (i + by + MOTIONS.length) % MOTIONS.length);
  };
  /** Flicks through the motions like a reel and slows to a stop. */
  const shuffle = () => {
    clearTimeout(spin.current);
    let left = 7 + Math.floor(Math.random() * MOTIONS.length);
    const step = () => {
      setWay(1);
      setAt((i) => (i + 1) % MOTIONS.length);
      if (--left > 0) spin.current = setTimeout(step, 55 + 330 / (left + 1));
    };
    step();
  };
  const go = (userSide: Side) =>
    ready &&
    onNext({
      motion: writing ? toMotion(custom) : MOTIONS[at].text,
      userSide,
      persona: champion ? "champion" : "club",
      steelman,
      country: country.trim(),
    });

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-5xl flex-col items-center justify-center px-5 pb-10 text-center">
      <h1 className="font-display text-2xl font-medium text-sky sm:text-3xl">This house would</h1>

      <div className="mt-3 flex min-h-44 w-full items-center justify-center perspective-[1000px] sm:min-h-52">
        {writing ? (
          <textarea
            autoFocus
            aria-label="Your motion, starting with “This house would”"
            rows={2}
            value={custom}
            maxLength={LIMITS.motion - PREFIX.length}
            onChange={(e) => setCustom(e.target.value.replace(/\n/g, " "))}
            placeholder="lower the voting age to 16"
            className="w-full resize-none border-b-3 border-brass bg-transparent text-center font-display text-4xl leading-tight font-semibold outline-none placeholder:text-white/40 sm:text-6xl"
          />
        ) : (
          <AnimatePresence mode="popLayout" custom={way} initial={false}>
            <motion.p
              key={at}
              aria-live="polite"
              initial={{ rotateX: -80 * way, y: 70 * way, opacity: 0 }}
              animate={{ rotateX: 0, y: 0, opacity: 1 }}
              exit={{ rotateX: 80 * way, y: -70 * way, opacity: 0 }}
              transition={{ type: "spring", stiffness: 340, damping: 30 }}
              className="font-display text-4xl leading-[1.08] font-semibold text-balance drop-shadow-[0_3px_18px_rgb(3_26_44/0.85)] sm:text-7xl"
            >
              {MOTIONS[at].text.slice(PREFIX.length)}
            </motion.p>
          </AnimatePresence>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {!writing && (
          <>
            <button
              type="button"
              aria-label="Previous motion"
              className="btn btn-hall !px-3.5"
              onClick={() => move(-1)}
            >
              <Chevron flip />
            </button>
            <button type="button" className="btn btn-hall" onClick={shuffle}>
              Shuffle
            </button>
            <button type="button" aria-label="Next motion" className="btn btn-hall !px-3.5" onClick={() => move(1)}>
              <Chevron />
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-hall"
          onClick={() => {
            clearTimeout(spin.current);
            setWriting(!writing);
          }}
        >
          {writing ? "Pick one for me" : "Write my own"}
        </button>
      </div>

      <div className="mt-10 grid w-full max-w-2xl grid-cols-2 gap-4 sm:gap-6">
        <button type="button" disabled={!ready} onClick={() => go("for")} className="press press-yes press-big">
          I’m for it
        </button>
        <button type="button" disabled={!ready} onClick={() => go("against")} className="press press-no press-big">
          I’m against it
        </button>
      </div>

      <details className="group mt-7 w-full max-w-md">
        <summary className="btn btn-hall list-none">Change the challenge</summary>
        <div className="sheet mt-3 space-y-3 p-5 text-left">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={champion}
              onChange={(e) => setChampion(e.target.checked)}
              className="mt-1 size-4.5 flex-none accent-action"
            />
            Face a champion, who picks the hardest arguments to answer
          </label>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={steelman}
              onChange={(e) => setSteelman(e.target.checked)}
              className="mt-1 size-4.5 flex-none accent-action"
            />
            Show me the best case for my own side
          </label>
          <label className="block">
            Country your opponent represents
            <input
              type="text"
              value={country}
              maxLength={LIMITS.country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="None"
              className="field mt-1"
            />
          </label>
        </div>
      </details>

      {ai?.ai === "local" && (
        <p className="mt-6 max-w-lg text-sm text-sky">
          Your opponent and judge run on {ai.here ? "this computer" : "this app’s server"} with a small AI model. Add a
          Claude API key for a much sharper debate.
        </p>
      )}
      {ai?.ai === "none" && (
        <p role="alert" className="mt-6 max-w-lg rounded-lg bg-brass px-4 py-3 font-semibold text-ink">
          No AI is connected yet, so there is nobody to debate. Add ANTHROPIC_API_KEY to .env.local and restart, or
          start Ollama on this computer.
        </p>
      )}
    </div>
  );
}

const Chevron = ({ flip }: { flip?: boolean }) => (
  <svg viewBox="0 0 24 24" className={`size-5 ${flip ? "-scale-x-100" : ""}`} fill="none" aria-hidden>
    <path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
