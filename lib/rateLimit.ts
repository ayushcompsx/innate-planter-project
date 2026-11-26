const WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

/**
 * Best-effort sliding-window limiter. In-memory, so on serverless it is per warm instance: it blunts casual abuse of
 * the paid upstream APIs but is NOT a security boundary. Production needs a shared store (Upstash/Redis) + auth.
 */
export function allow(key: string, now = Date.now(), limit = Number(process.env.RATE_LIMIT_PER_10MIN) || 40): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  return true;
}
