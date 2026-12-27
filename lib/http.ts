import { z } from "zod";
import { FriendlyError, toFriendly } from "./anthropic";
import { clientIp, rateLimit } from "./rateLimit";
import { LIMITS } from "./types";

export function errorResponse(error: unknown, headers?: HeadersInit) {
  const { message, status } = toFriendly(error);
  return Response.json({ error: message }, { status, headers });
}

type Bucket = { name: string; max: number };

/** Null if this visitor may go on, or the response that tells them to wait. */
export function limited(req: Request, bucket?: Bucket): Response | null {
  const { ok, retryAfter } = bucket
    ? rateLimit(`${bucket.name}:${clientIp(req.headers)}`, bucket.max)
    : rateLimit(clientIp(req.headers));
  if (ok) return null;
  const minutes = Math.ceil(retryAfter / 60);
  return errorResponse(
    new FriendlyError(`That's a lot of rounds. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, 429),
    { "Retry-After": String(retryAfter) },
  );
}

/** Rate limit, size limit and schema check shared by every API route. */
export async function guard<S extends z.ZodType>(
  req: Request,
  schema: S,
  maxBody: number = LIMITS.body,
  /** Cheap routes that are called often get an allowance of their own. */
  bucket?: Bucket,
): Promise<{ body: z.infer<S> } | { response: Response }> {
  const stop = limited(req, bucket);
  if (stop) return { response: stop };
  const tooBig = () => ({ response: errorResponse(new FriendlyError("That request is too large.", 413)) });
  if (Number(req.headers.get("content-length")) > maxBody) return tooBig();
  const raw = await req.text();
  if (raw.length > maxBody) return tooBig();

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { response: errorResponse(new FriendlyError("The request was not valid JSON.", 400)) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return { response: errorResponse(new FriendlyError(parsed.error.issues[0].message, 400)) };
  }
  return { body: parsed.data };
}
