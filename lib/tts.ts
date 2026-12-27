import type { KokoroTTS } from "kokoro-js";
import { model } from "./models";

/**
 * The opponent's voice: Kokoro-82M (Apache-2.0), run on this server's own processor.
 * It costs nothing per use and no text leaves the machine. The first start downloads about 325 MB.
 */
const speaker = () =>
  model<KokoroTTS>("Voice", process.env.VOICE === "off", async (progress_callback) => {
    const { KokoroTTS } = await import("kokoro-js");
    return KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      // The half-size version turned about one line in eight into silence, and the 8-bit one is four times slower.
      dtype: "fp32",
      device: "cpu",
      progress_callback: progress_callback as never,
    });
  });

/** Starts loading the first time it is called. */
export const voiceStatus = () => speaker().status;

const cache = ((globalThis as unknown as { __spoken?: Map<string, Buffer> }).__spoken ??= new Map<string, Buffer>());

function toWav(samples: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return b;
}

/** Null when there is no voice to use, so that the browser can fall back to its own. */
export async function speak(text: string, signal?: AbortSignal): Promise<Buffer | null> {
  if (voiceStatus().state !== "ready") return null;
  const hit = cache.get(text);
  if (hit) return hit;
  return speaker().run(async (tts) => {
    const again = cache.get(text);
    if (again || signal?.aborted) return again ?? null;
    const { audio, sampling_rate } = await tts.generate(text, { voice: "bm_george", speed: 1 });
    if (!audio.length || audio.some(Number.isNaN)) throw new Error("The voice returned broken audio.");
    const wav = toWav(audio, sampling_rate);
    cache.set(text, wav);
    if (cache.size > 120) cache.delete(cache.keys().next().value!);
    return wav;
  });
}
