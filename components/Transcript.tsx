"use client";

import { useId, useMemo, useRef, useState } from "react";
import { locate } from "@/lib/checks";
import type { Fallacy } from "@/lib/types";

const title = (s: string) => s[0].toUpperCase() + s.slice(1);

/** The user's words again, with each flagged span underlined and explained on hover, focus or tap. */
export function Transcript({ text, fallacies }: { text: string; fallacies: Fallacy[] }) {
  const box = useRef<HTMLDivElement>(null);
  const tipId = useId();
  const [tip, setTip] = useState<{ f: Fallacy; left: number; top: number } | null>(null);

  const parts = useMemo(() => {
    const spans = fallacies
      .flatMap((f) => {
        const at = locate(f.span, text);
        return at ? [{ ...at, f }] : [];
      })
      .sort((a, b) => a.start - b.start);
    const out: { text: string; f?: Fallacy }[] = [];
    let pos = 0;
    for (const s of spans) {
      if (s.start < pos) continue; // Overlaps the previous span. It is still listed below.
      out.push({ text: text.slice(pos, s.start) }, { text: text.slice(s.start, s.end), f: s.f });
      pos = s.end;
    }
    out.push({ text: text.slice(pos) });
    return out;
  }, [text, fallacies]);

  const show = (el: HTMLElement, f: Fallacy) => {
    const outer = box.current!.getBoundingClientRect();
    const rect = el.getClientRects()[0];
    const width = Math.min(320, outer.width);
    setTip({
      f,
      left: Math.max(0, Math.min(rect.left - outer.left, outer.width - width)),
      top: el.getBoundingClientRect().bottom - outer.top + 8,
    });
  };

  return (
    <section className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div>
        <h2 className="font-display text-2xl font-semibold">What you said</h2>
        <div ref={box} className="relative mt-3 max-w-[70ch] text-lg leading-loose break-words whitespace-pre-wrap">
          {parts.map((p, i) =>
            p.f ? (
              <mark
                key={i}
                tabIndex={0}
                className="fallacy"
                aria-describedby={tip?.f === p.f ? tipId : undefined}
                onMouseEnter={(e) => show(e.currentTarget, p.f!)}
                onMouseLeave={() => setTip(null)}
                onFocus={(e) => show(e.currentTarget, p.f!)}
                onBlur={() => setTip(null)}
                onKeyDown={(e) => e.key === "Escape" && setTip(null)}
              >
                {p.text}
              </mark>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
          {tip && (
            <div
              id={tipId}
              role="tooltip"
              style={{ left: tip.left, top: tip.top }}
              className="absolute z-20 w-80 max-w-full rounded-xl bg-ink px-4 py-3 text-base leading-snug whitespace-normal text-white shadow-xl"
            >
              <strong className="block">{title(tip.f.type)}</strong>
              {tip.f.explanation}
            </div>
          )}
        </div>
      </div>
      <div className="rounded-xl bg-mist p-6">
        <h2 className="font-display text-2xl font-semibold">
          {fallacies.length === 0 ? "No fallacies flagged" : `Fallacies flagged: ${fallacies.length}`}
        </h2>
        {fallacies.length === 0 ? (
          <p className="mt-2 text-soft">The judge found no faulty reasoning to underline this round.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {fallacies.map((f, i) => (
              <li key={i} className="rounded-lg bg-white px-4 py-3">
                <strong className="text-no">{title(f.type)}</strong>
                <p className="mt-0.5 text-soft">{f.explanation}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
