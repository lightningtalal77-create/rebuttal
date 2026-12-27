import { scoreRebuttal } from "@/lib/engine";
import { errorResponse, guard } from "@/lib/http";
import { ScoreRequestSchema } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const checked = await guard(req, ScoreRequestSchema);
  if ("response" in checked) return checked.response;
  try {
    return Response.json(await scoreRebuttal(checked.body, req.signal));
  } catch (error) {
    return errorResponse(error);
  }
}
