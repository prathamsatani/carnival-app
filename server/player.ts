import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Player QR codes carry identity only, never a login: attendee id + issue time + HMAC.
 * The phone fetches a fresh one every 30 s; the server accepts one up to 60 s old,
 * so a screenshot can't charge someone's wallet later.
 */
export const REFRESH_MS = 30_000;
const MAX_AGE_S = 60, CLOCK_SKEW_S = 5;

const sign = (secret: string, id: number, ts: number) =>
  createHmac("sha256", secret).update(`player:${id}.${ts}`).digest("base64url").slice(0, 22);

export function playerToken(secret: string, attendeeId: number, now = Date.now()) {
  const ts = Math.floor(now / 1000);
  return `P.${attendeeId}.${ts}.${sign(secret, attendeeId, ts)}`;
}

/** The attendee id, or null when the code is forged, malformed or too old. */
export function verifyPlayerToken(secret: string, token: string, now = Date.now()): number | null {
  const m = /^P\.(\d{1,9})\.(\d{1,12})\.([\w-]{22})$/.exec(token);
  if (!m) return null;
  const id = Number(m[1]), ts = Number(m[2]), age = now / 1000 - ts;
  if (age > MAX_AGE_S || age < -CLOCK_SKEW_S) return null;
  const want = Buffer.from(sign(secret, id, ts)), got = Buffer.from(m[3]);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

// No 0/O, 1/I/L: the typed fallback is read off a phone at a noisy booth.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const newPlayerCode = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const normalisePlayerCode = (s: string) => s.trim().toUpperCase();
export const isPlayerCode = (s: string) => /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/.test(s);
