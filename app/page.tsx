"use client";

import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useCallback, useMemo, useRef, useState } from "react";
import { Agenda, type AgendaState } from "@/components/Agenda";
import { Hall, type Scene } from "@/components/Hall";
import { Home, type Setup } from "@/components/Home";
import { Listening } from "@/components/Listening";
import { Results } from "@/components/Results";
import { TrackRecord } from "@/components/TrackRecord";
import { YourTurn } from "@/components/YourTurn";
import { roomVote } from "@/lib/vote";
import { useModelStatus } from "@/lib/useModelStatus";
import { useRound } from "@/lib/useRound";

const MIDDLE =
  "bg-[radial-gradient(ellipse_62%_58%_at_50%_50%,rgb(3_26_44/0.74),rgb(3_26_44/0.42)_58%,rgb(3_26_44/0))]";
const SHADE: Record<string, string> = {
  home: MIDDLE,
  deciding: MIDDLE,
  listen: "bg-linear-to-t from-deep via-deep/75 via-38% to-transparent to-62%",
  agenda: "bg-deep/30",
  results: "bg-linear-to-b from-deep/75 to-transparent to-45%",
  record: "bg-deep/35",
  turn: "bg-deep/25",
};

export default function Page() {
  const round = useRound();
  const engine = useModelStatus("/api/listen");
  const voice = useModelStatus("/api/voice");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [planning, setPlanning] = useState(false);
  const [agenda, setAgenda] = useState<AgendaState | null>(null);
  const [record, setRecord] = useState(false);
  const [heard, setHeard] = useState(0); // The id of the round whose opening has been heard.
  const [editing, setEditing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const level = useRef<(() => number) | null>(null);
  const { config, phase, score, error, id } = round;

  const screen = record
    ? "record"
    : !config
      ? planning && setup
        ? "agenda"
        : "home"
      : score
        ? "results"
        : error && !editing
          ? "problem"
          : phase === "parsing" || phase === "scoring"
            ? "deciding"
            : heard === id && round.opening
              ? "turn"
              : "listen";

  const vote = useMemo(() => (score ? roomVote(score) : undefined), [score]);
  const name = config?.country || "Opponent";
  const scene = useMemo((): Scene => {
    const at = (view: Scene["view"], mood: Scene["mood"] = "calm", more?: Partial<Scene>): Scene => ({
      view,
      mood,
      speaker: false,
      name,
      ...more,
    });
    switch (screen) {
      case "results":
        return at("vote", "vote", { vote });
      case "deciding":
        return at("orbit", "deciding");
      case "listen":
        return at("podium", "speaking", { speaker: true });
      case "turn":
        return at("floor", speaking ? "speaking" : "calm");
      case "agenda":
        return at("agenda");
      case "record":
        return at("record");
      default:
        return at("home");
    }
  }, [screen, vote, speaking, name]);

  const done = useCallback(() => setHeard(id), [id]);
  const begin = (next: Parameters<typeof round.start>[0]) => {
    setEditing(false);
    void round.start(next);
  };
  const leave = () => {
    round.reset();
    setPlanning(false);
    setEditing(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <MotionConfig reducedMotion="user">
      <Hall scene={scene} level={level} />
      {/* Dims the hall just where words sit straight on it. */}
      <AnimatePresence>
        <motion.div
          key={SHADE[screen] ?? "none"}
          aria-hidden
          className={`pointer-events-none fixed inset-0 z-[-1] ${SHADE[screen] ?? ""}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
        />
      </AnimatePresence>
      <header className="mx-auto flex h-18 max-w-7xl items-center justify-between px-5 sm:px-8">
        <button
          type="button"
          onClick={() => {
            setRecord(false);
            leave();
          }}
          className="flex items-center gap-2.5 font-display text-2xl font-semibold"
        >
          <svg viewBox="0 0 48 30" className="h-6" fill="none" strokeLinecap="round" strokeWidth="4" aria-hidden>
            <path d="M3 27a21 21 0 0 1 42 0" stroke="#009edb" />
            <path d="M11.5 27a12.5 12.5 0 0 1 25 0" stroke="#84d0f4" />
            <circle cx="24" cy="26" r="3.6" fill="#e2bd78" />
          </svg>
          Rebuttal
        </button>
        <nav className="flex items-center gap-2">
          {config && !record && (
            <button
              type="button"
              className={`px-3 py-2 font-semibold whitespace-nowrap text-sky hover:text-white ${score ? "max-sm:hidden" : ""}`}
              onClick={leave}
            >
              {score ? "New debate" : "Leave debate"}
            </button>
          )}
          {/* Opening the record mid-debate would cut the speech off, so it waits until the end. */}
          {(!config || score || record) && (
            <button type="button" className="btn btn-hall whitespace-nowrap" onClick={() => setRecord(!record)}>
              {record ? "Close record" : "Track record"}
            </button>
          )}
        </nav>
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main
          key={`${screen}-${id}`}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
        >
          {screen === "record" && <TrackRecord />}
          {screen === "home" && (
            <Home
              last={setup}
              onNext={(s) => {
                setSetup(s);
                setPlanning(true);
                window.scrollTo({ top: 0 });
              }}
            />
          )}
          {screen === "agenda" && (
            <Agenda
              setup={setup!}
              agenda={agenda}
              engine={engine}
              onChange={setAgenda}
              onBack={() => setPlanning(false)}
              onOpen={(points) => begin({ ...setup!, points })}
            />
          )}
          {screen === "listen" && (
            <Listening round={round} config={config!} voice={voice} level={level} onDone={done} />
          )}
          {screen === "turn" && (
            <YourTurn
              opening={round.opening!}
              config={config!}
              startWith={round.rebuttal}
              engine={engine}
              level={level}
              onSpeaking={setSpeaking}
              onSubmit={(text, performance) => {
                setEditing(false);
                window.scrollTo({ top: 0 });
                void round.submit(text, performance);
              }}
            />
          )}
          {screen === "deciding" && (
            <div className="flex min-h-[65dvh] items-center justify-center px-5 text-center" role="status">
              <div>
                <p className="font-display text-4xl font-medium sm:text-6xl">The assembly is deciding</p>
                <p className="mt-4 text-lg text-sky">
                  {phase === "parsing"
                    ? "Matching your answer to each point."
                    : "Weighing each point and checking the quotes."}
                </p>
              </div>
            </div>
          )}
          {screen === "problem" && (
            <div className="mx-auto max-w-xl px-5 pt-16">
              <div className="sheet p-7" role="alert">
                <h1 className="font-display text-3xl font-semibold">
                  {round.opening ? "Your answer was not scored" : "The debate did not start"}
                </h1>
                <p className="mt-2 text-lg">{error}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="btn btn-main"
                    onClick={() => (round.opening ? round.submit(round.rebuttal) : begin(config!))}
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => (round.opening ? setEditing(true) : round.reset())}
                  >
                    {round.opening ? "Change my answer" : "Back to the agenda"}
                  </button>
                </div>
              </div>
            </div>
          )}
          {screen === "results" && <Results round={round} vote={vote!} onStart={begin} onNew={leave} />}
        </motion.main>
      </AnimatePresence>
    </MotionConfig>
  );
}
