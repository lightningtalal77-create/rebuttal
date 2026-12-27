import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { InferenceSession, Tensor } from "onnxruntime-node";

/**
 * NVIDIA's Parakeet TDT 0.6B v2 (CC BY 4.0), an English speech recogniser, in the ONNX form made by
 * Ilya Stupakov. Pinned to one version, and each file is checked against its known size.
 */
const REPO = "istupakov/parakeet-tdt-0.6b-v2-onnx";
const VERSION = "109a6cdeeff6c99d6d0e487ae24cffdef58c3d84";
const FILES = {
  "nemo128.onnx": 139764,
  "encoder-model.int8.onnx": 652184014,
  "decoder_joint-model.int8.onnx": 8998286,
  "vocab.txt": 9384,
};
type Progress = (p: { status: string; file: string; loaded: number; total: number }) => void;

async function fetchFile(folder: string, file: keyof typeof FILES, progress: Progress) {
  const path = join(folder, file);
  const total = FILES[file];
  const have = await stat(path).catch(() => null);
  if (have?.size === total) return path;
  const res = await fetch(`https://huggingface.co/${REPO}/resolve/${VERSION}/${file}`);
  if (!res.ok || !res.body) throw new Error(`Could not download ${file} (${res.status})`);
  let loaded = 0;
  const count = new Transform({
    transform(chunk, _, next) {
      loaded += chunk.length;
      progress({ status: "progress", file, loaded, total });
      next(null, chunk);
    },
  });
  // Written under another name first, so a download that was cut off is never mistaken for the model.
  const part = `${path}.${process.pid}.part`;
  await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(part));
  if (loaded !== total) throw new Error(`${file} arrived incomplete`);
  await rename(part, path);
  return path;
}

export async function loadParakeet(cache: string, progress: Progress) {
  const ort = await import("onnxruntime-node");
  const folder = join(cache, REPO);
  await mkdir(folder, { recursive: true });
  const [front, encoder, joint, vocabulary] = await Promise.all(
    (Object.keys(FILES) as (keyof typeof FILES)[]).map((f) => fetchFile(folder, f, progress)),
  );
  const open = (path: string, options: InferenceSession.SessionOptions = {}) =>
    ort.InferenceSession.create(path, { graphOptimizationLevel: "all", logSeverityLevel: 3, ...options });
  const [features, encode, step] = await Promise.all([
    open(front),
    open(encoder),
    open(joint, { intraOpNumThreads: 1 }),
  ]);
  // Each line is "piece number", and "▁" marks the start of a word.
  const pieces = (await readFile(vocabulary, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((l) => l.slice(0, l.lastIndexOf(" ")).replace(/▁/g, " "));
  const BLANK = pieces.length - 1;
  const ints = (n: number) => new ort.Tensor("int64", BigInt64Array.from([BigInt(n)]), [1]);

  const best = (scores: Float32Array, from: number, to: number) => {
    let top = from;
    for (let i = from + 1; i < to; i++) if (scores[i] > scores[top]) top = i;
    return top - from;
  };

  return async function transcribe(samples: Float32Array): Promise<string> {
    const mel = await features.run({
      waveforms: new ort.Tensor("float32", samples, [1, samples.length]),
      waveforms_lens: ints(samples.length),
    });
    const out = await encode.run({ audio_signal: mel.features, length: mel.features_lens });
    const heard = out.outputs.data as Float32Array;
    const [, size, frames] = out.outputs.dims;
    const length = Math.min(frames, Number(out.encoded_lengths.data[0]));

    const blankState = () => new ort.Tensor("float32", new Float32Array(2 * 640), [2, 1, 640]) as Tensor;
    let [memory, carry] = [blankState(), blankState()];
    let last = BLANK;
    let text = "";
    let stuck = 0;
    const frame = new Float32Array(size);
    for (let t = 0; t < length;) {
      for (let d = 0; d < size; d++) frame[d] = heard[d * frames + t];
      const r = await step.run({
        encoder_outputs: new ort.Tensor("float32", frame, [1, size, 1]),
        targets: new ort.Tensor("int32", Int32Array.from([last]), [1, 1]),
        target_length: new ort.Tensor("int32", Int32Array.from([1]), [1]),
        input_states_1: memory,
        input_states_2: carry,
      });
      const scores = r.outputs.data as Float32Array;
      const token = best(scores, 0, pieces.length);
      // This kind of model also says how many frames the sound lasted, so it can jump ahead.
      const skip = best(scores, pieces.length, scores.length);
      if (token !== BLANK) {
        text += pieces[token];
        last = token;
        [memory, carry] = [r.output_states_1 as Tensor, r.output_states_2 as Tensor];
      }
      stuck = skip ? 0 : stuck + 1;
      if (skip) t += skip;
      else if (token === BLANK || stuck >= 10) {
        t++;
        stuck = 0;
      }
    }
    return text.trim();
  };
}
