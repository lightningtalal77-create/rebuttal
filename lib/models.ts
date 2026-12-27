import { homedir } from "node:os";
import { join } from "node:path";

/** `loading` includes the first download. `off` means this server cannot or should not run the model. */
export type ModelState = { state: "loading" | "ready" | "off"; progress: number };

/** One model, loaded once per server and kept across hot reloads, with its jobs run one at a time. */
type Slot = { status: ModelState; model: Promise<unknown>; queue: Promise<unknown> };
const slots = ((globalThis as unknown as { __models?: Map<string, Slot> }).__models ??= new Map<string, Slot>());

type Progress = (p: { status: string; file?: string; loaded?: number; total?: number }) => void;

async function load<T>(name: string, status: ModelState, make: (progress: Progress) => Promise<T>): Promise<T | null> {
  const events = ["uncaughtException", "unhandledRejection"] as const;
  const before = events.map((e) => process.listeners(e as "uncaughtException"));
  const files = new Map<string, [number, number]>();
  for (let attempt = 1; ; attempt++) {
    try {
      const { env } = await import("@huggingface/transformers");
      // Kept out of node_modules: it survives a reinstall, and the path stays under the Windows length limit.
      env.cacheDir = process.env.MODEL_CACHE || process.env.VOICE_CACHE || join(homedir(), ".cache", "rebuttal");
      const model = await make((p) => {
        if (p.status !== "progress" || !p.file?.endsWith(".onnx") || !p.total) return;
        files.set(p.file, [p.loaded ?? 0, p.total]);
        const [done, all] = [...files.values()].reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
        status.progress = Math.min(99, Math.round((100 * done) / all));
      });
      // A library inside Kokoro installs handlers that crash the whole server on any stray rejection.
      events.forEach((e, i) =>
        process.listeners(e as "uncaughtException").forEach((l) => before[i].includes(l) || process.off(e, l)),
      );
      Object.assign(status, { state: "ready", progress: 100 });
      return model;
    } catch (e) {
      console.error(`${name} did not load (try ${attempt}):`, (e as Error).message);
      if (attempt === 3) {
        status.state = "off";
        return null;
      }
    }
  }
}

export function model<T>(name: string, off: boolean, make: (progress: Progress) => Promise<T>) {
  let slot = slots.get(name);
  if (!slot) {
    const status: ModelState = { state: off ? "off" : "loading", progress: 0 };
    slot = { status, model: off ? Promise.resolve(null) : load(name, status, make), queue: Promise.resolve() };
    slots.set(name, slot);
  }
  const mine = slot;
  return {
    status: mine.status,
    /** Waits for the model and for earlier jobs, so that a busy server slows down instead of falling over. */
    run<R>(job: (model: T) => Promise<R>): Promise<R | null> {
      const result = mine.queue.then(async () => {
        const ready = (await mine.model) as T | null;
        return ready ? job(ready) : null;
      });
      mine.queue = result.catch(() => {});
      return result;
    },
  };
}
