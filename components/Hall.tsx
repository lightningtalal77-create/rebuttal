"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { HallScene, Scene } from "./hall3d";

export type { Scene } from "./hall3d";

/** The assembly hall behind everything. Without 3D graphics, a plain blue room stays in its place. */
export function Hall({ scene, level }: { scene: Scene; level: RefObject<(() => number) | null> }) {
  const host = useRef<HTMLDivElement>(null);
  const hall = useRef<HallScene | null>(null);
  const latest = useRef(scene);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    latest.current = scene;
    hall.current?.set(scene);
  }, [scene]);

  useEffect(() => {
    let gone = false;
    // Loaded after the page itself, so the first screen can be used at once.
    void import("./hall3d").then(({ HallScene }) => {
      if (gone) return;
      try {
        hall.current = new HallScene(
          host.current!,
          () => level.current?.() ?? 0,
          () => setReady(true),
        );
        hall.current.set(latest.current);
      } catch (e) {
        console.warn("3D graphics are not available:", (e as Error).message);
      }
    });
    return () => {
      gone = true;
      hall.current?.dispose();
      hall.current = null;
    };
  }, [level]);

  return (
    <div className="hall" aria-hidden>
      <div ref={host} className={`size-full transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}
