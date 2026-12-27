"use client";

import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ModelState } from "@/lib/models";
import { LIMITS, type Point } from "@/lib/types";
import { useDictation } from "@/lib/useDictation";
import { post } from "@/lib/useRound";
import type { Setup } from "./Home";
import { MicIcon } from "./MicIcon";

export type AgendaState = { motion: string; points: Point[]; chosen: string[]; seen: string[] };
type Cases = { points: Omit<Point, "id">[] };
const HAND = 4;

/** A card that leans towards the pointer, like something lying on a table. */
function Tilt({ children, className = "" }: { children: ReactNode; className?: string }) {
  const still = useReducedMotion();
  const [x, y] = [useMotionValue(0), useMotionValue(0)];
  const spring = { stiffness: 260, damping: 22 };
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-13, 13]), spring);
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [11, -11]), spring);
  return (
    <motion.div
      className={className}
      style={still ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left) / r.width - 0.5);
        y.set((e.clientY - r.top) / r.height - 0.5);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.div>
  );
}

function ArgumentCard({
  point,
  mine,
  place,
  full,
  onPick,
  onOpen,
}: {
  point: Point;
  mine: "for" | "against";
  place: number;
  full: boolean;
  onPick: () => void;
  onOpen: () => void;
}) {
  const picked = place > 0;
  return (
    <Tilt className="h-full">
      <div className={`card ${picked ? "card-picked" : ""}`}>
        <button
          type="button"
          aria-pressed={picked}
          disabled={!picked && full}
          onClick={onPick}
          className="flex flex-1 flex-col rounded-t-2xl p-5 pb-2 text-left disabled:cursor-not-allowed disabled:opacity-45"
        >
          <span className="flex h-9 items-center">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={picked ? place : "pick"}
                initial={{ scale: 0.4, opacity: 0, rotate: -25 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.6, opacity: 0 }}
                transition={{ type: "spring", stiffness: 520, damping: 24 }}
                className={
                  picked
                    ? "flex size-9 items-center justify-center rounded-full bg-brass text-lg font-bold text-ink"
                    : "size-9 rounded-full border-2 border-dashed border-line"
                }
              >
                {picked ? place : ""}
              </motion.span>
            </AnimatePresence>
            {point.own && <span className="ml-auto font-semibold text-action">Yours</span>}
          </span>
          <span className="mt-4 font-display text-[1.65rem] leading-[1.15] font-semibold text-balance">
            {point.title}
          </span>
          <span className="mt-3 line-clamp-2 sm:line-clamp-4 leading-snug text-soft">
            <span className="font-semibold">They’ll say: </span>
            {mine === "for" ? point.caseAgainst : point.caseFor}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="mx-5 mb-4 border-t border-line pt-3 text-left font-semibold text-action hover:underline"
        >
          See both sides
        </button>
      </div>
    </Tilt>
  );
}

