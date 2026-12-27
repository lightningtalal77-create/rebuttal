/**
 * Sliding-window limiter held in memory. Each serverless instance has its own copy, so this
 * slows abuse down but is not a hard cap: also set a spend limit in the Claude Console.
 */
const WINDOW_MS = 10 * 60_000;
const MAX_TRACKED = 5_000;
const hits = new Map<string, number[]>();

export function rateLimit(key: string, max = Number(process.env.RATE_LIMIT_MAX) || 45, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  const ok = recent.length < max;
  if (ok) recent.push(now);

  // Re-insert so the map stays ordered by last use, then drop the stalest entry if full.
  hits.delete(key);
  hits.set(key, recent);
  if (hits.size > MAX_TRACKED) hits.delete(hits.keys().next().value!);

  return { ok, retryAfter: ok ? 0 : Math.ceil((recent[0] + WINDOW_MS - now) / 1000) };
}

export function clientIp(headers: Headers) {
  // Vercel sets both of these itself, so a visitor cannot spoof them there.
  return headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
}
