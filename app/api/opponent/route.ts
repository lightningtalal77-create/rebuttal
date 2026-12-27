import { toFriendly } from "@/lib/anthropic";
import { generateOpening } from "@/lib/engine";
import { guard } from "@/lib/http";
import { OpponentRequestSchema, type OpponentFrame } from "@/lib/types";

export const maxDuration = 60;

/** Streams newline-delimited JSON: growing drafts, then one final "done" or "error" frame. */
export async function POST(req: Request) {
  const checked = await guard(req, OpponentRequestSchema);
  if ("response" in checked) return checked.response;

  const abort = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (frame: OpponentFrame) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
      };
      try {
        const opening = await generateOpening(checked.body, (draft) => send({ type: "draft", draft }), abort.signal);
        send({ type: "done", opening });
      } catch (error) {
        if (!abort.signal.aborted) send({ type: "error", message: toFriendly(error).message });
      }
      if (!abort.signal.aborted) controller.close();
    },
    // The visitor left: stop paying for tokens nobody will read.
    cancel: () => abort.abort(),
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}
