"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { joinTakes, type Mark } from "@/lib/delivery";
import type { ModelState } from "@/lib/models";
import { LIMITS, type Opening } from "@/lib/types";
import { useAi } from "@/lib/useAi";
import { useCamera } from "@/lib/useCamera";
import { useDictation, type Hear } from "@/lib/useDictation";
import type { Performance, RoundConfig } from "@/lib/useRound";
import { useSound } from "@/lib/useSound";
import { CameraCard } from "./CameraCard";
import { MicIcon } from "./MicIcon";
import { MicWave } from "./MicWave";

const now = () => performance.now() / 1000;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function YourTurn({
  opening,
  config,
  startWith,
  engine,
  level,
  onSpeaking,
  onSubmit,
}: {
  opening: Opening;
  config: RoundConfig;
  startWith: string;
  engine: ModelState;
  level: RefObject<(() => number) | null>;
  onSpeaking: (on: boolean) => void;
  onSubmit: (text: string, performance: Performance | null) => void;
}) {
  const [text, setTextState] = useState(startWith);
  const [open, setOpen] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [empty, setEmpty] = useState(false);
  const latest = useRef(startWith);
  const typed = useRef(!!startWith);
  const marks = useRef<Mark[]>([]);
  const takes = useRef<[number, number][]>([]);
  const heard = useRef("");
  const area = useRef<HTMLTextAreaElement>(null);
  const ring = useRef<HTMLSpanElement>(null);

  const ai = useAi();
  const [share, setShare] = useState(false);
  const camera = useCamera();
  const { record } = camera;
  const setText = useCallback((next: string) => {
    latest.current = next.slice(0, LIMITS.rebuttal);
    setTextState(latest.current);
    setEmpty(false);
  }, []);
  const hear = useCallback<Hear>(
    (next, when) => {
      setText(next);
      const total = latest.current.length;
      heard.current = latest.current;
      if (when && "better" in when) {
        // The same speech with some words corrected, so each time moves along with its place in the text.
        const last = marks.current.at(-1)?.chars ?? 0;
        const stretch = last > when.better ? (total - when.better) / (last - when.better) : 1;
        marks.current = marks.current.map((m) =>
          m.chars <= when.better ? m : { ...m, chars: Math.round(when.better + (m.chars - when.better) * stretch) },
        );
        return;
      }
      // A better version of the same sentence replaces the times of the earlier one.
      const from = when?.from ?? Infinity;
      marks.current = marks.current.filter((m) => m.t < from && m.chars <= total);
      if (when) {
        marks.current.push({ t: when.from, chars: Math.min(when.kept, total) });
        marks.current.push({ t: when.to, chars: total });
      }
      if (area.current) area.current.scrollTop = area.current.scrollHeight;
    },
    [setText],
  );
  const mic = useDictation(
    engine,
    useCallback(() => latest.current, []),
    hear,
  );
  const sound = useSound(mic.stream);
  const listening = mic.state === "listening";
  const busy = mic.state === "opening" || mic.state === "finishing";

  useEffect(() => {
    if (!listening) return;
    const from = now();
    const spoken = takes.current.reduce((s, [a, b]) => s + b - a, 0);
    if (!takes.current.length) record(from);
    takes.current.push([from, Infinity]);
    level.current = () => sound.level.current;
    onSpeaking(true);
    const id = setInterval(() => setSeconds(spoken + now() - from), 250);
    let frame = requestAnimationFrame(function pulse() {
      frame = requestAnimationFrame(pulse);
      ring.current?.style.setProperty("--loud", String(Math.sqrt(sound.level.current)));
    });
    return () => {
      clearInterval(id);
      cancelAnimationFrame(frame);
      takes.current.at(-1)![1] = now();
      level.current = null;
      onSpeaking(false);
    };
  }, [listening, record, level, sound.level, onSpeaking]);

  const submit = async () => {
    if (mic.state === "finishing") return;
    await mic.stop(); // Waits until the last words have arrived.
    if (!latest.current.trim()) return setEmpty(true);
    const { frames, stills, baseline } = camera.finish();
    const list = takes.current.map(([a, b]): [number, number] => [a, Math.min(b, now())]);
    const performance: Performance | null = list.length
      ? {
          recording: joinTakes({ frames, baseline, sound: sound.take(), marks: marks.current }, list),
          // Typed words were never spoken, so speed and timing cannot be read from a mix of the two.
          heard: typed.current ? "" : heard.current,
          stills,
          share: !!ai?.here || share,
        }
      : null;
    onSubmit(latest.current, performance);
  };
  const settingUp = camera.state === "starting" || camera.state === "aim" || camera.state === "measuring";
  const status = settingUp
    ? "Finish setting up the camera first"
    : mic.state === "opening"
      ? "Opening the microphone…"
      : mic.state === "finishing"
        ? "Checking every word…"
        : listening
          ? text || engine.state === "ready"
            ? "Listening"
            : "Listening. Your words will appear in a moment."
          : takes.current.length
            ? "Press to keep speaking"
            : "Press and speak";

  return (
    <div className="mx-auto grid max-w-7xl items-start gap-5 px-4 pt-2 pb-10 sm:px-8 lg:grid-cols-[1.35fr_1fr]">
      <form
        className="sheet p-5 sm:p-7"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h1 className="font-display text-3xl font-semibold sm:text-4xl">Answer your opponent</h1>

        {mic.supported && (
          <div className="mt-5 flex items-center gap-5">
            <span ref={ring} className={`mic-ring ${listening ? "mic-live" : ""}`}>
              <button
                type="button"
                aria-label={listening ? "Stop speaking" : takes.current.length ? "Keep speaking" : "Start speaking"}
                aria-pressed={listening}
                disabled={busy || (settingUp && !listening)}
                onClick={() => {
                  setEmpty(false);
                  void (listening ? mic.stop() : mic.start());
                }}
                className={`mic-button ${listening ? "mic-button-on" : ""}`}
              >
                <MicIcon on={listening} className="size-9" />
              </button>
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3 text-lg font-semibold">
                <span role="status">{status}</span>
                {seconds > 0 && <span className="tabular-nums">{clock(seconds)}</span>}
              </p>
              <MicWave level={sound.level} on={listening} />
            </div>
          </div>
        )}

        {mic.silent && (
          <p role="alert" className="mt-3 rounded-lg bg-brass/30 px-4 py-3 font-semibold">
            No sound is coming from {mic.silent}. Check that it isn’t muted
            {mic.devices.length > 1 ? ", or pick another microphone below." : "."}
          </p>
        )}
        {(mic.problem || empty) && (
          <p role="alert" className="mt-3 font-semibold text-no">
            {mic.problem ?? "No words came through. Speak again, or type your answer."}
          </p>
        )}

        <label htmlFor="rebuttal" className="sr-only">
          Your answer
        </label>
        <textarea
          ref={area}
          id="rebuttal"
          rows={6}
          maxLength={LIMITS.rebuttal}
          value={text}
          onChange={(e) => {
            mic.cancel();
            typed.current = true;
            setText(e.target.value);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && void submit()}
          placeholder={
            mic.supported
              ? "Your words appear here as you speak. You can fix them, or just type."
              : "They said… but that fails because…"
          }
          className="field mt-4 block resize-y text-xl leading-relaxed"
        />

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          {mic.devices.length > 1 && (
            <label className="flex min-w-0 items-center gap-2 text-sm text-soft">
              Microphone
              <select
                value={mic.device}
                onChange={(e) => void mic.choose(e.target.value)}
                className="max-w-52 truncate rounded-md border border-line bg-white px-2 py-1.5 text-ink"
              >
                {mic.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {text.length > LIMITS.rebuttal * 0.7 && (
            <span className="text-sm text-soft tabular-nums">
              {(LIMITS.rebuttal - text.length).toLocaleString("en-US")} characters left
            </span>
          )}
          <button
            type="submit"
            disabled={mic.state === "finishing" || (!text.trim() && !listening)}
            className="press press-blue ml-auto px-8 text-lg"
          >
            Submit my answer
          </button>
        </div>
        {engine.state === "loading" && (
          <p className="mt-3 text-sm text-soft">
            Speech recognition is still loading{engine.progress > 0 && ` (${engine.progress}%)`}. You can start now, and
            your words will catch up.
          </p>
        )}
        {!mic.supported && (
          <p className="mt-3 text-sm text-soft">
            To speak, and get feedback on your delivery, open this page in Chrome, Edge or Safari.
          </p>
        )}
      </form>

      <div className="grid gap-5">
        <section className="sheet px-5 py-4" aria-label="What they said">
          {opening.steelman && (
            <details className="border-b border-line pb-3">
              <summary className="font-semibold text-action">The best case for your side</summary>
              <p className="mt-2">{opening.steelman}</p>
            </details>
          )}
          <ol className="divide-y divide-line">
            {opening.claims.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-expanded={open === c.id}
                  onClick={() => setOpen(open === c.id ? null : c.id)}
                  className="flex w-full items-start gap-3 py-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    {config.points[i] && (
                      <span className="block text-sm font-semibold text-action">{config.points[i]}</span>
                    )}
                    <span className="block leading-snug font-semibold">{c.text}</span>
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    className={`mt-1 size-5 flex-none text-soft transition-transform duration-300 ${open === c.id ? "rotate-180" : ""}`}
                    fill="none"
                    aria-hidden
                  >
                    <path d="m5 9 7 7 7-7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </button>
                <div
                  className="grid transition-[grid-template-rows] duration-300"
                  style={{ gridTemplateRows: open === c.id ? "1fr" : "0fr" }}
                >
                  <p className="overflow-hidden text-soft" inert={open !== c.id}>
                    <span className="block pb-3">{c.speech}</span>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <CameraCard camera={camera} live={listening} ai={ai} share={share} onShare={setShare} />
      </div>
    </div>
  );
}
