import { parseRebuttal } from "@/lib/engine";
import { errorResponse, guard } from "@/lib/http";
import { ParseRequestSchema } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const checked = await guard(req, ParseRequestSchema);
  if ("response" in checked) return checked.response;
  try {
    return Response.json(await parseRebuttal(checked.body, req.signal));
  } catch (error) {
    return errorResponse(error);
  }
}
