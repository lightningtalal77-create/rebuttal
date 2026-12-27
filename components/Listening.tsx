"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState, type RefObject } from "react";
import { linesOf } from "@/lib/speech";
import type { ModelState } from "@/lib/models";
import { useOpponentVoice } from "@/lib/useOpponentVoice";
import type { RoundConfig, RoundState } from "@/lib/useRound";

/** The opponent has the floor: one sentence at a time, lit word by word as it is spoken. */
export function Listening({
  round,
  config,
  voice,
  level,
  onDone,
}: {
  round: RoundState;
  config: RoundConfig;
  voice: ModelState;
  level: RefObject<(() => number) | null>;
  onDone: () => void;
}) {
  const [reading, setReading] = useState(false);
  const { draft } = round;
  const finished = round.phase === "rebuttal";
  const lines = useMemo(() => linesOf(draft, finished), [draft, finished]);
  const { at, paused, toggle, blocked, unblock } = useOpponentVoice(
    !reading,
    voice.state === "ready",
    lines,
    finished,
    level,
    onDone,
  );

  const line = at ? lines[at.line] : null;
  const titles = config.points.length ? config.points : (draft?.claims.map((c) => c.text) ?? []);
  const now = line ? ["O1", "O2", "O3", "O4", "O5"].indexOf(line.part) : -1;

  if (reading) {
    return (
      <div className="mx-auto max-w-3xl px-5 pt-6 pb-16 sm:px-8">
        <article className="sheet space-y-5 p-6 text-lg leading-relaxed sm:p-9" aria-busy={!finished}>
          <p>{draft?.intro}</p>
          {draft?.claims.map((c) => (
            <section key={c.id}>
              <h2 className="font-display text-2xl leading-snug font-semibold">{c.text}</h2>
              <p className="mt-1">{c.speech}</p>
            </section>
          ))}
          <p>{draft?.closing}</p>
        </article>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" className="btn btn-hall" onClick={() => setReading(false)}>
            Listen from the start
          </button>
          <button type="button" className="btn btn-main" disabled={!finished} onClick={onDone}>
            Answer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-5xl flex-col items-center px-5 pb-8 text-center sm:px-8">
      <h1 className="sr-only">{config.country || "Your opponent"} has the floor</h1>
      <div className="flex w-full flex-1 flex-col items-center justify-end">
        <div className="flex min-h-44 w-full flex-col items-center justify-end pb-2 sm:min-h-52">
          <AnimatePresence mode="wait" initial={false}>
            {line ? (
              <motion.p
                key={at!.line}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="font-display text-2xl leading-snug font-semibold text-balance drop-shadow-[0_2px_10px_rgb(3_26_44)] sm:text-[2.6rem] sm:leading-[1.18]"
              >
                {line.text.split(/\s+/).map((w, i) => (
                  <span
                    key={i}
                    className={`transition-opacity duration-200 ${i <= at!.word ? "opacity-100" : "opacity-40"}`}
                  >
                    {w}{" "}
                  </span>
                ))}
              </motion.p>
            ) : blocked && lines.length ? (
              <motion.div key="blocked" exit={{ opacity: 0 }}>
                <p className="font-display text-3xl">Your browser is holding the sound</p>
                <button type="button" className="btn btn-main mt-5" onClick={unblock}>
                  Start listening
                </button>
              </motion.div>
            ) : (
              <motion.p key="wait" exit={{ opacity: 0 }} className="breathing font-display text-3xl" role="status">
                {lines.length ? "Your opponent is approaching the podium" : "Your opponent is preparing"}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>

      {titles.length > 0 && (
        <ol className="mt-5 mb-5 flex w-full flex-wrap justify-center gap-x-8 gap-y-2" aria-label="Points">
          {titles.map((t, i) => (
            <li
              key={t}
              aria-current={i === now ? "step" : undefined}
              className={`relative max-w-56 pb-2 text-sm leading-snug font-semibold transition-colors duration-500 ${i === now ? "text-white" : "text-sky/70"}`}
            >
              {t}
              {i === now && (
                <motion.span layoutId="now" className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-brass" />
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-hall" onClick={toggle} disabled={!line}>
          {paused ? "Continue" : "Pause"}
        </button>
        <button type="button" className="btn btn-hall" onClick={() => setReading(true)}>
          Read it instead
        </button>
        <button type="button" className="btn btn-hall" onClick={onDone} disabled={!finished}>
          Skip to my answer
        </button>
      </div>
      {voice.state === "loading" && (
        <p className="mt-3 text-sm text-sky/80">
          The natural voice is still downloading ({voice.progress}%), so this debate uses your device’s voice.
        </p>
      )}
    </div>
  );
}
