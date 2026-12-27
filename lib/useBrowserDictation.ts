"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { join } from "./listen";

// The Web Speech API is missing from TypeScript's DOM types.
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const getRecognition = () => {
  const w = window as unknown as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const PROBLEM: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings, or type instead.",
  "service-not-allowed": "This browser won't allow speech recognition here. Type your rebuttal instead.",
  "audio-capture": "No microphone was found. Type your rebuttal instead.",
  network: "Speech recognition lost its connection. Type the rest, or try the mic again.",
};

/**
 * The browser's own speech recognition. Only used when the server cannot run ours, because it needs
 * an outside service and does not work in every browser.
 */
export function useBrowserDictation(getText: () => string, setText: (text: string) => void) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => !!getRecognition(),
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const session = useRef<{ rec: Recognition; on: boolean } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const closeMic = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);

  /** `discard` drops words still being recognised, for when the user starts typing or submits. */
  const stop = useCallback(
    (discard = false) => {
      const s = session.current;
      if (s) {
        s.on = false;
        if (discard) {
          s.rec.onresult = null;
          s.rec.abort();
          session.current = null;
        } else s.rec.stop();
      }
      setListening(false);
      closeMic();
    },
    [closeMic],
  );

  const start = useCallback(() => {
    const Recognition = getRecognition();
    if (!Recognition || session.current?.on) return;
    stop(true);
    setProblem(null);

    const rec = new Recognition();
    const me = { rec, on: true };
    session.current = me;
    let base = getText();
    // Some browsers have the feature but never send a word, and never say so.
    const unheard = setTimeout(() => {
      if (session.current === me && me.on) setProblem("No words have come through yet. Keep talking, or type instead.");
    }, 9000);
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language.startsWith("en") ? navigator.language : "en-US";
    rec.onresult = (e) => {
      clearTimeout(unheard);
      setProblem(null);
      const heard = Array.from(e.results, (r) => r[0].transcript.trim())
        .filter(Boolean)
        .join(" ");
      setText(join(base, heard));
    };
    rec.onerror = (e) => {
      if (PROBLEM[e.error]) {
        setProblem(PROBLEM[e.error]);
        me.on = false;
      }
    };
    rec.onend = () => {
      if (session.current !== me) return;
      if (me.on) {
        // Browsers stop after a pause. Carry on from the text so far until the user stops.
        base = getText();
        try {
          return rec.start();
        } catch {
          setProblem(PROBLEM.network);
        }
      }
      session.current = null;
      setListening(false);
      closeMic();
    };
    try {
      rec.start();
    } catch {
      session.current = null;
      return setProblem(PROBLEM["service-not-allowed"]);
    }
    setListening(true);

    // The sound level and pitch are a bonus: dictation carries on without them.
    navigator.mediaDevices
      // Automatic gain would flatten the loudness that the pause measurement relies on.
      ?.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } })
      .then((mic) => {
        if (session.current !== me || !me.on) return mic.getTracks().forEach((t) => t.stop());
        streamRef.current = mic;
        setStream(mic);
      })
      .catch(() => {});
  }, [getText, setText, stop, closeMic]);

  useEffect(() => () => stop(true), [stop]);

  return { supported, listening, problem, stream, start, stop };
}
