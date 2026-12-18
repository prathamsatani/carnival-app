// ponytail: in-memory per task, so 2 tasks double the real limit (spec section 11 accepts this).
export const MAX_KEYS = 50_000;
const KEEP = Math.floor(MAX_KEYS * 0.9); // evict down to this, so one full scan makes room for many new keys
const hits = new Map<string, { n: number; reset: number }>();

/** Counts a hit on key (unless count is false); true once the window holds more than max. */
export function overLimit(key: string, max: number, windowMs: number, count = true, now = Date.now()) {
  let h = hits.get(key);
  if (!h || h.reset < now) {
    if (!count) return false; // a peek never adds a key, so blocked callers can't grow the map
    if (h) hits.delete(key); // re-armed: move to the back, so Map order is window start and eviction takes the stalest
    else if (hits.size >= MAX_KEYS) evict(now);
    hits.set(key, (h = { n: 0, reset: now + windowMs }));
  }
  if (count) h.n++;
  return count ? h.n > max : h.n >= max; // peek: blocked once max failures are used up
}

/**
 * Makes room without ever wiping every counter, so a flood of new keys can't reset someone's login lockout:
 * drop expired windows first, then the oldest windows, down to KEEP.
 * ponytail: oldest-first can still drop a live lockout if MAX_KEYS live keys exist at once. Only failed logins
 * add keys for anonymous callers, capped per IP, so that takes thousands of IPs; move to Redis/WAF if it matters.
 */
function evict(now: number) {
  for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
  for (const k of hits.keys()) {
    if (hits.size <= KEEP) break;
    hits.delete(k);
  }
}

export const limitKeys = () => hits.size; // tests only
export const resetLimits = () => hits.clear(); // tests only
