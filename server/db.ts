import pg from "pg";
import { readFileSync } from "node:fs";

// Locally DATABASE_URL (see .env.example). On AWS it is unset and pg reads PGHOST, PGUSER, PGPASSWORD, PGDATABASE
// from the RDS secret; DB_CA_FILE turns on TLS verified against the RDS certificate bundle.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_CA_FILE ? { ca: readFileSync(process.env.DB_CA_FILE, "utf8") } : undefined,
  max: 20,
});

export type Db = pg.PoolClient | pg.Pool;

export async function migrate() {
  await pool.query(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
}

/** Runs fn in one transaction. pg_notify calls inside it are delivered only on commit. */
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

/**
 * Tells every app task (LISTEN/NOTIFY) to push a refresh. `to` is "all", "staff", a role
 * ("kitchen", "desk", "admin") or "attendee:<id>". `keys` are TanStack query keys to refetch.
 */
export function notify(db: Db, to: string, keys: string[]) {
  return db.query("SELECT pg_notify('party', $1)", [JSON.stringify({ to, keys })]);
}

export class Fault extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * The one way tokens move: balance and ledger entry in the same transaction.
 * The CHECK (balance >= 0) refuses an overspend.
 */
export async function moveTokens(c: pg.PoolClient, e: {
  attendeeId: number; amount: number; type: string; reason?: string | null;
  orderId?: number | null; playId?: number | null; by?: number | null; key?: string | null;
}) {
  let rows;
  try {
    ({ rows } = await c.query(
      "UPDATE attendees SET balance = balance + $2 WHERE id = $1 RETURNING balance", [e.attendeeId, e.amount]));
  } catch (err: any) {
    if (err.code === "23514") throw new Fault(409, "Not enough tokens");
    throw err;
  }
  if (!rows[0]) throw new Fault(404, "Attendee not found");
  await c.query(
    `INSERT INTO ledger (attendee_id, type, amount, reason, order_id, play_id, created_by, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [e.attendeeId, e.type, e.amount, e.reason ?? null, e.orderId ?? null, e.playId ?? null, e.by ?? null, e.key ?? null]);
  await notify(c, `attendee:${e.attendeeId}`, ["/api/me", "/api/me/history"]);
  return rows[0].balance as number;
}
