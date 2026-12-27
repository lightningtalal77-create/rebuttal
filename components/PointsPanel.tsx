"use client";

import { motion } from "framer-motion";
import type { Opening, PointResult, UserClaim } from "@/lib/types";

export const RESULT = {
  won: { label: "Won", heading: "Your argument is better", colour: "var(--color-yes)" },
  contested: { label: "Contested", heading: "Too close to call", colour: "var(--color-part)" },
  lost: { label: "Lost", heading: "Their argument is better", colour: "var(--color-no)" },
  unanswered: { label: "Not answered", heading: "You left this one to them", colour: "var(--color-no)" },
} as const;
const YOU = "var(--color-action)";
const THEM = "#b07a24";

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

/** One side of the scale. The two bars grow away from each other, so the longer arm is easy to see. */
function Arm({ rating, colour, left, delay }: { rating: number; colour: string; left?: boolean; delay: number }) {
  return (
    <span className={`flex h-3 flex-1 bg-mist ${left ? "justify-end rounded-l-full" : "rounded-r-full"}`}>
      <motion.span
        className={`block h-full ${left ? "rounded-l-full" : "rounded-r-full"}`}
        style={{ background: colour }}
        initial={{ width: 0 }}
        animate={{ width: `${rating * 10}%` }}
        transition={{ delay, duration: 0.7, ease: "easeOut" }}
      />
    </span>
  );
}

function Rating({ who, value, colour, right }: { who: string; value: number; colour: string; right?: boolean }) {
  return (
    <p className={`flex items-baseline gap-2.5 ${right ? "flex-row-reverse text-right" : ""}`}>
      <span className="font-display text-4xl leading-none font-semibold" style={{ color: colour }}>
        {Number.isInteger(value) ? value : value.toFixed(1)}
        <span className="text-lg text-soft">/10</span>
      </span>
      <span className="font-semibold">{who}</span>
    </p>
  );
}

function Scale({ you, them, delay = 0 }: { you: number; them: number; delay?: number }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <Rating who="You" value={you} colour={YOU} />
        <Rating who="Them" value={them} colour={THEM} right />
      </div>
      <div className="mt-2 flex gap-1" aria-hidden>
        <Arm rating={you} colour={YOU} left delay={delay} />
        <Arm rating={them} colour={THEM} delay={delay} />
      </div>
    </div>
  );
}

/** Every point as a contest of two arguments: what each one proves, which is better, and why. */
export function PointsPanel({
  opening,
  titles,
  claims,
  results,
  verdict,
}: {
  opening: Opening;
  titles: string[];
  claims: UserClaim[];
  results: PointResult[];
  verdict: string;
}) {
  const answered = new Set(results.filter((r) => r.result !== "unanswered").map((r) => r.id));
  const loose = claims.filter((c) => !c.targets.some((t) => answered.has(t)));
  const round = (n: number) => Math.round(n * 10) / 10;
  return (
    <>
      <section className="grid items-center gap-x-12 gap-y-5 border-b border-line pb-7 md:grid-cols-[1.5fr_1fr]">
        <div>
          <h2 className="font-display text-2xl font-semibold">Whose case was better</h2>
          <p className="mt-2 text-lg leading-relaxed">{verdict}</p>
        </div>
        {results.length > 1 && (
          <Scale
            you={round(average(results.map((r) => r.yourRating)))}
            them={round(average(results.map((r) => r.theirRating)))}
          />
        )}
      </section>
      <ol className="divide-y divide-line">
        {opening.claims.map((c, i) => {
          const r = results.find((x) => x.id === c.id);
          if (!r) return null;
          const { heading, colour } = RESULT[r.result];
          const mine = claims.filter((u) => u.targets.includes(c.id));
          return (
            <motion.li
              key={c.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12 * i, duration: 0.35 }}
              className="py-8 last:pb-0"
            >
              <div className="grid items-end gap-x-12 gap-y-4 md:grid-cols-[1.5fr_1fr]">
                <div>
                  <h2 className="font-display text-2xl leading-snug font-semibold sm:text-3xl">
                    {titles[i] ?? c.text}
                  </h2>
                  <p className="mt-2 flex items-center gap-3 text-lg font-bold" style={{ color: colour }}>
                    <span className="light" aria-hidden />
                    {heading}
                  </p>
                </div>
                <Scale you={r.yourRating} them={r.theirRating} delay={0.3 + 0.12 * i} />
              </div>
              <p className="mt-4 max-w-4xl text-lg leading-relaxed">{r.why}</p>
              <div className="mt-5 grid gap-x-12 gap-y-5 md:grid-cols-2">
                <div className="border-t-3 pt-3" style={{ borderColor: YOU }}>
                  <h3 className="font-semibold">Your argument</h3>
                  {r.result !== "unanswered" &&
                    mine.map((u) => (
                      <blockquote key={u.id} className="mt-1 font-display text-lg leading-snug">
                        “{u.quote || u.text}”
                      </blockquote>
                    ))}
                  <p className="mt-2 text-soft">{r.yours}</p>
                </div>
                <div className="border-t-3 pt-3" style={{ borderColor: THEM }}>
                  <h3 className="font-semibold">Their argument</h3>
                  <blockquote className="mt-1 font-display text-lg leading-snug">“{c.text}”</blockquote>
                  {r.theirs && <p className="mt-2 text-soft">{r.theirs}</p>}
                </div>
              </div>
              {r.stronger && (
                <p className="mt-5 rounded-xl bg-mist px-5 py-4">
                  <strong>To make yours stronger: </strong>
                  {r.stronger}
                </p>
              )}
            </motion.li>
          );
        })}
      </ol>
      {loose.length > 0 && (
        <section className="mt-8 border-t border-line pt-6">
          <h2 className="font-semibold">Said, but it did not answer any of their points</h2>
          <ul className="mt-2 space-y-1.5 text-soft">
            {loose.map((c) => (
              <li key={c.id}>“{c.quote || c.text}”</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
