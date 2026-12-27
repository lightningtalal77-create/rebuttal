import { aiStatus } from "@/lib/anthropic";

export const dynamic = "force-dynamic";

/** Says which AI will argue and judge, so the app can be open about it. */
export async function GET() {
  return Response.json(await aiStatus());
}
