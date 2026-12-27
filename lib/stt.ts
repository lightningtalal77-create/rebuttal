import { model } from "./models";
import { loadParakeet } from "./parakeet";

/**
 * Turns speech into text with Parakeet, on this server's own processor. No audio is stored or sent on.
 * It replaced Moonshine, which made about twice as many mistakes on real people's voices, and three
 * times as many with background noise.
 */
const listener = () =>
  model("Speech recognition", process.env.VOICE === "off", async (progress) => {
    const { env } = await import("@huggingface/transformers");
    const transcribe = await loadParakeet(env.cacheDir!, progress);
    await transcribe(new Float32Array(16000)); // The first run is slow, so get it over with.
    return transcribe;
  });

export const RATE = 16000;
export const listenStatus = () => listener().status;

export async function transcribe(samples: Float32Array, signal?: AbortSignal): Promise<string | null> {
  return listener().run(async (recognise) => (signal?.aborted ? "" : recognise(samples)));
}
