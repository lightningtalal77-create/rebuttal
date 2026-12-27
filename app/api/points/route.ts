import { writePoints } from "@/lib/engine";
import { errorResponse, guard } from "@/lib/http";
import { PointsRequestSchema } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const checked = await guard(req, PointsRequestSchema);
  if ("response" in checked) return checked.response;
  try {
    return Response.json({ points: await writePoints(checked.body, req.signal) });
  } catch (error) {
    return errorResponse(error);
  }
}
