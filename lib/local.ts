import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

/**
 * Lets the app debate without a Claude key, using a model that Ollama already runs on this computer.
 * Nothing leaves the machine. Set LOCAL_AI=off to switch it off.
 */
const URL = process.env.LOCAL_AI_URL || "http://127.0.0.1:11434";
type Installed = { name: string; size: number; capabilities?: string[]; remote_host?: string };
export type LocalModel = { name: string; vision: boolean; thinking: boolean };

let found: { at: number; model: LocalModel } | null = null;

export async function localModel(): Promise<LocalModel | null> {
  if (process.env.LOCAL_AI === "off") return null;
  if (found && Date.now() - found.at < 10_000) return found.model;
  const installed: Installed[] = await fetch(`${URL}/api/tags`, { signal: AbortSignal.timeout(6000) })
    .then((r) => r.json())
    .then((d) => d.models ?? [])
    .catch(() => []);
  const can = (m: Installed, what: string) => !!m.capabilities?.includes(what);
  // Ollama also lists models that run on other people's servers. Those are not local.
  const usable = installed.filter((m) => can(m, "completion") && !m.remote_host);
  const wanted = process.env.LOCAL_MODEL;
  const pick = wanted
    ? usable.find((m) => m.name === wanted || m.name === `${wanted}:latest`)
    : usable.sort((a, b) => Number(can(b, "vision")) - Number(can(a, "vision")) || b.size - a.size)[0];
  const model = pick ? { name: pick.name, vision: can(pick, "vision"), thinking: can(pick, "thinking") } : null;
  // A miss is not remembered: the server may just have been busy loading the voice.
  found = model && { at: Date.now(), model };
  return model;
}

/** Loads the model into memory ahead of time, so that the first answer does not wait for it. */
export const warmUp = (model: LocalModel) =>
  void fetch(`${URL}/api/generate`, {
    method: "POST",
    body: JSON.stringify({ model: model.name, keep_alive: "20m", options: { num_ctx: CONTEXT } }),
  }).catch(() => {});

// Small enough to leave most of the model on an 8 GB graphics card.
const CONTEXT = 6144;

type Json = {
  type?: string;
  description?: string;
  enum?: string[];
  maxLength?: number;
  properties?: Record<string, Json>;
  items?: Json;
  anyOf?: Json[];
};

/** Puts a hard limit on every text, because small models can repeat themselves without end. */
function bound(s: Json): Json {
  if (s.type === "string" && !s.enum) {
    const words = Math.max(0, ...[...(s.description ?? "").matchAll(/\d+(?= words)/g)].map((m) => Number(m[0])));
    return { ...s, maxLength: words ? words * 8 : 500 };
  }
  return {
    ...s,
    ...(s.properties && {
      properties: Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, bound(v)])),
    }),
    ...(s.items && { items: bound(s.items), maxItems: 8 }),
    ...(s.anyOf && { anyOf: s.anyOf.map(bound) }),
  };
}

/** Ollama holds the model to the shape of the answer but never shows it what each field is for. */
function guide(s: Json): unknown {
  if (s.properties) return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, guide(v)]));
  if (s.items) return [guide(s.items)];
  const choices = s.enum?.map((e) => `"${e}"`).join(" or ");
  return [s.description, choices && `(${choices})`, s.anyOf && "or null"].filter(Boolean).join(" ") || s.type;
}

type Ask = {
  system: string;
  prompt: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: z.ZodType;
  signal?: AbortSignal;
  /** Higher is more varied. The judge needs to be steady and the opponent does not. */
  temperature?: number;
};

export async function askLocal(
  model: LocalModel,
  { system, prompt, schema, signal, temperature = 0.2 }: Ask,
  onText: (soFar: string) => void = () => {},
): Promise<string> {
  const parts = typeof prompt === "string" ? [{ type: "text" as const, text: prompt }] : prompt;
  const images = parts.flatMap((p) => (p.type === "image" && p.source.type === "base64" ? [p.source.data] : []));
  const content = parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
  const shape = z.toJSONSchema(schema) as Json;
  const form = `Reply with JSON in this form. Each value below says what to write there.\n${JSON.stringify(guide(shape), null, 1)}`;
  const limit = AbortSignal.timeout(150_000);
  const res = await fetch(`${URL}/api/chat`, {
    method: "POST",
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
    body: JSON.stringify({
      model: model.name,
      messages: [
        { role: "system", content: `${system}\n\n${form}` },
        { role: "user", content, ...(images.length && model.vision && { images }) },
      ],
      format: bound(shape),
      stream: true,
      keep_alive: "20m",
      ...(model.thinking && { think: false }),
      options: { num_ctx: CONTEXT, num_predict: 2500, temperature, repeat_penalty: 1.08 },
    }),
  });
  if (!res.ok || !res.body) throw new Error(`Local model: ${res.status} ${await res.text().catch(() => "")}`);

  let text = "";
  let buffer = "";
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      const data = JSON.parse(line);
      if (data.error) throw new Error(`Local model: ${data.error}`);
      if (!data.message?.content) continue;
      text += data.message.content;
      onText(text);
    }
  }
  return text;
}