function OwnCard({
  engine,
  busy,
  error,
  onMake,
}: {
  engine: ModelState;
  busy: boolean;
  error: string | null;
  onMake: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const latest = useRef("");
  const put = useCallback((next: string) => {
    latest.current = next.slice(0, LIMITS.point);
    setText(latest.current);
  }, []);
  const mic = useDictation(
    engine,
    useCallback(() => latest.current, []),
    put,
  );
  const on = mic.state === "listening" || mic.state === "opening";
  const make = async () => {
    await mic.stop();
    if (latest.current.trim().length < 3) return;
    if (await onMake(latest.current.trim())) put("");
  };
  const status =
    error ??
    mic.problem ??
    (busy
      ? "Writing the case for both sides…"
      : mic.state === "opening"
        ? "Opening the microphone…"
        : mic.state === "listening"
          ? "Listening. Say your argument."
          : mic.state === "finishing"
            ? "Catching your last words…"
            : "The AI argues both sides of it.");
  return (
    <form
      className={`card card-own ${busy ? "breathing" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <label htmlFor="own" className="px-5 pt-5 font-display text-[1.65rem] leading-tight font-semibold">
        Make your own
      </label>
      <div className="relative mx-4 mt-3 flex-1">
        <textarea
          id="own"
          value={text}
          maxLength={LIMITS.point}
          disabled={busy}
          onChange={(e) => {
            mic.cancel();
            put(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            void make();
          }}
          placeholder="Type any argument, or say it"
          className="h-full min-h-28 w-full resize-none rounded-xl bg-white/10 p-3 pr-12 leading-snug placeholder:text-sky/80"
        />
        {mic.supported && (
          <button
            type="button"
            aria-label={on ? "Stop speaking" : "Say it"}
            aria-pressed={on}
            disabled={busy || mic.state === "finishing"}
            onClick={() => void (on ? mic.stop() : mic.start())}
            className={`absolute right-2 bottom-2 flex size-10 items-center justify-center rounded-full transition-colors ${on ? "bg-no" : "bg-un hover:bg-action"}`}
          >
            <MicIcon on={on} className="size-5" />
          </button>
        )}
      </div>
      <p
        role="status"
        className={`mx-5 mt-2 min-h-10 text-sm leading-snug ${error || mic.problem ? "font-semibold text-brass" : "text-sky"}`}
      >
        {status}
      </p>
      <button
        type="submit"
        disabled={busy || text.trim().length < 3}
        className="press press-brass mx-4 mb-5 !min-h-11 text-base"
      >
        Make this card
      </button>
    </form>
  );
}

/** One card turned over and held up close, with both cases written out. */
function BothSides({
  point,
  mine,
  picked,
  full,
  onPick,
  onClose,
}: {
  point: Point;
  mine: "for" | "against";
  picked: boolean;
  full: boolean;
  onPick: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      aria-labelledby="both"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === box.current && onClose()}
      className="m-auto w-[min(58rem,calc(100vw-2rem))] max-w-none overflow-visible bg-transparent p-0 perspective-distant backdrop:bg-deep/70 backdrop:backdrop-blur-sm"
    >
      <motion.div
        initial={{ rotateY: -110, scale: 0.55, opacity: 0 }}
        animate={{ rotateY: 0, scale: 1, opacity: 1 }}
        exit={{ rotateY: 80, scale: 0.6, opacity: 0, transition: { duration: 0.2 } }}
        transition={{ type: "spring", stiffness: 150, damping: 19 }}
        className="sheet max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:p-9"
      >
        <h2 id="both" className="font-display text-3xl leading-tight font-semibold sm:text-4xl">
          {point.title}
        </h2>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {(["for", "against"] as const).map((side) => (
            <section key={side} className={`rounded-xl p-5 ${side === "for" ? "bg-yes/8" : "bg-no/7"}`}>
              <h3 className={`text-lg font-bold ${side === "for" ? "text-yes" : "text-no"}`}>
                {side === "for" ? "For" : "Against"}
                {side === mine && <span className="font-semibold text-ink">, your side</span>}
              </h3>
              <p className="mt-2 text-lg leading-relaxed">{side === "for" ? point.caseFor : point.caseAgainst}</p>
            </section>
          ))}
        </div>
        <div className="mt-7 flex flex-wrap gap-3">
          <button
            type="button"
            className="press press-blue px-7"
            disabled={!picked && full}
            onClick={() => {
              onPick();
              onClose();
            }}
          >
            {picked ? "Take it off the table" : "Debate this one"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {picked ? "Keep it" : "Put it back"}
          </button>
        </div>
      </motion.div>
    </dialog>
  );
}

export function Agenda({
  setup,
  agenda,
  engine,
  onChange,
  onBack,
  onOpen,
}: {
  setup: Setup;
  agenda: AgendaState | null;
  engine: ModelState;
  onChange: (update: (a: AgendaState | null) => AgendaState | null) => void;
  onBack: () => void;
  onOpen: (points: string[]) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [ownError, setOwnError] = useState<string | null>(null);
  const [dealing, setDealing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const { motion: topic, userSide } = setup;
  const loaded = agenda?.motion === topic;

  /** Deals a hand. Cards already picked stay on the table, and the rest are swapped for new ones. */
  const deal = useCallback(
    async (keep: AgendaState | null) => {
      request.current?.abort();
      const { signal } = (request.current = new AbortController());
      setError(null);
      setDealing(true);
      try {
        const body = { motion: topic, existing: keep?.seen.slice(-20) ?? [] };
        const data: Cases = await (await post("/api/points", body, signal)).json();
        onChange((a) => {
          const old = keep && a?.motion === topic ? a : null;
          const held = old?.points.filter((p) => old.chosen.includes(p.id) || p.own) ?? [];
          const first = (old?.seen.length ?? 0) + 1;
          const fresh = data.points
            .slice(0, Math.max(2, HAND - held.length))
            .map((p, i) => ({ ...p, id: `P${first + i}` }));
          return {
            motion: topic,
            points: [...held, ...fresh],
            chosen: old?.chosen ?? [],
            seen: [...(old?.seen ?? []), ...fresh.map((p) => p.title)],
          };
        });
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message);
      } finally {
        if (!signal.aborted) setDealing(false);
      }
    },
    [topic, onChange],
  );

  useEffect(() => {
    // Starts on the next tick, so React's double mount in development does not send two requests.
    const id = loaded ? undefined : setTimeout(() => deal(null));
    return () => clearTimeout(id);
  }, [loaded, deal]);
  useEffect(() => () => request.current?.abort(), []);

  const points = loaded ? agenda.points : [];
  const chosen = loaded ? agenda.chosen : [];
  const full = chosen.length >= LIMITS.maxPoints;
  const opened = points.find((p) => p.id === open);

  async function make(text: string) {
    setMaking(true);
    setOwnError(null);
    try {
      const body = { motion: topic, own: text, existing: points.map((p) => p.title) };
      const data: Cases = await (await post("/api/points", body)).json();
      const id = `P${(agenda?.seen.length ?? 0) + 1}`;
      onChange((a) => {
        if (a?.motion !== topic) return a;
        const room = a.chosen.length < LIMITS.maxPoints;
        return {
          ...a,
          points: [...a.points, { ...data.points[0], id }],
          chosen: room ? [...a.chosen, id] : a.chosen,
          seen: [...a.seen, data.points[0].title],
        };
      });
      setOpen(id);
      return true;
    } catch (e) {
      setOwnError((e as Error).message);
      return false;
    } finally {
      setMaking(false);
    }
  }

  const toggle = (id: string) =>
    onChange(
      (a) =>
        a && {
          ...a,
          chosen: a.chosen.includes(id) ? a.chosen.filter((c) => c !== id) : full ? a.chosen : [...a.chosen, id],
        },
    );

  return (
    <div className="mx-auto max-w-[88rem] px-4 pt-2 pb-32 sm:px-8">
      <div className="text-center">
        <h1 className="font-display text-4xl leading-tight font-medium sm:text-6xl">Pick your battles</h1>
        <p className="mx-auto mt-2 max-w-3xl text-lg text-sky">
          {topic}.{" "}
          <button type="button" onClick={onBack} className="font-semibold text-white underline underline-offset-4">
            Change it
          </button>
        </p>
      </div>

      {error && (
        <div role="alert" className="sheet mx-auto mt-8 max-w-md p-6 text-center">
          <p className="text-lg">{error}</p>
          <button type="button" className="press press-blue mt-4 px-7" onClick={() => deal(loaded ? agenda : null)}>
            Try again
          </button>
        </div>
      )}

      <ul className="mt-8 flex flex-wrap items-stretch justify-center gap-4 perspective-[1400px] sm:gap-5">
        <AnimatePresence mode="popLayout">
          {!loaded &&
            !error &&
            Array.from({ length: HAND }, (_, i) => (
              <motion.li
                key={`back-${i}`}
                initial={{ opacity: 0, y: -260, rotateZ: -24 + i * 14 }}
                animate={{ opacity: 1, y: 0, rotateZ: 0 }}
                exit={{ rotateY: 90, transition: { duration: 0.18, delay: i * 0.05 } }}
                transition={{ type: "spring", stiffness: 120, damping: 16, delay: i * 0.09 }}
                className="card-slot"
                aria-hidden
              >
                <div className="card card-back breathing" style={{ animationDelay: `${i * 0.2}s` }}>
                  <svg viewBox="0 0 48 30" className="m-auto w-24" fill="none" strokeLinecap="round" strokeWidth="3">
                    <path d="M3 27a21 21 0 0 1 42 0M11.5 27a12.5 12.5 0 0 1 25 0" stroke="currentColor" />
                    <circle cx="24" cy="26" r="3" fill="currentColor" />
                  </svg>
                </div>
              </motion.li>
            ))}
          {points.map((p, i) => (
            <motion.li
              key={p.id}
              layout
              initial={{ opacity: 0, rotateY: -95 }}
              animate={{ opacity: 1, rotateY: 0, y: chosen.includes(p.id) ? -12 : 0 }}
              exit={{ opacity: 0, y: 140, rotateZ: 12, transition: { duration: 0.25 } }}
              transition={{
                type: "spring",
                stiffness: 210,
                damping: 21,
                rotateY: { type: "spring", stiffness: 130, damping: 16, delay: p.own ? 0 : 0.2 + (i % HAND) * 0.08 },
              }}
              className="card-slot"
            >
              <ArgumentCard
                point={p}
                mine={userSide}
                place={chosen.indexOf(p.id) + 1}
                full={full}
                onPick={() => toggle(p.id)}
                onOpen={() => setOpen(p.id)}
              />
            </motion.li>
          ))}
          {loaded && (
            <motion.li
              key="own"
              layout
              initial={{ opacity: 0, y: 60 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 160, damping: 20, delay: 0.45 }}
              className="card-slot"
            >
              <OwnCard engine={engine} busy={making} error={ownError} onMake={make} />
            </motion.li>
          )}
        </AnimatePresence>
      </ul>
      {!loaded && !error && (
        <p role="status" className="mt-6 text-center text-lg text-sky">
          Dealing the arguments this turns on…
        </p>
      )}

      {loaded && (
        <motion.div
          initial={{ y: 90 }}
          animate={{ y: 0 }}
          transition={{ type: "spring", stiffness: 160, damping: 22, delay: 0.5 }}
          className="fixed inset-x-0 bottom-0 z-10 bg-linear-to-t from-deep via-deep/85 to-transparent px-4 pt-10 pb-4"
        >
          <div className="mx-auto flex max-w-3xl items-center justify-center gap-x-5 max-sm:gap-x-3">
            <button
              type="button"
              className="btn btn-hall whitespace-nowrap max-sm:px-3"
              disabled={dealing}
              onClick={() => void deal(agenda)}
            >
              {dealing ? "Dealing…" : "Deal new cards"}
            </button>
            <p
              className="flex items-center gap-1.5 max-sm:hidden"
              aria-label={`${chosen.length} of ${LIMITS.maxPoints} picked`}
            >
              {Array.from({ length: LIMITS.maxPoints }, (_, i) => (
                <motion.span
                  key={i}
                  aria-hidden
                  animate={{ scale: i < chosen.length ? [1, 1.45, 1] : 1 }}
                  transition={{ duration: 0.3 }}
                  className={`h-5 w-3.5 rounded-[3px] ${i < chosen.length ? "bg-brass" : "bg-white/25"}`}
                />
              ))}
            </p>
            <button
              type="button"
              disabled={!chosen.length}
              className="press press-brass px-7 text-lg whitespace-nowrap max-sm:flex-1 max-sm:px-3 max-sm:text-base"
              onClick={() => onOpen(chosen.map((id) => points.find((p) => p.id === id)!.title))}
            >
              {chosen.length ? "Start the debate" : "Pick a card"}
            </button>
          </div>
        </motion.div>
      )}

      <AnimatePresence>
        {opened && (
          <BothSides
            key={opened.id}
            point={opened}
            mine={userSide}
            picked={chosen.includes(opened.id)}
            full={full}
            onPick={() => toggle(opened.id)}
            onClose={() => setOpen(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
