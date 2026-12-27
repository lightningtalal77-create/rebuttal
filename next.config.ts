import type { NextConfig } from "next";

const config: NextConfig = {
  // The voice runs on a native library, so it has to be loaded by Node and not bundled.
  serverExternalPackages: ["kokoro-js", "@huggingface/transformers", "onnxruntime-node", "phonemizer"],
};

export default config;
