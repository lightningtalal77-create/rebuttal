"use client";

import { toPng } from "html-to-image";
import { useRef, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart } from "recharts";
import { total } from "@/lib/history";
import { DIMENSION_LABEL as LABEL } from "@/lib/labels";
import { DIMENSIONS, type DimensionScore, type Score, type Side } from "@/lib/types";

function Row({ name, d }: { name: string; d: DimensionScore }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-line py-3 first:border-0 first:pt-0">
      <dt className="text-lg font-semibold">{name}</dt>
      <dd className="flex items-center gap-3" aria-label={d.discarded ? "Not scored" : `${d.score} out of 4`}>
        <span className="flex gap-1" aria-hidden>
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={`h-2.5 w-7 rounded-full ${n <= d.score ? "bg-un" : "bg-sky/60"}`} />
          ))}
        </span>
        <span className="w-4 text-right font-semibold tabular-nums" aria-hidden>
          {d.discarded ? "–" : d.score}
        </span>
      </dd>
      <dd className="col-span-2 mt-0.5 text-soft">
        {d.rationale}
        {d.quote && <q className="mt-1 line-clamp-2 text-sm text-ink">{d.quote}</q>}
      </dd>
    </div>
  );
}

export function Scorecard({ score, motion, side }: { score: Score; motion: string; side: Side }) {
  const card = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState<"idle" | "busy" | "failed">("idle");
  const data = DIMENSIONS.map((d) => ({ name: LABEL[d], score: score[d].score }));

  async function download() {
    setSaving("busy");
    try {
      const url = await toPng(card.current!, { pixelRatio: 2 });
      const a = document.createElement("a");
      a.href = url;
      a.download = "rebuttal-scorecard.png";
      a.click();
      setSaving("idle");
    } catch (e) {
      console.warn("Scorecard export failed", e);
      setSaving("failed");
    }
  }

  return (
    <section>
      {/* The card carries its own margin, so the downloaded picture has one too. */}
      <div className="-m-4 sm:-m-6">
        <div ref={card} className="bg-white p-4 sm:p-6">
          <div className="flex flex-wrap-reverse items-start justify-between gap-x-6 gap-y-3 sm:flex-nowrap">
            <div>
              <h2 className="font-display text-3xl font-semibold">Rebuttal scorecard</h2>
              <p className="mt-1 text-soft">
                {side === "for" ? "Arguing for" : "Arguing against"}: {motion}
              </p>
            </div>
            <p className="font-display text-5xl leading-none font-semibold whitespace-nowrap">
              {total(score)}
              <span className="text-2xl text-soft"> / 20</span>
            </p>
          </div>

          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 lg:grid-cols-[24rem_minmax(0,1fr)]">
            <div className="flex items-center justify-center rounded-2xl bg-mist py-4" aria-hidden>
              <div className="lg:scale-125">
                <RadarChart width={300} height={260} data={data} outerRadius={82} accessibilityLayer={false}>
                  <PolarGrid stroke="#b4cddc" />
                  <PolarAngleAxis dataKey="name" tick={{ fill: "var(--color-ink)", fontSize: 13 }} />
                  <PolarRadiusAxis domain={[0, 4]} tickCount={5} tick={false} axisLine={false} />
                  <Radar
                    dataKey="score"
                    stroke="var(--color-un)"
                    strokeWidth={3}
                    fill="var(--color-un)"
                    fillOpacity={0.25}
                    dot={{ r: 4, fill: "var(--color-un)", fillOpacity: 1 }}
                  />
                </RadarChart>
              </div>
            </div>
            <dl>
              {DIMENSIONS.map((d) => (
                <Row key={d} name={LABEL[d]} d={score[d]} />
              ))}
            </dl>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {(
              [
                ["Biggest strength", score.biggestStrength, "text-yes"],
                ["Biggest miss", score.biggestMiss, "text-no"],
                ["Next step", score.nextStep, "text-action"],
              ] as const
            ).map(([heading, text, colour]) => (
              <div key={heading} className="border-t-3 border-line pt-3">
                <h3 className={`text-lg font-bold ${colour}`}>{heading}</h3>
                <p className="mt-1">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-4">
        <button type="button" className="btn" onClick={download} disabled={saving === "busy"}>
          {saving === "busy" ? "Making the image…" : "Download scorecard as PNG"}
        </button>
        {saving === "failed" && (
          <p role="alert" className="text-no">
            The image could not be made. Take a screenshot instead.
          </p>
        )}
      </div>
    </section>
  );
}
