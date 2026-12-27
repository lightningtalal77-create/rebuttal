"use client";

import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { clearHistory, useHistory } from "@/lib/history";
import { summarise, type Average } from "@/lib/record";

const TIP: Record<string, string> = {
  responsiveness: "Start each answer by naming the claim you are answering.",
  logic: "Say “because” after every claim, then finish the sentence.",
  evidence: "Bring one example that a listener could look up.",
  impact: "End by saying why your point matters more than theirs.",
  coverage: "Give every point at least one sentence, even a short one.",
  eyes: "Finish each sentence while looking into the lens.",
  posture: "Sit tall and level your shoulders before you start.",
  hands: "Keep your hands in view, and let one gesture mark each main point.",
  steadiness: "Plant both feet and let your hands do the moving.",
  pace: "Aim for 115 to 170 words a minute.",
  pauses: "Stop for a beat after each main point.",
  tone: "Lift your voice on the words that matter.",
};

function Averages({ title, items, empty }: { title: string; items: Average[]; empty: string }) {
  return (
    <section>
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-soft">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((a, i) => (
            <li key={a.key} className="grid grid-cols-[7.75rem_1fr_2rem_auto] items-center gap-3">
              <span>{a.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-mist" aria-hidden>
                <motion.span
                  className="block h-full rounded-full bg-un"
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(2, a.value)}%` }}
                  transition={{ delay: 0.04 * i, duration: 0.6, ease: "easeOut" }}
                />
              </span>
              <span className="text-right font-semibold tabular-nums">{a.value}</span>
              <span
                className={`text-sm font-semibold tabular-nums ${a.change === null ? "" : "w-14"} ${!a.change ? "text-soft" : a.change > 0 ? "text-yes" : "text-no"}`}
              >
                {a.change === null
                  ? ""
                  : a.change === 0
                    ? "same"
                    : a.change > 0
                      ? `up ${a.change}`
                      : `down ${-a.change}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TrackRecord() {
  const rounds = useHistory();
  const [confirming, setConfirming] = useState(false);
  const r = useMemo(() => summarise(rounds), [rounds]);

  if (!rounds.length) {
    return (
      <div className="mx-auto max-w-3xl px-5 pt-16 text-center sm:px-8">
        <h1 className="font-display text-5xl font-medium">No debates on record yet</h1>
        <p className="mt-4 text-lg text-sky">
          Finish one and your scores, the points you won and your delivery will be kept here, on this device only.
        </p>
      </div>
    );
  }
  const bars = (
    [
      ["Won", r.points.won, "#12805a"],
      ["Contested", r.points.contested, "#d99412"],
      ["Lost", r.points.lost, "#b93434"],
    ] as const
  ).filter(([, n]) => n);

  return (
    <div className="mx-auto max-w-6xl px-5 pt-4 pb-16 sm:px-8">
      <h1 className="font-display text-4xl font-medium sm:text-6xl">Your track record</h1>
      {r.focus && (
        <p className="mt-3 max-w-3xl text-lg text-sky">
          Work on <strong className="text-white">{r.focus.label.toLowerCase()}</strong> next. {TIP[r.focus.key]}
        </p>
      )}

      <div className="sheet mt-7 p-5 sm:p-8">
        <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[1.5fr_1fr]">
          <section>
            <h2 className="font-display text-2xl font-semibold">Scores out of 20</h2>
            {r.trend.length < 2 ? (
              <p className="mt-2 text-lg">
                You scored <strong>{r.trend[0].total}</strong> in your first debate. Finish another to see the trend.
              </p>
            ) : (
              <div
                className="mt-3 h-56"
                role="img"
                aria-label={`Scores from first to latest: ${r.trend.map((t) => t.total).join(", ")}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={r.trend.slice(-30)}
                    margin={{ top: 8, right: 12, bottom: 0, left: -24 }}
                    accessibilityLayer={false}
                  >
                    <CartesianGrid vertical={false} stroke="#d3e1ea" />
                    <XAxis
                      dataKey="n"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#48627a", fontSize: 13 }}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, 20]}
                      ticks={[0, 5, 10, 15, 20]}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "#48627a", fontSize: 13 }}
                    />
                    <Tooltip
                      cursor={{ stroke: "#48627a" }}
                      content={({ active, payload }) =>
                        active && payload?.[0] ? (
                          <div className="max-w-64 rounded-lg bg-ink px-3 py-2 text-sm text-white">
                            <strong>{payload[0].payload.total} out of 20</strong>
                            <br />
                            {payload[0].payload.motion}
                          </div>
                        ) : null
                      }
                    />
                    <Line
                      dataKey="total"
                      stroke="#0072a8"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#0072a8", strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                      animationDuration={700}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
          <section>
            <h2 className="font-display text-2xl font-semibold">Points argued</h2>
            {r.points.all === 0 ? (
              <p className="mt-2 text-soft">Your next debate will start this count.</p>
            ) : (
              <>
                <div className="mt-4 flex h-9 gap-0.5 overflow-hidden rounded-lg" aria-hidden>
                  {bars.map(([label, n, colour]) => (
                    <motion.span
                      key={label}
                      style={{ background: colour }}
                      initial={{ flexGrow: 0 }}
                      animate={{ flexGrow: n }}
                      transition={{ duration: 0.7, ease: "easeOut" }}
                    />
                  ))}
                </div>
                <ul className="mt-4 space-y-1.5 text-lg">
                  {bars.map(([label, n, colour]) => (
                    <li key={label} className="flex items-center gap-3">
                      <span className="light" style={{ color: colour }} aria-hidden />
                      {label}
                      <strong className="ml-auto tabular-nums">{n}</strong>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-soft">
                  You won {Math.round((100 * r.points.won) / r.points.all)}% of {r.points.all} points.
                </p>
              </>
            )}
          </section>
        </div>
        <div className="mt-8 grid gap-x-12 gap-y-8 border-t border-line pt-7 lg:grid-cols-2">
          <Averages title="Your arguments" items={r.argument} empty="Your next debate will start this." />
          <Averages
            title="Your delivery"
            items={r.delivery}
            empty="Speak an answer with the camera on to start this."
          />
        </div>
        <p className="mt-5 text-sm text-soft">
          Averages of your last five debates, out of 100. The change is against everything before them.
        </p>
      </div>

      <section className="sheet mt-6 p-5 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold">Past debates</h2>
          {confirming ? (
            <span className="flex flex-wrap items-center gap-3">
              Delete every debate? This cannot be undone.
              <button
                type="button"
                className="btn border-no text-no"
                onClick={() => {
                  clearHistory();
                  setConfirming(false);
                }}
              >
                Delete all
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                Keep them
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="font-semibold text-action hover:underline"
              onClick={() => setConfirming(true)}
            >
              Delete record
            </button>
          )}
        </div>
        <ul className="mt-2 divide-y divide-line">
          {rounds.map((x) => (
            <li key={x.at} className="grid gap-x-6 gap-y-1 py-3.5 sm:grid-cols-[6.5rem_1fr_auto] sm:items-center">
              <time dateTime={new Date(x.at).toISOString()} className="text-soft">
                {new Date(x.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
              </time>
              <span>
                <span className="font-semibold">{x.motion}</span>
                <span className="block text-sm text-soft">
                  You spoke {x.userSide} it
                  {x.champion && ", against a champion"}
                  {x.points.length > 0 &&
                    `. Won ${x.points.filter((p) => p.result === "won").length} of ${x.points.length} points`}
                  {x.delivery?.score != null && `. Delivery ${x.delivery.score} out of 100`}.
                </span>
              </span>
              <strong className="tabular-nums">{x.total} / 20</strong>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
