"use client";

import { useEffect, useState } from "react";
import type { AiStatus } from "./anthropic";

/** Which AI argues and judges. `here` means it runs on the very computer this page is open on. */
export type Ai = AiStatus & { here: boolean };

let asked: Promise<Ai | null> | null = null;

export function useAi(): Ai | null {
  const [ai, setAi] = useState<Ai | null>(null);
  useEffect(() => {
    asked ??= fetch("/api/status")
      .then((r) => r.json())
      .then((s: AiStatus) => ({
        ...s,
        here: s.ai === "local" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname),
      }))
      .catch(() => ((asked = null), null));
    let gone = false;
    void asked.then((a) => {
      // Asked again on the next screen, in case the AI has been started since.
      if (a?.ai === "none") asked = null;
      if (!gone) setAi(a);
    });
    return () => void (gone = true);
  }, []);
  return ai;
}
