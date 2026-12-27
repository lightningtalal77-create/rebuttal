import { FriendlyError } from "@/lib/anthropic";
import { errorResponse, limited } from "@/lib/http";
import { listenStatus, RATE, transcribe } from "@/lib/stt";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MAX_SECONDS = 60;

/** Says whether speech recognition is ready, and starts loading it if it is not. */
export function GET() {
  return Response.json(listenStatus());
}

/** Takes up to a minute of 16-bit mono sound at 16 kHz and returns the words in it. */
export async function POST(req: Request) {
  const stop = limited(req, { name: "listen", max: 1500 });
  if (stop) return stop;
  try {
    const max = MAX_SECONDS * RATE * 2;
    if (Number(req.headers.get("content-length")) > max) throw new FriendlyError("That recording is too long.", 413);
    const raw = await req.arrayBuffer();
    if (raw.byteLength > max) throw new FriendlyError("That recording is too long.", 413);
    if (raw.byteLength < 2 || raw.byteLength % 2) throw new FriendlyError("That is not a recording.", 400);
    const text = await transcribe(
      Float32Array.from(new Int16Array(raw), (s) => s / 32768),
      req.signal,
    );
    if (text === null) throw new FriendlyError("Speech recognition is not available on this server.", 503);
    return Response.json({ text });
  } catch (error) {
    return errorResponse(error);
  }
}
