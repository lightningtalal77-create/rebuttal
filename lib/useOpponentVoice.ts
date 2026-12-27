"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Speaker, type Spoken } from "./speaker";
import type { Line } from "./speech";

/** Reads the lines aloud as they are written and reports the word being spoken. */
export function useOpponentVoice(
  active: boolean,
  natural: boolean,
  lines: Line[],
  finished: boolean,
  level: RefObject<(() => number) | null>,
  onEnd: () => void,
) {
  const speaker = useRef<Speaker | null>(null);
  const end = useRef(onEnd);
  const [at, setAt] = useState<Spoken | null>(null);
  const [paused, setPaused] = useState(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => void (end.current = onEnd), [onEnd]);

  useEffect(() => {
    if (!active) return;
    const s = new Speaker(natural, {
      onWord: (next) => setAt((a) => (a?.line === next.line && a.word === next.word ? a : next)),
      onEnd: () => end.current(),
      onBlocked: setBlocked,
    });
    speaker.current = s;
    level.current = () => s.level();
    return () => {
      s.stop();
      speaker.current = null;
      level.current = null;
      setAt(null);
      setPaused(false);
      setBlocked(false);
    };
    // The voice is picked once per speech. Switching halfway through would be jarring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, level]);

  useEffect(() => {
    if (active) speaker.current?.feed(lines, finished);
  }, [active, lines, finished]);

  const toggle = useCallback(() => {
    setPaused((p) => {
      if (p) speaker.current?.resume();
      else speaker.current?.pause();
      return !p;
    });
  }, []);
  const unblock = useCallback(() => speaker.current?.resume(), []);
  return { at, paused, toggle, blocked, unblock };
}
