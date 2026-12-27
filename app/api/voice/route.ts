import { errorResponse, guard } from "@/lib/http";
import { speak, voiceStatus } from "@/lib/tts";
import { VoiceRequestSchema } from "@/lib/types";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Says whether the natural voice is ready, and starts loading it if it is not. */
export function GET() {
  return Response.json(voiceStatus());
}

export async function POST(req: Request) {
  const checked = await guard(req, VoiceRequestSchema, undefined, { name: "voice", max: 400 });
  if ("response" in checked) return checked.response;
  try {
    const wav = await speak(checked.body.text, req.signal);
    if (!wav) return Response.json({ error: "The natural voice is not ready." }, { status: 503 });
    return new Response(new Uint8Array(wav), { headers: { "Content-Type": "audio/wav" } });
  } catch (error) {
    return errorResponse(error);
  }
}
