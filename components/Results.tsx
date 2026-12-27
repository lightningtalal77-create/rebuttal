"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";
import type { RoundConfig, RoundState } from "@/lib/useRound";
import type { RoomVote } from "@/lib/vote";
import { DeliveryPanel } from "./DeliveryPanel";
import { PointsPanel } from "./PointsPanel";
import { Scorecard } from "./Scorecard";
import { Transcript } from "./Transcript";

const TABS = [
  ["points", "The arguments"],
  ["delivery", "Body language and voice"],
  ["score", "Scorecard"],
  ["words", "What you said"],
] as const;
type Tab = (typeof TABS)[number][0];

export function Results({
  round,
  vote,
  onStart,
  onNew,
}: {
  round: RoundState;
  vote: RoomVote;
  onStart: (c: RoundConfig) => void;
  onNew: () => void;
}) {
  const [tab, setTab] = useState<Tab>("points");
  // The room votes first, in full view. Then the details slide in.
  const still = useReducedMotion();
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCounted(true), 3400);
    return () => clearTimeout(id);
  }, []);
  const { score, config, opening, claims, delivery } = round;
  if (!score || !config || !opening) return null;
  const { yes, part, no } = vote.counts;

  if (!counted && !still) {
    return (
      <button
        type="button"
        onClick={() => setCounted(true)}
        className="flex h-[calc(100dvh-4.5rem)] w-full cursor-pointer flex-col items-center px-5 pt-1 text-center"
      >
        <motion.span
          initial={{ opacity: 0, scale: 1.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 20, delay: 1.7 }}
          className="block font-display text-5xl leading-tight font-semibold text-balance drop-shadow-[0_3px_18px_rgb(3_26_44/0.9)] sm:text-7xl"
        >
          {vote.headline}
        </motion.span>
        <span className="sr-only">Show the results</span>
      </button>
    );
  }

  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 120 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 130, damping: 20 }}
      className="mx-auto max-w-6xl px-5 pt-4 pb-16 sm:px-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className="font-display text-4xl leading-tight font-medium sm:text-6xl">{vote.headline}</h1>
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-lg font-semibold">
            {(
              [
                [yes, "won", "#40dc96"],
                [part, "contested", "#ffc454"],
                [no, "lost", "#ff8a84"],
              ] as const
            ).map(([n, label, colour]) => (
              <span key={label} className="flex items-center gap-2.5">
                <span className="light" style={{ color: colour }} aria-hidden />
                {n} {label}
              </span>
            ))}
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Results"
        className="mt-8 flex w-fit max-w-full gap-1 overflow-x-auto rounded-t-xl bg-deep/75"
        onKeyDown={(e) => {
          const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          const next = TABS[(TABS.findIndex(([t]) => t === tab) + step + TABS.length) % TABS.length][0];
          setTab(next);
          document.getElementById(`tab-${next}`)?.focus();
        }}
      >
        {TABS.map(([t, label]) => (
          <button
            key={t}
            id={`tab-${t}`}
            type="button"
            role="tab"
            aria-selected={t === tab}
            aria-controls="panel"
            tabIndex={t === tab ? 0 : -1}
            onClick={() => setTab(t)}
            className={`relative px-4 py-2.5 font-semibold whitespace-nowrap transition-colors focus-visible:-outline-offset-3 ${t === tab ? "text-ink" : "text-sky hover:text-white"}`}
          >
            {t === tab && (
              <motion.span
                layoutId="tab"
                className="absolute inset-0 rounded-t-xl bg-white"
                transition={{ type: "spring", stiffness: 420, damping: 38 }}
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>
      <motion.div
        key={tab}
        id="panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25 }}
        className={`sheet p-5 sm:p-8 ${tab === "points" ? "rounded-tl-none" : ""}`}
      >
        {tab === "points" && (
          <PointsPanel
            opening={opening}
            titles={config.points}
            claims={claims ?? []}
            results={score.points}
            verdict={score.verdict}
          />
        )}
        {tab === "delivery" && <DeliveryPanel delivery={delivery} round={round} />}
        {tab === "score" && <Scorecard score={score} motion={config.motion} side={config.userSide} />}
        {tab === "words" && <Transcript text={round.rebuttal} fallacies={score.fallacies} />}
      </motion.div>

      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn btn-main" onClick={() => onStart(config)}>
          Debate these points again
        </button>
        {config.persona !== "champion" && (
          <button type="button" className="btn btn-hall" onClick={() => onStart({ ...config, persona: "champion" })}>
            Face a champion
          </button>
        )}
        <button type="button" className="btn btn-hall sm:hidden" onClick={onNew}>
          New debate
        </button>
      </div>
    </motion.div>
  );
}
