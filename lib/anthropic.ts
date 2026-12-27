import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { askLocal, localModel, warmUp } from "./local";

export const MODEL_FAST = process.env.MODEL_FAST || "claude-sonnet-5-5";
export const MODEL_JUDGE = process.env.MODEL_JUDGE || "claude-sonnet-5-5";

/** An error whose message is safe and useful to show to the person using the app. */
export class FriendlyError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

let client: Anthropic | undefined;
function getClient() {
  return (client ??= new Anthropic({ timeout: 40_000, maxRetries: 1 }));
}

/** Claude whenever there is a key. Without one, a model on this computer if there is one. */
async function backend() {
  if (process.env.ANTHROPIC_API_KEY) return null;
  const model = await localModel();
  if (model) return model;
  throw new FriendlyError(
    "No AI is connected. Add ANTHROPIC_API_KEY to .env.local and restart the server, or start Ollama on this computer.",
    503,
  );
}

/** Small local models make up examples, so their evidence is not relied on. */
export const usesLocalAi = () => !process.env.ANTHROPIC_API_KEY;

export type AiStatus = { ai: "claude" | "local" | "none"; model: string };
export async function aiStatus(): Promise<AiStatus> {
  if (process.env.ANTHROPIC_API_KEY) return { ai: "claude", model: MODEL_JUDGE };
  const model = await localModel();
  if (model) warmUp(model);
  return model ? { ai: "local", model: model.name } : { ai: "none", model: "" };
}

type Call<S extends z.ZodType> = {
  model: string;
  system: string;
  prompt: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  signal?: AbortSignal;
  /** Only used by local models. Current Claude models reject it. */
  temperature?: number;
};

/**
 * Current Claude models reject `temperature`, so repeatability comes from low effort, a fixed
 * JSON schema, written anchors and the checks in lib/checks.ts.
 */
function params({ model, system, prompt, schema }: Call<z.ZodType>) {
  const { type, schema: jsonSchema } = betaZodOutputFormat(schema);
  // If a safety classifier declines, the API re-runs the request on a fallback model by itself.
  const hasFallback = /^claude-(sonnet-5-5|opus-5|fable-5-[12])/.test(model);
  return {
    model,
    max_tokens: 8000,
    system,
    messages: [{ role: "user" as const, content: prompt }],
    output_config: { effort: "low" as const, format: { type, schema: jsonSchema } },
    ...(hasFallback && { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }),
  };
}

function validate<S extends z.ZodType>(
  schema: S,
  message: { stop_reason: string | null },
  text: string,
): z.infer<S> | null {
  if (message.stop_reason === "refusal") {
    throw new FriendlyError("The AI declined to argue this one. Try a different motion or wording.", 422);
  }
  try {
    const result = schema.safeParse(JSON.parse(text));
    if (result.success) return result.data;
    console.warn("Model output failed validation:", z.prettifyError(result.error));
  } catch {
    console.warn("Model output was not complete JSON. stop_reason:", message.stop_reason);
  }
  return null;
}

const INVALID = "The AI's answer came back garbled twice. Try again.";

/** Structured call with one retry if the output does not validate. */
export async function callJson<S extends z.ZodType>(call: Call<S>): Promise<z.infer<S>> {
  const local = await backend();
  for (let attempt = 0; attempt < 2; attempt++) {
    if (local) {
      const data = validate(call.schema, { stop_reason: null }, await askLocal(local, call));
      if (data !== null) return data;
      continue;
    }
    const message = await getClient().beta.messages.create(params(call), { signal: call.signal });
    const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const data = validate(call.schema, message, text);
    if (data !== null) return data;
  }
  throw new FriendlyError(INVALID);
}

/** Same as callJson, but reports the raw JSON text as it grows. */
export async function streamJson<S extends z.ZodType>(
  call: Call<S> & { onText: (soFar: string) => void },
): Promise<z.infer<S>> {
  const local = await backend();
  for (let attempt = 0; attempt < 2; attempt++) {
    if (local) {
      const data = validate(call.schema, { stop_reason: null }, await askLocal(local, call, call.onText));
      if (data !== null) return data;
      continue;
    }
    const stream = getClient().beta.messages.stream(params(call), { signal: call.signal });
    let text = "";
    stream.on("text", (delta) => {
      text += delta;
      call.onText(text);
    });
    const data = validate(call.schema, await stream.finalMessage(), text);
    if (data !== null) return data;
  }
  throw new FriendlyError(INVALID);
}

export function toFriendly(error: unknown): FriendlyError {
  if (error instanceof FriendlyError) return error;
  // Full detail goes to the server log only.
  console.error(error);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError)
    return new FriendlyError("The Claude API key was rejected. Check ANTHROPIC_API_KEY on the server.", 503);
  if (error instanceof Anthropic.NotFoundError)
    return new FriendlyError("That Claude model was not found. Check MODEL_FAST and MODEL_JUDGE.", 503);
  if (error instanceof Anthropic.RateLimitError)
    return new FriendlyError("Claude is at its rate limit. Wait a few seconds, then try again.", 503);
  if (error instanceof Anthropic.APIConnectionError)
    return new FriendlyError("Could not reach Claude in time. Check the connection, then try again.", 504);
  if (!process.env.ANTHROPIC_API_KEY)
    return new FriendlyError(
      "The AI on this computer could not finish. Check that Ollama is running, then try again.",
      502,
    );
  return new FriendlyError("Claude could not finish this request. Try again in a moment.", 502);
}
