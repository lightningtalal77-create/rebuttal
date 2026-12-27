import { reviewDelivery } from "@/lib/engine";
import { errorResponse, guard } from "@/lib/http";
import { LIMITS, ReviewRequestSchema } from "@/lib/types";

export const maxDuration = 60;

/** Turns the measurements into coaching. Stills are included only when the user has agreed to it. */
export async function POST(req: Request) {
  const checked = await guard(req, ReviewRequestSchema, LIMITS.stillsBody);
  if ("response" in checked) return checked.response;
  try {
    return Response.json(await reviewDelivery(checked.body, req.signal));
  } catch (error) {
    return errorResponse(error);
  }
}
