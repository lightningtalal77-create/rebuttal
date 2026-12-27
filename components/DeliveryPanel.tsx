"use client";

import { motion } from "framer-motion";
import type { Delivery } from "@/lib/delivery";
import { SKILL_LABEL } from "@/lib/labels";
import { SKILLS } from "@/lib/presence";
import type { RoundState } from "@/lib/useRound";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const outOfTen = (score: number) => Math.round(score / 10);
const colourOf = (score: number) => (score >= 70 ? "var(--color-yes)" : score >= 40 ? "#b97a00" : "var(--color-no)");

/** The moments the AI picked out, each next to the picture it is about. */
function Moments({ round }: { round: RoundState }) {
  const { review, performance, lookAtStills } = round;
  const stills = performance?.stills ?? [];
  if (!stills.length || review === "busy") return null;
  if (review && typeof review === "object" && review.moments.length) {
    return (
      <section className="mt-8 border-t border-line pt-6">
        <h2 className="font-display text-2xl font-semibold">Moments that stood out</h2>
        <ul className="mt-4 grid gap-x-6 gap-y-5 sm:grid-cols-3">
          {review.moments.map((m) => {
            const still = stills.find((s) => s.at === m.at);
            return (
              <li key={m.at}>
                {still && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`data:image/jpeg;base64,${still.jpeg}`}
                    alt={`You at ${clock(m.at)}`}
                    className="aspect-video w-full -scale-x-100 rounded-lg object-cover"
                  />
                )}
                <p className="mt-2">
                  <strong className="tabular-nums">{clock(m.at)} </strong>
                  {m.note}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  if (performance?.share) return null;
  return (
    <section className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-6">
      <p className="min-w-60 flex-1 text-soft">
        For notes on what your body was doing at key moments, Claude can look at up to six still pictures from your
        speech. They are sent only if you press this, and this app does not store them.
      </p>
      <button type="button" className="btn" onClick={lookAtStills}>
        Send the pictures
      </button>
    </section>
  );
}

export function DeliveryPanel({ delivery, round }: { delivery: Delivery | null; round: RoundState }) {
  if (!delivery) {
    return (
      <div className="py-6">
        <h2 className="font-display text-2xl font-semibold">Nothing to rate this time</h2>
        <p className="mt-1 max-w-2xl text-lg text-soft">
          You typed your answer. Speak it next time, with the camera on, to get ratings for your eye contact, posture,
          hands, pace and tone.
        </p>
      </div>
    );
  }
  const review = typeof round.review === "object" ? round.review : null;
  const busy = round.review === "busy";
  const rated = SKILLS.filter((k) => delivery.readings[k].score !== null);
  const rest = SKILLS.filter((k) => delivery.readings[k].score === null);
  const { fillers } = delivery;
  const counts = [...new Set(fillers)].map((f) => `“${f}” ${fillers.filter((x) => x === f).length}`);
  return (
    <>
      <section className="grid items-center gap-x-12 gap-y-4 border-b border-line pb-7 md:grid-cols-[1fr_auto]">
        <div>
          <h2 className="font-display text-2xl font-semibold">How you came across</h2>
          <div className="mt-2 max-w-3xl text-lg leading-relaxed" aria-live="polite">
            {review ? (
              <p>{review.summary}</p>
            ) : busy ? (
              <p className="breathing text-soft">Working out what your body language did for your argument…</p>
            ) : round.reviewProblem ? (
              <p className="text-soft">
                The written analysis did not arrive: {round.reviewProblem} Your ratings below do not depend on it.{" "}
                <button type="button" className="font-semibold text-action underline" onClick={round.reviewAgain}>
                  Try again
                </button>
              </p>
            ) : (
              <p className="text-soft">There was too little to measure for an analysis. Speak for longer next time.</p>
            )}
          </div>
        </div>
        {delivery.score !== null && (
          <p className="font-display text-6xl leading-none font-semibold" style={{ color: colourOf(delivery.score) }}>
            {outOfTen(delivery.score)}
            <span className="text-2xl text-soft">/10</span>
          </p>
        )}
      </section>

      <ul className="divide-y divide-line">
        {rated.map((k, i) => {
          const r = delivery.readings[k];
          const note = review?.skills[k];
          return (
            <li key={k} className="grid gap-x-10 gap-y-3 py-6 md:grid-cols-[15rem_1fr]">
              <div>
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-xl font-semibold">{SKILL_LABEL[k]}</span>
                  <span
                    className="font-display text-4xl leading-none font-semibold"
                    style={{ color: colourOf(r.score!) }}
                  >
                    {outOfTen(r.score!)}
                    <span className="text-lg text-soft">/10</span>
                  </span>
                </p>
                <span className="mt-2.5 block h-2 overflow-hidden rounded-full bg-mist" aria-hidden>
                  <motion.span
                    className="block h-full rounded-full"
                    style={{ background: colourOf(r.score!) }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(3, r.score!)}%` }}
                    transition={{ delay: 0.06 * i, duration: 0.6, ease: "easeOut" }}
                  />
                </span>
                <p className="mt-2 text-sm text-soft">{r.value}</p>
              </div>
              <div className="max-w-3xl">
                <p className="leading-relaxed">{note?.analysis ?? r.note}</p>
                {note && (
                  <p className="mt-2">
                    <strong className="text-action">Practise: </strong>
                    {note.fix}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {review && (
        <dl className="grid gap-x-12 gap-y-4 border-t border-line pt-6 md:grid-cols-2">
          <div>
            <dt className="font-semibold text-yes">Keep doing this</dt>
            <dd className="mt-1">{review.strength}</dd>
          </div>
          <div>
            <dt className="font-semibold text-action">Change this first</dt>
            <dd className="mt-1">{review.improve}</dd>
          </div>
        </dl>
      )}
      <Moments round={round} />

      {(rest.length > 0 || counts.length > 0) && (
        <div className="mt-8 space-y-2 border-t border-line pt-6 text-soft">
          {rest.map((k) => (
            <p key={k}>
              <strong className="text-ink">{SKILL_LABEL[k]}, not rated. </strong>
              {delivery.readings[k].note}
            </p>
          ))}
          {counts.length > 0 && (
            <p>
              <strong className="text-ink">Filler words heard: </strong>
              {counts.join(", ")}. Speech recognition often leaves out “um” and “uh”, so there may have been more.
            </p>
          )}
        </div>
      )}
      <details className="mt-6 text-soft">
        <summary className="font-semibold text-action">How this is rated</summary>
        <p className="mt-2 max-w-3xl">
          On-device models find 478 points on your face, 33 on your body and 21 on each hand, about 20 times a second.
          Everything is compared with how you looked at the start, when you faced the lens. The ratings come from those
          measurements, and the AI explains them but cannot change them. The target ranges are this app’s own coaching
          guides, not a scientific standard, and good speakers break them on purpose. Anything the camera could not see
          clearly is left out, not guessed.
        </p>
      </details>
    </>
  );
}
