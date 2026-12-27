"use client";

import { useEffect, useState } from "react";
import type { ModelState } from "./models";

/** Wakes one of the server's models as soon as the app opens, and follows it until it is ready. */
export function useModelStatus(path: "/api/voice" | "/api/listen"): ModelState {
  const [status, setStatus] = useState<ModelState>({ state: "loading", progress: 0 });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const ask = async () => {
      const next: ModelState = await fetch(path)
        .then((r) => r.json())
        .catch(() => ({ state: "off", progress: 0 }));
      if (over) return;
      setStatus((s) => (s.state === next.state && s.progress === next.progress ? s : next));
      if (next.state === "loading") timer = setTimeout(ask, 1500);
    };
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [path]);
  return status;
}
