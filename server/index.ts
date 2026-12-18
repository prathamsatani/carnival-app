import express, { type Request, type Response, type NextFunction } from "express";
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import path from "node:path";
import type { PoolClient } from "pg";
import { pool, migrate, tx, notify, moveTokens, Fault, type Db } from "./db";
import { classify, readSheet, MAX_BYTES } from "./import";
import { playerToken, verifyPlayerToken, newPlayerCode, normalisePlayerCode, isPlayerCode, REFRESH_MS } from "./player";
import { mobileKey } from "../shared/phone";
import { overLimit } from "./limit";

const PROD = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT ?? 5000);
const COOKIE = "party.sid";
const SESSION_DAYS = 7; // the cookie's Max-Age, and enforced on the server too, so a copied token stops working

// ---------- small helpers ----------

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const token = (bytes: number) => randomBytes(bytes).toString("base64url");

function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
}
function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  const got = scryptSync(pw, salt, 32);
  return got.length === Buffer.from(hash, "hex").length && timingSafeEqual(got, Buffer.from(hash, "hex"));
}

const DUMMY_HASH = hashPassword(token(16));

function need(ok: unknown, msg: string, status = 400): asserts ok {
  if (!ok) throw new Fault(status, msg);
}
const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;

function readCookie(req: { headers: { cookie?: string } }) {
  const m = (req.headers.cookie ?? "").split(";").map((s) => s.trim()).find((s) => s.startsWith(COOKIE + "="));
  return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : null;
}

async function startSession(res: Response, who: { attendeeId?: number; staffId?: number }) {
  const t = token(32);
  await pool.query("INSERT INTO sessions (token_hash, attendee_id, staff_id) VALUES ($1,$2,$3)",
    [sha256(t), who.attendeeId ?? null, who.staffId ?? null]);
  res.setHeader("Set-Cookie",
    `${COOKIE}=${t}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${PROD ? "; Secure" : ""}`);
}

type Who = { attendee?: { id: number; name: string }; staff?: { id: number; name: string; roles: string[] } };

async function loadWho(cookieToken: string | null): Promise<Who> {
  if (!cookieToken) return {};
  const { rows } = await pool.query(
    `SELECT a.id AS a_id, a.full_name AS a_name, st.id AS s_id, st.name AS s_name, st.roles
       FROM sessions s
       LEFT JOIN attendees a ON a.id = s.attendee_id AND a.active
       LEFT JOIN staff st ON st.id = s.staff_id AND st.active
      WHERE s.token_hash = $1 AND s.created_at > now() - make_interval(days => $2)`, [sha256(cookieToken), SESSION_DAYS]);
  const r = rows[0];
  if (!r) return {};
  if (r.a_id) return { attendee: { id: r.a_id, name: r.a_name } };
  if (r.s_id) return { staff: { id: r.s_id, name: r.s_name, roles: r.roles } };
  return {};
}

declare global { namespace Express { interface Request { who: Who } } }

const attendee = (req: Request) => { need(req.who.attendee, "Please scan your login QR code at the desk", 401); return req.who.attendee; };
function staff(req: Request, ...roles: string[]) {
  const s = req.who.staff;
  need(s, "Please log in", 401);
  need(!roles.length || s.roles.includes("admin") || roles.some((r) => s.roles.includes(r)), "Not allowed", 403); // no roles = any staff
  return s;
}

const TOO_MANY = "Too many tries. Please wait a minute.";
/**
 * Per person, not per IP: every phone on the venue Wi-Fi shares one address. Keyed by the route pattern, not the
 * URL, so /games/1/scan and /games/2/scan share a counter. Anonymous callers aren't counted: the handler refuses them.
 */
function rateLimit(max: number, windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const who = req.who.attendee ? `a${req.who.attendee.id}` : req.who.staff ? `s${req.who.staff.id}` : null;
    next(who && overLimit(`${req.route.path}|${who}`, max, windowMs) ? new Fault(429, TOO_MANY) : undefined);
  };
}

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => fn(req, res).then((out) => {
    if (!res.headersSent) res.json(out ?? { ok: true });
  }, next);

/** Never the map image (up to 5 MB) or the player-code secret, which must not reach a browser. */
async function getSettings(db: Db = pool) {
  return (await db.query(
    `SELECT require_approval, base_amount, early_bird_bonus, early_bird_cutoff, ordering_paused, open_order_limit,
            last_sync_at, last_sync_error, map_version FROM settings WHERE id = 1`)).rows[0];
}

function startingTokens(s: any, a: { source: string; registered_at: Date | null }) {
  const early = a.source === "sparsh" && a.registered_at && s.early_bird_cutoff && a.registered_at < s.early_bird_cutoff;
  return { base: s.base_amount as number, bonus: early ? (s.early_bird_bonus as number) : 0 };
}

const loginUrl = (req: Request, secret: string) =>
  `${process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`}/l/${secret}`; // `||`: .env.example leaves it empty

/** ws(s)://host of this app, for the CSP. The same origin the browser opens the socket on (see useLive). */
function socketOrigin(req: Request) {
  try { return new URL(process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).origin.replace(/^http/, "ws"); }
  catch { return ""; } // a malformed Host header: 'self' alone still covers every modern browser
}

/** New login secret: the old link and every session it opened stop working. */
async function issueLogin(c: Db, attendeeId: number) {
  const secret = token(16); // 128 bits
  await c.query("UPDATE attendees SET login_hash = $2 WHERE id = $1", [attendeeId, sha256(secret)]);
  await c.query("DELETE FROM sessions WHERE attendee_id = $1", [attendeeId]);
  return secret;
}

// ---------- app ----------

const app = express();
app.set("trust proxy", 1);
// Only the two uploads take big bodies (the map is up to 5 MB, the import 2 MB, both sent as base64);
// everything else, logins included, keeps the 100 KB default. A body parsed here is skipped by the next one.
app.use(["/api/admin/map", "/api/admin/import/preview"], express.json({ limit: "8mb" }));
app.use(express.json());
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    // Production only: Vite's dev server injects inline scripts. Styles allow inline for Radix's style attributes;
    // blob: is the QR scanner's worker, data: the QR images. The live-update socket is named outright in
    // connect-src: older Safari doesn't count wss: as 'self'.
    ...(PROD && {
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
        `connect-src 'self' ${socketOrigin(req)}; ` +
        "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      "Strict-Transport-Security": "max-age=31536000",
    }),
  });
  next();
});
app.use("/api", async (req, _res, next) => {
  // CSRF: the cookie is SameSite=Lax, and a cross-site form can't send application/json without a preflight.
  if (req.method !== "GET" && !req.is("application/json")) return next(new Fault(415, "JSON only"));
  try { req.who = await loadWho(readCookie(req)); next(); } catch (e) { next(e); }
});

// --- login ---

// Logins count failed tries only, so a desk checking in a queue of guests on one Wi-Fi never trips them.
app.post("/api/login", wrap(async (req, res) => {
  const k = `login|${req.ip}`;
  need(!overLimit(k, 30, 60_000, false), TOO_MANY, 429);
  const { rows } = isStr(req.body.secret, 64) ? await pool.query(
    "SELECT id, full_name FROM attendees WHERE login_hash = $1 AND active", [sha256(req.body.secret)]) : { rows: [] };
  if (!rows[0]) overLimit(k, 30, 60_000);
  need(rows[0], "This login link isn't valid anymore. Please ask at the desk.", 404);
  await startSession(res, { attendeeId: rows[0].id });
  return { name: rows[0].full_name };
}));

app.post("/api/staff/login", wrap(async (req, res) => {
  const { username, password } = req.body;
  need(isStr(username, 100) && isStr(password, 200), "Enter your username and password");
  const keys = [`staff-login|${req.ip}`, `staff-login|${username.trim().toLowerCase()}`];
  need(!keys.some((k) => overLimit(k, 10, 5 * 60_000, false)), TOO_MANY, 429);
  const { rows } = await pool.query("SELECT id, password_hash FROM staff WHERE username = $1 AND active", [username.trim()]);
  // Hash even for an unknown username, so the reply time doesn't say which usernames exist.
  const ok = checkPassword(password, rows[0]?.password_hash ?? DUMMY_HASH) && !!rows[0];
  if (!ok) keys.forEach((k) => overLimit(k, 10, 5 * 60_000));
  need(ok, "Wrong username or password", 401);
  await startSession(res, { staffId: rows[0].id });
}));

app.post("/api/logout", wrap(async (req, res) => {
  const t = readCookie(req);
  if (t) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(t)]);
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0`);
}));

app.get("/api/session", wrap(async (req) => req.who));

// --- attendee ---

app.get("/api/me", wrap(async (req) => {
  const a = attendee(req);
  const { rows } = await pool.query("SELECT id, full_name AS name, balance FROM attendees WHERE id = $1", [a.id]);
  return rows[0];
}));

app.get("/api/me/history", wrap(async (req) => {
  const a = attendee(req);
  const { rows } = await pool.query(
    `SELECT l.id, l.type, l.amount, l.reason, l.created_at, l.play_id, o.number AS order_number
       FROM ledger l LEFT JOIN orders o ON o.id = l.order_id
      WHERE l.attendee_id = $1 ORDER BY l.id DESC LIMIT 200`, [a.id]);
  return rows;
}));

const ORDER_SELECT = `
  SELECT o.id, o.number, o.status, o.total, o.reject_reason, o.created_at, o.updated_at,
         a.full_name AS name,
         json_agg(json_build_object('itemId', oi.item_id, 'name', oi.name, 'qty', oi.qty) ORDER BY oi.name) AS items
    FROM orders o JOIN attendees a ON a.id = o.attendee_id JOIN order_items oi ON oi.order_id = o.id`;

app.get("/api/menu", wrap(async (req) => {
  need(req.who.attendee || req.who.staff, "Please log in", 401);
  const [items, s] = await Promise.all([
    pool.query(`SELECT id, name, category, tags, price,
                       NOT sold_out AND (stock IS NULL OR stock > 0) AS available
                  FROM menu_items WHERE active ORDER BY category, sort, name`),
    getSettings(),
  ]);
  return { items: items.rows, paused: s.ordering_paused };
}));

app.get("/api/me/orders", wrap(async (req) => {
  const a = attendee(req);
  return (await pool.query(`${ORDER_SELECT} WHERE o.attendee_id = $1 GROUP BY o.id, a.full_name
                            ORDER BY o.id DESC LIMIT 20`, [a.id])).rows;
}));

app.post("/api/orders", wrap(async (req) => {
  const a = attendee(req);
  const { items, key } = req.body;
  need(isStr(key, 100), "Missing request key");
  need(Array.isArray(items) && items.length >= 1 && items.length <= 20, "Your cart is empty");
  const lines = new Map<number, number>();
  for (const it of items) {
    need(isInt(it?.id, 1, 1e9) && isInt(it?.qty, 1, 10), "Invalid cart");
    lines.set(it.id, (lines.get(it.id) ?? 0) + it.qty);
  }
  return tx(async (c) => {
    await c.query("SELECT 1 FROM attendees WHERE id = $1 FOR UPDATE", [a.id]); // one order at a time per person
    const prior = await c.query("SELECT id, number FROM orders WHERE idempotency_key = $1 AND attendee_id = $2", [key, a.id]);
    if (prior.rows[0]) return prior.rows[0]; // a double tap or retry: same order, charged once
    const s = await getSettings(c);
    need(!s.ordering_paused, "The kitchen has paused ordering for a moment. Please try again soon.", 409);
    const open = await c.query(
      "SELECT count(*)::int AS n FROM orders WHERE attendee_id = $1 AND status IN ('received','preparing','ready')", [a.id]);
    need(open.rows[0].n < s.open_order_limit,
      "You already have an open order. Please pick it up before placing another.", 409);

    let total = 0, stockChanged = false;
    const bought: { id: number; name: string; qty: number; price: number }[] = [];
    for (const [id, qty] of [...lines].sort((x, y) => x[0] - y[0])) { // fixed lock order, no deadlocks
      const { rows } = await c.query(
        `UPDATE menu_items SET stock = stock - $2
          WHERE id = $1 AND active AND NOT sold_out AND (stock IS NULL OR stock >= $2)
          RETURNING name, price, stock`, [id, qty]);
      if (!rows[0]) {
        const it = await c.query("SELECT name FROM menu_items WHERE id = $1", [id]);
        throw new Fault(409, `${it.rows[0]?.name ?? "An item"} just sold out. Please update your order.`);
      }
      if (rows[0].stock !== null) stockChanged = true;
      total += rows[0].price * qty;
      bought.push({ id, name: rows[0].name, qty, price: rows[0].price });
    }
    const o = (await c.query(
      "INSERT INTO orders (attendee_id, total, idempotency_key) VALUES ($1,$2,$3) RETURNING id, number",
      [a.id, total, key])).rows[0];
    for (const b of bought)
      await c.query("INSERT INTO order_items (order_id, item_id, name, qty, price) VALUES ($1,$2,$3,$4,$5)",
        [o.id, b.id, b.name, b.qty, b.price]);
    await moveTokens(c, { attendeeId: a.id, amount: -total, type: "food_order", orderId: o.id, key: `order:${o.id}` });
    await notify(c, "kitchen", ["/api/kitchen/orders"]);
    await notify(c, `attendee:${a.id}`, ["/api/me/orders"]);
    if (stockChanged) await notify(c, "all", ["/api/menu", "/api/kitchen/menu"]);
    return o;
  });
}));

/** Cancel or reject: closes the order, puts the stock back and refunds, all at once. */
async function closeOrder(c: PoolClient, orderId: number, from: string[], to: "cancelled" | "rejected",
                          extra: { attendeeId?: number; reason?: string; by?: number }) {
  const { rows } = await c.query(
    `UPDATE orders SET status = $3, reject_reason = $4, updated_at = now()
      WHERE id = $1 AND status = ANY($2) AND ($5::int IS NULL OR attendee_id = $5)
      RETURNING attendee_id, total, number`,
    [orderId, from, to, extra.reason ?? null, extra.attendeeId ?? null]);
  need(rows[0], to === "cancelled" ? "The kitchen has already started this order, so it can't be cancelled." : "This order already moved on", 409);
  await c.query(`UPDATE menu_items m SET stock = m.stock + oi.qty FROM order_items oi
                  WHERE oi.order_id = $1 AND m.id = oi.item_id AND m.stock IS NOT NULL`, [orderId]);
  await moveTokens(c, {
    attendeeId: rows[0].attendee_id, amount: rows[0].total, type: "refund", orderId, by: extra.by,
    reason: to === "cancelled" ? `Order #${rows[0].number} cancelled` : `Order #${rows[0].number} rejected: ${extra.reason}`,
    key: `refund:order:${orderId}`,
  });
  await notify(c, "kitchen", ["/api/kitchen/orders"]);
  await notify(c, `attendee:${rows[0].attendee_id}`, ["/api/me/orders"]);
  await notify(c, "all", ["/api/menu", "/api/kitchen/menu"]);
}

/** Only while Received: once the kitchen accepts (Preparing), the order can't be cancelled. Always a full refund. */
app.post("/api/orders/:id/cancel", wrap(async (req) => {
  const a = attendee(req);
  await tx((c) => closeOrder(c, Number(req.params.id), ["received"], "cancelled", { attendeeId: a.id }));
}));

// --- kitchen ---

app.get("/api/kitchen/orders", wrap(async (req) => {
  staff(req, "kitchen");
  return (await pool.query(`${ORDER_SELECT} WHERE o.status IN ('received','preparing','ready')
                            GROUP BY o.id, a.full_name ORDER BY o.id`)).rows;
}));

const NEXT: Record<string, string> = { received: "preparing", preparing: "ready", ready: "picked_up" };

app.post("/api/kitchen/orders/:id/advance", wrap(async (req) => {
  staff(req, "kitchen");
  const from = req.body.from;
  need(typeof from === "string" && NEXT[from], "Invalid status");
  await tx(async (c) => {
    const { rows } = await c.query(
      "UPDATE orders SET status = $3, updated_at = now() WHERE id = $1 AND status = $2 RETURNING attendee_id",
      [Number(req.params.id), from, NEXT[from]]);
    need(rows[0], "This order already moved on", 409);
    await notify(c, "kitchen", ["/api/kitchen/orders"]);
    await notify(c, `attendee:${rows[0].attendee_id}`, ["/api/me/orders"]);
  });
}));

app.post("/api/kitchen/orders/:id/reject", wrap(async (req) => {
  const s = staff(req, "kitchen");
  need(isStr(req.body.reason, 200), "Give a reason");
  await tx((c) => closeOrder(c, Number(req.params.id), ["received", "preparing"], "rejected",
    { reason: req.body.reason.trim(), by: s.id }));
}));

app.get("/api/kitchen/menu", wrap(async (req) => {
  staff(req, "kitchen");
  const [items, s] = await Promise.all([
    pool.query("SELECT * FROM menu_items ORDER BY active DESC, category, sort, name"), getSettings()]);
  return { items: items.rows, paused: s.ordering_paused };
}));

app.post("/api/kitchen/menu", wrap(async (req) => {
  staff(req, "kitchen");
  const b = req.body;
  need(isStr(b.name, 80), "Enter a name");
  need(isStr(b.category, 40), "Enter a category");
  need(isInt(b.price, 1, 10_000), "Price must be a whole number of tokens");
  need(b.stock === null || isInt(b.stock, 0, 100_000), "Stock must be blank or a whole number");
  const tags = Array.isArray(b.tags) ? b.tags.filter((t: unknown) => isStr(t, 30)).slice(0, 10) : [];
  const vals = [b.name.trim(), b.category.trim(), tags, b.price, b.stock, !!b.sold_out, b.active !== false];
  if (b.id) await pool.query(
    `UPDATE menu_items SET name=$2, category=$3, tags=$4, price=$5, stock=$6, sold_out=$7, active=$8 WHERE id=$1`,
    [b.id, ...vals]);
  else await pool.query(
    "INSERT INTO menu_items (name, category, tags, price, stock, sold_out, active) VALUES ($1,$2,$3,$4,$5,$6,$7)", vals);
  await notify(pool, "all", ["/api/menu", "/api/kitchen/menu"]);
}));

app.post("/api/kitchen/menu/:id/sold-out", wrap(async (req) => {
  staff(req, "kitchen");
  await pool.query("UPDATE menu_items SET sold_out = $2 WHERE id = $1", [Number(req.params.id), !!req.body.soldOut]);
  await notify(pool, "all", ["/api/menu", "/api/kitchen/menu"]);
}));

app.post("/api/kitchen/pause", wrap(async (req) => {
  staff(req, "kitchen");
  await pool.query("UPDATE settings SET ordering_paused = $1", [!!req.body.paused]);
  await notify(pool, "all", ["/api/menu", "/api/kitchen/menu", "/api/admin/settings"]);
}));

// --- desk ---

app.get("/api/people", wrap(async (req) => {
  const s0 = staff(req, "desk");
  const q = String(req.query.q ?? "").trim();
  const digits = q.replace(/\D/g, "");
  need(q.length >= 2 || s0.roles.includes("admin"), "Type at least 2 characters");
  const [people, s] = await Promise.all([pool.query(
    `SELECT id, full_name AS name, right(mobile_key, 4) AS mobile_last4, source, registered_at,
            approved, approved_source, checked_in_at, active, balance
       FROM attendees
      WHERE $1 = '' OR full_name ILIKE '%' || $1 || '%' OR (length($2) >= 4 AND mobile_key LIKE '%' || $2 || '%')
      ORDER BY full_name LIMIT ${q ? 30 : 2000}`, [q, digits]), getSettings()]);
  return {
    requireApproval: s.require_approval,
    people: people.rows.map((p) => ({ ...p, starting: startingTokens(s, p) })),
  };
}));

app.post("/api/desk/checkin/:id", wrap(async (req) => {
  const s0 = staff(req, "desk");
  const id = Number(req.params.id);
  const secret = await tx(async (c) => {
    const a = (await c.query("SELECT * FROM attendees WHERE id = $1 FOR UPDATE", [id])).rows[0];
    need(a, "Not found", 404);
    need(a.active, "This person is deactivated. Ask an admin.", 409);
    need(!a.checked_in_at, "Already checked in. Use Reissue if they need a new login.", 409);
    const s = await getSettings(c);
    need(!s.require_approval || a.approved, "Not approved yet. An admin can approve them.", 409);
    await c.query("UPDATE attendees SET checked_in_at = now(), checked_in_by = $2 WHERE id = $1", [id, s0.id]);
    const { base, bonus } = startingTokens(s, a);
    if (base > 0) await moveTokens(c, { attendeeId: id, amount: base, type: "ticket_grant", by: s0.id, reason: "Ticket" });
    if (bonus > 0) await moveTokens(c, { attendeeId: id, amount: bonus, type: "early_bird_bonus", by: s0.id, reason: "Early bird bonus" });
    await notify(c, "desk", ["/api/people"]);
    return issueLogin(c, id);
  });
  return { url: loginUrl(req, secret) };
}));

app.post("/api/desk/reissue/:id", wrap(async (req) => {
  staff(req, "desk");
  const id = Number(req.params.id);
  const secret = await tx(async (c) => {
    const a = (await c.query("SELECT active, checked_in_at FROM attendees WHERE id = $1 FOR UPDATE", [id])).rows[0];
    need(a?.checked_in_at, "Check them in first", 409);
    need(a.active, "This person is deactivated. Ask an admin.", 409);
    return issueLogin(c, id);
  });
  return { url: loginUrl(req, secret) };
}));

app.post("/api/desk/walkin", wrap(async (req) => {
  const s0 = staff(req, "desk");
  const { name, mobile, approve } = req.body;
  need(isStr(name, 100), "Enter a name");
  const key = mobileKey(mobile);
  need(key, "Enter a valid mobile number");
  need(!approve || s0.roles.includes("admin"), "Only an admin can approve", 403);
  const { rows } = await pool.query(
    `INSERT INTO attendees (full_name, mobile_key, source, approved, approved_source, approved_by)
     VALUES ($1,$2,'manual',$3,$4,$5) RETURNING id`,
    [name.trim(), key, !!approve, approve ? "manual" : null, approve ? s0.id : null]);
  await notify(pool, "desk", ["/api/people"]);
  return rows[0];
}));

// --- admin ---

app.get("/api/admin/settings", wrap(async (req) => { staff(req, "admin"); return getSettings(); }));

app.post("/api/admin/settings", wrap(async (req) => {
  staff(req, "admin");
  const b = req.body;
  need(isInt(b.base_amount, 0, 100_000) && isInt(b.early_bird_bonus, 0, 100_000), "Amounts must be whole numbers");
  need(isInt(b.open_order_limit, 1, 10), "Open order limit must be 1 to 10");
  const cutoff = b.early_bird_cutoff ? new Date(b.early_bird_cutoff) : null;
  need(!cutoff || !isNaN(+cutoff), "Invalid cutoff");
  await pool.query(
    `UPDATE settings SET require_approval=$1, base_amount=$2, early_bird_bonus=$3, early_bird_cutoff=$4,
            ordering_paused=$5, open_order_limit=$6`,
    [!!b.require_approval, b.base_amount, b.early_bird_bonus, cutoff, !!b.ordering_paused, b.open_order_limit]);
  await notify(pool, "staff", ["/api/admin/settings", "/api/people", "/api/kitchen/menu"]);
  await notify(pool, "all", ["/api/menu"]);
}));

app.post("/api/admin/sync", wrap(async (req) => {
  staff(req, "admin");
  const r: any = await syncSparsh();
  if (r.skipped) throw new Fault(400, r.skipped);
  if (r.error) throw new Fault(502, `Sync failed: ${r.error}`);
  return r;
}));

app.get("/api/admin/staff", wrap(async (req) => {
  staff(req, "admin");
  return (await pool.query("SELECT id, username, name, roles, active FROM staff ORDER BY name")).rows;
}));

app.post("/api/admin/staff", wrap(async (req) => {
  staff(req, "admin");
  const { username, name, password, roles } = req.body;
  need(isStr(username, 50) && isStr(name, 100), "Enter a username and name");
  need(isStr(password, 200) && password.length >= 8, "Password needs at least 8 characters");
  need(Array.isArray(roles) && roles.length > 0, "Pick at least one role");
  try {
    await pool.query("INSERT INTO staff (username, name, password_hash, roles) VALUES ($1,$2,$3,$4)",
      [username.trim(), name.trim(), hashPassword(password), roles]);
  } catch (e: any) {
    if (e.code === "23505") throw new Fault(409, "That username is taken");
    if (e.code === "23514") throw new Fault(400, "Unknown role");
    throw e;
  }
}));

/** Deactivate (or reactivate) a staff account. Deactivating logs them out everywhere. */
app.post("/api/admin/staff/:id/active", wrap(async (req) => {
  const s0 = staff(req, "admin");
  const id = Number(req.params.id);
  const active = req.body.active;
  need(typeof active === "boolean", "Invalid request");
  need(active || id !== s0.id, "You can't deactivate your own account", 409);
  await tx(async (c) => {
    need((await c.query("UPDATE staff SET active = $2 WHERE id = $1", [id, active])).rowCount, "Not found", 404);
    if (!active) await c.query("DELETE FROM sessions WHERE staff_id = $1", [id]);
  });
}));

/** Set a new password, for a forgotten or leaked one. Logs them out everywhere. */
app.post("/api/admin/staff/:id/password", wrap(async (req) => {
  staff(req, "admin");
  const id = Number(req.params.id);
  const { password } = req.body;
  need(isStr(password, 200) && password.length >= 8, "Password needs at least 8 characters");
  await tx(async (c) => {
    need((await c.query("UPDATE staff SET password_hash = $2 WHERE id = $1", [id, hashPassword(password)])).rowCount, "Not found", 404);
    await c.query("DELETE FROM sessions WHERE staff_id = $1", [id]);
  });
}));

app.post("/api/admin/attendees/:id/:action", wrap(async (req) => {
  const s0 = staff(req, "admin");
  const action = String(req.params.action);
  need(["approve", "unapprove", "deactivate"].includes(action), "Unknown action", 404);
  const id = Number(req.params.id);
  await tx(async (c) => {
    const a = (await c.query("SELECT checked_in_at FROM attendees WHERE id = $1 FOR UPDATE", [id])).rows[0];
    need(a, "Not found", 404);
    if (action === "approve")
      await c.query("UPDATE attendees SET approved = true, approved_source = 'manual', approved_by = $2 WHERE id = $1 AND NOT approved", [id, s0.id]);
    else if (action === "unapprove") {
      need(!a.checked_in_at, "Already checked in. Use Deactivate instead.", 409);
      await c.query("UPDATE attendees SET approved = false, approved_source = NULL, approved_by = NULL WHERE id = $1", [id]);
    } else {
      await c.query("UPDATE attendees SET active = false WHERE id = $1", [id]);
      await c.query("DELETE FROM sessions WHERE attendee_id = $1", [id]);
    }
    await notify(c, "staff", ["/api/people"]);
  });
}));

app.get("/api/admin/import/template.csv", (_req, res) => {
  res.type("text/csv").attachment("approved-list-template.csv").send("name,mobile\n");
});

app.post("/api/admin/import/preview", wrap(async (req) => {
  const s0 = staff(req, "admin");
  const { fileName, data } = req.body;
  need(isStr(fileName, 200) && /\.(csv|xlsx)$/i.test(fileName), "Choose a .csv or .xlsx file");
  need(typeof data === "string" && data.length <= Math.ceil(MAX_BYTES * 4 / 3) + 4, "File is over 2 MB");
  let rows;
  try { rows = readSheet(Buffer.from(data, "base64")); }
  catch (e: any) { throw new Fault(400, e.message?.startsWith("File") ? e.message : "Couldn't read that file"); }
  const people = (await pool.query("SELECT id, full_name, mobile_key, approved FROM attendees")).rows;
  const preview = classify(rows, people);
  const b = await pool.query("INSERT INTO import_batches (file_name, created_by, rows) VALUES ($1,$2,$3) RETURNING id",
    [fileName, s0.id, JSON.stringify(preview)]);
  return { batchId: b.rows[0].id, rows: preview };
}));

app.post("/api/admin/import/:id/confirm", wrap(async (req) => {
  const s0 = staff(req, "admin");
  const decisions: Record<string, number | null> = req.body.decisions ?? {};
  return tx(async (c) => {
    const batch = (await c.query("SELECT * FROM import_batches WHERE id = $1 FOR UPDATE", [Number(req.params.id)])).rows[0];
    need(batch, "Import not found", 404);
    need(!batch.confirmed_at, "This import was already confirmed", 409);
    const src = `import:${batch.id}`;
    const counts = { approved: 0, created: 0, skipped: 0, rejected: 0, alreadyApproved: 0 };
    for (const r of batch.rows as any[]) {
      if (r.status === "rejected") { counts.rejected++; continue; }
      let id: number | null = r.attendeeId ?? null;
      if (r.status === "decide") {
        id = decisions[r.row] ?? null;
        if (!id || !r.candidates.some((x: any) => x.id === id)) { counts.skipped++; continue; }
      }
      if (r.status === "new") {
        await c.query(`INSERT INTO attendees (full_name, mobile_key, source, approved, approved_source, approved_by)
                       VALUES ($1,$2,'import',true,$3,$4)`, [r.name, mobileKey(r.mobile), src, s0.id]);
        counts.created++;
        continue;
      }
      const u = await c.query(
        "UPDATE attendees SET approved = true, approved_source = $2, approved_by = $3 WHERE id = $1 AND NOT approved",
        [id, src, s0.id]);
      if (u.rowCount) counts.approved++; else counts.alreadyApproved++;
    }
    await c.query("UPDATE import_batches SET confirmed_at = now(), counts = $2 WHERE id = $1", [batch.id, counts]);
    await notify(c, "staff", ["/api/people"]);
    return counts;
  });
}));

// ---------- games ----------

let playerSecret = "";
async function loadPlayerSecret() {
  await pool.query("UPDATE settings SET player_secret = $1 WHERE player_secret IS NULL", [token(32)]);
  playerSecret = (await pool.query("SELECT player_secret FROM settings")).rows[0].player_secret;
}

const UNDO_MINUTES = 5;
const notifyGames = (db: Db) => Promise.all([
  notify(db, "game_manager", ["/api/games/mine"]), notify(db, "admin", ["/api/admin/games"]), notify(db, "all", ["/api/guide"])]);

/** The game, if this staff member runs it (admins run every game). */
async function managedGame(db: Db, s: NonNullable<Who["staff"]>, gameId: number, lock = false) {
  const { rows } = await db.query(
    `SELECT * FROM games g WHERE g.id = $1
        AND ($3 OR EXISTS (SELECT 1 FROM game_managers m WHERE m.game_id = g.id AND m.staff_id = $2))
     ${lock ? "FOR UPDATE" : ""}`, [gameId, s.id, s.roles.includes("admin")]);
  need(rows[0], "This game isn't assigned to you", 403);
  return rows[0];
}

app.get("/api/me/player-code", rateLimit(20, 60_000), wrap(async (req) => {
  const a = attendee(req);
  for (;;) {
    try {
      const { rows } = await pool.query(
        "UPDATE attendees SET player_code = COALESCE(player_code, $2) WHERE id = $1 RETURNING player_code", [a.id, newPlayerCode()]);
      return { qr: playerToken(playerSecret, a.id), code: rows[0].player_code, refreshMs: REFRESH_MS };
    } catch (e: any) { if (e.code !== "23505") throw e; } // code taken: draw another
  }
}));

const PLAY_SELECT = `
  SELECT p.id, p.game_id, p.status, p.entry_cost, p.place AS placing, p.prize, p.created_at, p.closed_at,
         a.full_name AS name
    FROM plays p JOIN attendees a ON a.id = p.attendee_id`;

app.get("/api/games/mine", wrap(async (req) => {
  const s = staff(req, "game_manager");
  const games = (await pool.query(
    `SELECT g.* FROM games g
      WHERE $2 OR EXISTS (SELECT 1 FROM game_managers m WHERE m.game_id = g.id AND m.staff_id = $1)
      ORDER BY g.name`, [s.id, s.roles.includes("admin")])).rows;
  // Open plays, plus anything still inside its undo window.
  const plays = games.length ? (await pool.query(
    `${PLAY_SELECT} WHERE p.game_id = ANY($1) AND (p.status = 'open'
        OR (p.status IN ('won','lost') AND p.closed_at > now() - interval '${UNDO_MINUTES} minutes'))
      ORDER BY p.id DESC`, [games.map((g) => g.id)])).rows : [];
  return { now: new Date(), undoMinutes: UNDO_MINUTES, games: games.map((g) => ({ ...g, plays: plays.filter((p) => p.game_id === g.id) })) };
}));

app.post("/api/games/:id/open", wrap(async (req) => {
  const s = staff(req, "game_manager");
  const g = await managedGame(pool, s, Number(req.params.id));
  await pool.query("UPDATE games SET open = $2 WHERE id = $1", [g.id, !!req.body.open]);
  await notifyGames(pool);
}));

app.post("/api/games/:id/scan", rateLimit(60, 60_000), wrap(async (req) => {
  const s = staff(req, "game_manager");
  const { key } = req.body;
  need(isStr(key, 100), "Missing request key");
  const raw = String(req.body.code ?? "").trim();
  let attendeeId = verifyPlayerToken(playerSecret, raw);
  if (!attendeeId && isPlayerCode(normalisePlayerCode(raw)))
    attendeeId = (await pool.query("SELECT id FROM attendees WHERE player_code = $1", [normalisePlayerCode(raw)])).rows[0]?.id ?? null;
  need(attendeeId, "Code not recognised or expired. Ask the player to open Play again.", 404);

  return tx(async (c) => {
    const g = await managedGame(c, s, Number(req.params.id));
    need(g.open, `${g.name} is closed. Open it first.`, 409);
    const a = (await c.query("SELECT full_name, balance, active, checked_in_at FROM attendees WHERE id = $1 FOR UPDATE", [attendeeId])).rows[0];
    need(a?.active && a.checked_in_at, "This player can't play right now. Send them to the desk.", 409);
    const prior = (await c.query(
      `${PLAY_SELECT} WHERE p.idempotency_key = $1 OR (p.game_id = $2 AND p.attendee_id = $3 AND p.status = 'open')`,
      [key, g.id, attendeeId])).rows[0];
    if (prior) return { play: prior, charged: false }; // a second scan: show the open play, charge nothing
    need(a.balance >= g.entry_cost,
      `${a.full_name.split(" ")[0]} has ${a.balance} tokens but ${g.name} costs ${g.entry_cost}. Play refused.`, 409);
    const p = (await c.query(
      "INSERT INTO plays (game_id, attendee_id, entry_cost, started_by, idempotency_key) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [g.id, attendeeId, g.entry_cost, s.id, key])).rows[0];
    if (g.entry_cost > 0) await moveTokens(c, {
      attendeeId: attendeeId!, amount: -g.entry_cost, type: "game_entry", reason: g.name, playId: p.id, by: s.id, key: `play:${p.id}:entry`,
    });
    await notifyGames(c);
    return { play: (await c.query(`${PLAY_SELECT} WHERE p.id = $1`, [p.id])).rows[0], charged: true };
  });
}));

/** Locks the play and its game, and checks this staff member runs that game. */
async function lockPlay(c: PoolClient, s: NonNullable<Who["staff"]>, playId: number) {
  const p = (await c.query("SELECT * FROM plays WHERE id = $1 FOR UPDATE", [playId])).rows[0];
  need(p, "Play not found", 404);
  const g = await managedGame(c, s, p.game_id, true);
  return { p, g };
}

app.post("/api/plays/:id/result", wrap(async (req) => {
  const s = staff(req, "game_manager");
  const { result, placing } = req.body;
  need(result === "won" || result === "lost", "Pick Won or Lost");
  return tx(async (c) => {
    const { p, g } = await lockPlay(c, s, Number(req.params.id));
    need(p.status === "open", "This play is already closed", 409); // so a play pays out at most once
    if (result === "lost") {
      await c.query("UPDATE plays SET status = 'lost', closed_at = now(), closed_by = $2 WHERE id = $1", [p.id, s.id]);
      await notifyGames(c);
      return { prize: 0 };
    }
    const byPlacing = g.prizes.length > 1;
    need(!byPlacing || isInt(placing, 1, g.prizes.length), "Pick a placing");
    const full: number = g.prizes[byPlacing ? placing - 1 : 0];
    const won = (await c.query(
      "SELECT coalesce(sum(prize), 0)::int AS n FROM plays WHERE game_id = $1 AND attendee_id = $2 AND status = 'won'",
      [g.id, p.attendee_id])).rows[0].n;
    const capLeft = g.player_cap === null ? Infinity : Math.max(0, g.player_cap - won);
    const budgetLeft = g.budget === null ? Infinity : g.budget - g.awarded;
    const prize = Math.min(full, capLeft, budgetLeft);
    await c.query("UPDATE plays SET status = 'won', place = $2, prize = $3, closed_at = now(), closed_by = $4 WHERE id = $1",
      [p.id, byPlacing ? placing : null, prize, s.id]);
    await c.query("UPDATE games SET awarded = awarded + $2 WHERE id = $1", [g.id, prize]);
    // The play row, locked and moved off 'open' above, is what stops a second payout; a prize can be
    // undone and paid again, so the ledger entry has no idempotency key of its own.
    if (prize > 0) await moveTokens(c, { attendeeId: p.attendee_id, amount: prize, type: "game_award", reason: g.name, playId: p.id, by: s.id });
    await notifyGames(c);
    return { prize, full, limitedBy: prize === full ? null : prize === capLeft ? "player cap" : "game budget" };
  });
}));

app.post("/api/plays/:id/undo", wrap(async (req) => {
  const s = staff(req, "game_manager");
  await tx(async (c) => {
    const { p, g } = await lockPlay(c, s, Number(req.params.id));
    const at = p.status === "open" ? p.created_at : p.closed_at;
    need(p.status !== "undone", "Already undone", 409);
    need(Date.now() - +new Date(at) <= UNDO_MINUTES * 60_000,
      `Undo is only available for ${UNDO_MINUTES} minutes. Ask an admin for a correction.`, 409);
    if (p.status === "open") { // a wrong charge: cancel the play and refund the entry
      await c.query("UPDATE plays SET status = 'undone', closed_at = now(), closed_by = $2 WHERE id = $1", [p.id, s.id]);
      if (p.entry_cost > 0) await moveTokens(c, {
        attendeeId: p.attendee_id, amount: p.entry_cost, type: "refund", reason: `${g.name} entry undone`, playId: p.id, by: s.id });
    } else { // a wrong result: reverse any prize and reopen the play so the right result can be picked
      if (p.prize > 0) {
        try {
          await moveTokens(c, { attendeeId: p.attendee_id, amount: -p.prize, type: "refund", reason: `${g.name} prize undone`, playId: p.id, by: s.id });
        } catch (e) {
          if (e instanceof Fault && e.status === 409) throw new Fault(409, "The player already spent this prize. Ask an admin for a correction.");
          throw e;
        }
        await c.query("UPDATE games SET awarded = awarded - $2 WHERE id = $1", [g.id, p.prize]);
      }
      try {
        await c.query("UPDATE plays SET status = 'open', place = NULL, prize = 0, closed_at = NULL, closed_by = NULL WHERE id = $1", [p.id]);
      } catch (e: any) {
        if (e.code === "23505") throw new Fault(409, "This player already has another open play here");
        throw e;
      }
    }
    await notifyGames(c);
  });
}));

// --- admin game setup ---

app.get("/api/admin/games", wrap(async (req) => {
  staff(req, "admin");
  const [games, managers, stats] = await Promise.all([
    pool.query("SELECT * FROM games ORDER BY name"),
    pool.query("SELECT m.game_id, s.id, s.name FROM game_managers m JOIN staff s ON s.id = m.staff_id ORDER BY s.name"),
    pool.query(GAME_STATS_SQL),
  ]);
  return games.rows.map((g) => ({
    ...g,
    managers: managers.rows.filter((m) => m.game_id === g.id).map(({ id, name }) => ({ id, name })),
    byManager: stats.rows.filter((r) => r.game_id === g.id),
  }));
}));

app.post("/api/admin/games", wrap(async (req) => {
  staff(req, "admin");
  const b = req.body;
  need(isStr(b.name, 80), "Enter a name");
  need(isInt(b.entry_cost, 0, 10_000), "Entry cost must be a whole number");
  need(Array.isArray(b.prizes) && b.prizes.length >= 1 && b.prizes.length <= 10 && b.prizes.every((n: unknown) => isInt(n, 0, 10_000)),
    "Prizes must be 1 to 10 whole numbers");
  need(b.player_cap === null || isInt(b.player_cap, 0, 1e6), "Player cap must be blank or a whole number");
  need(b.budget === null || isInt(b.budget, 0, 1e7), "Budget must be blank or a whole number");
  need(Array.isArray(b.managers) && b.managers.every((n: unknown) => isInt(n, 1, 1e9)), "Invalid managers");
  const vals = [b.name.trim(), String(b.location ?? "").trim().slice(0, 80), String(b.description ?? "").trim().slice(0, 300),
    b.entry_cost, b.prizes, b.player_cap, b.budget, !!b.open];
  await tx(async (c) => {
    let id = b.id;
    try {
      if (id) await c.query(
        `UPDATE games SET name=$2, location=$3, description=$4, entry_cost=$5, prizes=$6, player_cap=$7, budget=$8, open=$9 WHERE id=$1`,
        [id, ...vals]);
      else id = (await c.query(
        `INSERT INTO games (name, location, description, entry_cost, prizes, player_cap, budget, open)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, vals)).rows[0].id;
    } catch (e: any) {
      if (e.code === "23514") throw new Fault(409, "The budget can't be lower than what this game has already awarded");
      throw e;
    }
    await c.query("DELETE FROM game_managers WHERE game_id = $1", [id]);
    for (const m of new Set<number>(b.managers))
      await c.query("INSERT INTO game_managers (game_id, staff_id) VALUES ($1,$2)", [id, m]);
    await notifyGames(c);
  });
}));

// ---------- adjustments and ledger (build order item 5) ----------

app.post("/api/admin/adjustments", wrap(async (req) => {
  const s = staff(req, "admin");
  const { attendeeId, amount, reason, key } = req.body;
  need(isInt(attendeeId, 1, 1e9), "Pick a person");
  need(isInt(amount, -100_000, 100_000) && amount !== 0, "Amount must be a whole number other than 0");
  need(isStr(reason, 200), "A reason is required");
  need(isStr(key, 100), "Missing request key");
  return tx(async (c) => {
    const done = (await c.query("SELECT 1 FROM ledger WHERE idempotency_key = $1", [`adj:${key}`])).rows[0];
    if (done) return { ok: true }; // a double click: applied once
    need((await c.query("SELECT 1 FROM attendees WHERE id = $1 FOR UPDATE", [attendeeId])).rows[0], "Not found", 404);
    let balance;
    try {
      balance = await moveTokens(c, { attendeeId, amount, type: "adjustment", reason: reason.trim(), by: s.id, key: `adj:${key}` });
    } catch (e) {
      if (e instanceof Fault && e.status === 409) throw new Fault(409, "That would take their balance below 0");
      throw e;
    }
    await notify(c, "staff", ["/api/people", "/api/admin/ledger"]);
    return { balance };
  });
}));

const LEDGER_TYPES = ["ticket_grant", "early_bird_bonus", "game_entry", "game_award", "food_order", "refund", "adjustment"];
const LEDGER_PAGE = 10; // matches PAGE_SIZE in client/src/components/Section.tsx

/**
 * One page of the ledger, filtered and sorted here so the table never holds every entry.
 * `asOf` (the newest id when page 1 was read) pins later pages to that snapshot, so entries
 * arriving mid-browse can't shift rows between pages. Without it the page reads the ledger as it is now.
 */
app.get("/api/admin/ledger", wrap(async (req) => {
  staff(req, "admin");
  const attendeeId = Number(req.query.attendeeId) || null;
  const asOf = /^\d{1,18}$/.test(String(req.query.asOf)) ? String(req.query.asOf)
    : (await pool.query("SELECT coalesce(max(id), 0)::text AS id FROM ledger")).rows[0].id;
  const type = LEDGER_TYPES.includes(String(req.query.type)) ? String(req.query.type) : null;
  const q = String(req.query.q ?? "").trim().slice(0, 100);
  const order = req.query.sort === "amount" ? "l.amount" : "l.id";
  const dir = req.query.dir === "asc" ? "ASC" : "DESC";
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(req.query.page)) || 1));
  const where = `WHERE ($1::int IS NULL OR l.attendee_id = $1) AND ($2::text IS NULL OR l.type = $2)
        AND ($3 = '' OR a.full_name ILIKE '%' || $3 || '%' OR l.reason ILIKE '%' || $3 || '%')
        AND l.id <= $4::bigint`;
  const args = [attendeeId, type, q, asOf];
  const [rows, [{ total }], person] = await Promise.all([
    pool.query(
      `SELECT l.id, l.type, l.amount, l.reason, l.created_at, a.id AS attendee_id, a.full_name AS name,
              st.name AS staff_name, o.number AS order_number, g.name AS game_name
         FROM ledger l
         JOIN attendees a ON a.id = l.attendee_id
         LEFT JOIN staff st ON st.id = l.created_by
         LEFT JOIN orders o ON o.id = l.order_id
         LEFT JOIN plays p ON p.id = l.play_id
         LEFT JOIN games g ON g.id = p.game_id
        ${where}
        ORDER BY ${order} ${dir}, l.id ${dir} LIMIT ${LEDGER_PAGE} OFFSET $5`, [...args, (page - 1) * LEDGER_PAGE]).then((r) => r.rows),
    pool.query(`SELECT count(*)::int AS total FROM ledger l JOIN attendees a ON a.id = l.attendee_id ${where}`, args).then((r) => r.rows),
    // The name for the person chip, even when a filter leaves this page empty.
    attendeeId ? pool.query("SELECT full_name FROM attendees WHERE id = $1", [attendeeId]).then((r) => r.rows[0]?.full_name ?? null) : null,
  ]);
  return { rows, total, page, size: LEDGER_PAGE, asOf, person };
}));

// ---------- live dashboard ----------

/** Per game and manager (the one who closed the play, else who started it). */
const GAME_STATS_SQL = `
  SELECT p.game_id, s.name,
         count(*) FILTER (WHERE p.status <> 'undone')::int AS plays,
         count(*) FILTER (WHERE p.status = 'won')::int AS wins,
         count(*) FILTER (WHERE p.status = 'lost')::int AS losses,
         count(*) FILTER (WHERE p.status <> 'undone' AND p.created_at > now() - interval '15 minutes')::int AS last15,
         coalesce(sum(p.prize) FILTER (WHERE p.status = 'won'), 0)::int AS awarded
    FROM plays p JOIN staff s ON s.id = coalesce(p.closed_by, p.started_by)
   GROUP BY p.game_id, s.name ORDER BY s.name`;

const RECIPIENTS_SQL = `(SELECT count(*)::int FROM staff st WHERE st.active AND st.id <> b.created_by
                          AND (b.role IS NULL OR b.role = ANY(st.roles)))`;

app.get("/api/admin/dashboard", wrap(async (req) => {
  staff(req, "admin");
  const q = (sql: string) => pool.query(sql).then((r) => r.rows);
  const [[people], byType, [circ], orders, [oldest], [recent], soldOut, games, stats, [last], [staffMsg], s] = await Promise.all([
    q(`SELECT count(*) FILTER (WHERE source = 'sparsh')::int AS registered, count(*) FILTER (WHERE approved)::int AS approved,
              count(*) FILTER (WHERE checked_in_at IS NOT NULL)::int AS checked_in, count(*) FILTER (WHERE source = 'manual')::int AS walk_ins
         FROM attendees`),
    q("SELECT type, sum(amount)::int AS total FROM ledger GROUP BY type"),
    q("SELECT coalesce(sum(balance), 0)::int AS circulation FROM attendees"),
    q("SELECT status, count(*)::int AS n FROM orders WHERE status IN ('received','preparing','ready') GROUP BY status"),
    q("SELECT number, created_at FROM orders WHERE status IN ('received','preparing') ORDER BY id LIMIT 1"),
    q("SELECT count(*)::int AS n FROM orders WHERE created_at > now() - interval '15 minutes'"),
    q("SELECT name FROM menu_items WHERE active AND (sold_out OR stock = 0) ORDER BY name"),
    q("SELECT id, name, open, awarded, budget FROM games ORDER BY name"),
    q(GAME_STATS_SQL),
    q("SELECT body, audience, role, priority, created_at FROM broadcasts WHERE retracted_at IS NULL ORDER BY id DESC LIMIT 1"),
    q(`SELECT b.body, b.created_at, (SELECT count(*)::int FROM broadcast_acks k WHERE k.broadcast_id = b.id) AS acks,
              ${RECIPIENTS_SQL} AS recipients
         FROM broadcasts b WHERE b.audience = 'staff' AND b.retracted_at IS NULL ORDER BY b.id DESC LIMIT 1`),
    getSettings(),
  ]);
  const t = Object.fromEntries(byType.map((r) => [r.type, r.total])) as Record<string, number>;
  const v = (k: string) => t[k] ?? 0;
  const issued = { ticket: v("ticket_grant"), earlyBird: v("early_bird_bonus"), prizes: v("game_award"), adjustments: v("adjustment") };
  const spent = { food: -v("food_order"), games: -v("game_entry") };
  const refunds = v("refund");
  const expected = Object.values(issued).reduce((a, b) => a + b, 0) - spent.food - spent.games + refunds;
  return {
    at: new Date(),
    people: { ...people, requireApproval: s.require_approval },
    tokens: { issued, spent, refunds, circulation: circ.circulation, expected, ok: circ.circulation === expected },
    kitchen: {
      byStatus: Object.fromEntries(orders.map((o) => [o.status, o.n])), oldest: oldest ?? null,
      last15: recent.n, soldOut: soldOut.map((r) => r.name), paused: s.ordering_paused,
    },
    games: games.map((g) => ({ ...g, byManager: stats.filter((r) => r.game_id === g.id) })),
    broadcasts: { last: last ?? null, staff: staffMsg ?? null },
  };
}));

// ---------- broadcasts (build order item 6) ----------

const STAFF_ROLES = ["desk", "kitchen", "game_manager"];
const notifyFeed = (db: Db, audience: string) => Promise.all([
  notify(db, audience === "attendees" ? "all" : "staff", ["/api/feed"]),
  notify(db, "admin", ["/api/admin/broadcasts"]),
]);

app.post("/api/admin/broadcasts", wrap(async (req) => {
  const s = staff(req, "admin");
  const { audience, role, priority, body } = req.body;
  need(audience === "attendees" || audience === "staff", "Pick who it goes to");
  need(role == null || (audience === "staff" && STAFF_ROLES.includes(role)), "Invalid role");
  need(priority === "normal" || priority === "urgent", "Pick a priority");
  need(isStr(body, 280), "Write a message of up to 280 characters");
  await pool.query("INSERT INTO broadcasts (audience, role, priority, body, created_by) VALUES ($1,$2,$3,$4,$5)",
    [audience, role ?? null, priority, body.trim(), s.id]);
  await notifyFeed(pool, audience);
}));

app.post("/api/admin/broadcasts/:id/retract", wrap(async (req) => {
  const s = staff(req, "admin");
  const { rows } = await pool.query(
    "UPDATE broadcasts SET retracted_at = now(), retracted_by = $2 WHERE id = $1 AND retracted_at IS NULL RETURNING audience",
    [Number(req.params.id), s.id]);
  need(rows[0], "Already retracted", 409);
  await notifyFeed(pool, rows[0].audience);
}));

app.get("/api/admin/broadcasts", wrap(async (req) => {
  staff(req, "admin");
  return (await pool.query(
    `SELECT b.*, st.name AS sender, (SELECT count(*)::int FROM broadcast_acks k WHERE k.broadcast_id = b.id) AS acks,
            CASE WHEN b.audience = 'staff' THEN ${RECIPIENTS_SQL} END AS recipients
       FROM broadcasts b JOIN staff st ON st.id = b.created_by ORDER BY b.id DESC LIMIT 100`)).rows;
}));

/** The reader's feed, rebuilt from the database each time, so a phone that opens late sees everything. */
app.get("/api/feed", wrap(async (req) => {
  if (req.who.attendee) return (await pool.query(
    `SELECT id, priority, body, created_at FROM broadcasts
      WHERE audience = 'attendees' AND retracted_at IS NULL ORDER BY id DESC LIMIT 50`)).rows;
  const s = staff(req);
  return (await pool.query(
    `SELECT b.id, b.priority, b.body, b.role, b.created_at,
            EXISTS (SELECT 1 FROM broadcast_acks k WHERE k.broadcast_id = b.id AND k.staff_id = $1) AS acked
       FROM broadcasts b
      WHERE b.audience = 'staff' AND b.retracted_at IS NULL AND (b.role IS NULL OR b.role = ANY($2) OR $3)
      ORDER BY b.id DESC LIMIT 50`, [s.id, s.roles, s.roles.includes("admin")])).rows;
}));

app.post("/api/feed/:id/ack", wrap(async (req) => {
  const s = staff(req);
  await pool.query("INSERT INTO broadcast_acks (broadcast_id, staff_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [Number(req.params.id), s.id]);
  await notify(pool, `staff:${s.id}`, ["/api/feed"]);
  await notify(pool, "admin", ["/api/admin/broadcasts"]);
}));

// ---------- event guide and map (build order item 7) ----------

const PLACE_TYPES = ["food", "desk", "stage", "restrooms", "first_aid", "other"];

app.get("/api/guide", wrap(async (req) => {
  need(req.who.attendee || req.who.staff, "Please log in", 401);
  const [places, games, s] = await Promise.all([
    pool.query("SELECT id, name, type, description, location, hours, open FROM places ORDER BY type, name"),
    // Games are listed from the game setup; their Open/Closed follows the game's live state.
    pool.query("SELECT id, name, 'game' AS type, description, location, '' AS hours, open FROM games ORDER BY name"),
    getSettings(),
  ]);
  return { places: [...games.rows.map((g) => ({ ...g, id: `g${g.id}` })), ...places.rows], mapVersion: s.map_version };
}));

app.get("/api/guide/map", async (req, res, next) => {
  if (!req.who.attendee && !req.who.staff) return next(new Fault(401, "Please log in"));
  const r = (await pool.query("SELECT map_image, map_type FROM settings")).rows[0];
  if (!r?.map_image) return next(new Fault(404, "No map yet"));
  // The URL carries ?v=<version>, so a new upload is a new URL and the old one can be cached.
  res.type(r.map_type).set("Cache-Control", "private, max-age=86400").send(r.map_image);
});

app.post("/api/admin/places", wrap(async (req) => {
  staff(req, "admin");
  const b = req.body;
  need(isStr(b.name, 80), "Enter a name");
  need(PLACE_TYPES.includes(b.type), "Pick a type");
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const vals = [b.name.trim(), b.type, text(b.description, 200), text(b.location, 40), text(b.hours, 60), b.open !== false];
  if (b.id) await pool.query("UPDATE places SET name=$2, type=$3, description=$4, location=$5, hours=$6, open=$7 WHERE id=$1", [b.id, ...vals]);
  else await pool.query("INSERT INTO places (name, type, description, location, hours, open) VALUES ($1,$2,$3,$4,$5,$6)", vals);
  await notify(pool, "all", ["/api/guide"]);
}));

app.post("/api/admin/places/:id/open", wrap(async (req) => {
  staff(req, "admin");
  await pool.query("UPDATE places SET open = $2 WHERE id = $1", [Number(req.params.id), !!req.body.open]);
  await notify(pool, "all", ["/api/guide"]);
}));

app.post("/api/admin/places/:id/delete", wrap(async (req) => {
  staff(req, "admin");
  await pool.query("DELETE FROM places WHERE id = $1", [Number(req.params.id)]);
  await notify(pool, "all", ["/api/guide"]);
}));

app.post("/api/admin/map", wrap(async (req) => {
  staff(req, "admin");
  need(typeof req.body.data === "string", "Choose an image");
  const buf = Buffer.from(req.body.data, "base64");
  need(buf.length <= 5 * 1024 * 1024, "The map must be 5 MB or less");
  // Trust the bytes, not the file name.
  const type = buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? "image/png"
    : buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "image/jpeg" : null;
  need(type, "The map must be a PNG or JPG image");
  await pool.query("UPDATE settings SET map_image = $1, map_type = $2, map_version = map_version + 1", [buf, type]);
  await notify(pool, "all", ["/api/guide"]);
}));

app.get("/api/health", wrap(async () => { await pool.query("SELECT 1"); return { ok: true }; }));

// ---------- Sparsh sync ----------

let syncing: Promise<unknown> | null = null;
function syncSparsh() {
  return (syncing ??= doSync().finally(() => { syncing = null; }));
}
async function doSync() {
  const { SPARSH_URL, SPARSH_EVENT_ID, SPARSH_GRANT } = process.env;
  if (!SPARSH_URL || !SPARSH_EVENT_ID || !SPARSH_GRANT) return { skipped: "Sparsh is not configured" };
  try {
    let cursor: string | null = null, seen = 0;
    do {
      const u = new URL(`/api/v1/events/${encodeURIComponent(SPARSH_EVENT_ID)}/responses`, SPARSH_URL);
      u.searchParams.set("limit", "100");
      if (cursor) u.searchParams.set("cursor", cursor);
      const r = await fetch(u, { headers: { Authorization: `Bearer ${SPARSH_GRANT}` }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`Sparsh answered ${r.status}`);
      const body: any = await r.json();
      for (const row of body.data ?? []) {
        const key = mobileKey(row.mobile);
        if (!row.id || !row.fullName || !key) continue;
        // A sync never removes anyone; it only adds or refreshes.
        // ponytail: someone imported as "new" who later registers in Sparsh becomes a second row; merge by hand if it happens.
        await pool.query(
          `INSERT INTO attendees (response_id, full_name, mobile_key, registered_at, source)
           VALUES ($1,$2,$3,$4,'sparsh')
           ON CONFLICT (response_id) DO UPDATE
             SET full_name = EXCLUDED.full_name, mobile_key = EXCLUDED.mobile_key, registered_at = EXCLUDED.registered_at`,
          [row.id, row.fullName.trim(), key, row.createdAt ?? null]);
        seen++;
      }
      cursor = body.meta?.pagination?.hasMore ? body.meta.pagination.nextCursor : null;
    } while (cursor);
    await pool.query("UPDATE settings SET last_sync_at = now(), last_sync_error = NULL");
    await notify(pool, "staff", ["/api/people", "/api/admin/settings"]);
    return { synced: seen };
  } catch (e: any) {
    await pool.query("UPDATE settings SET last_sync_error = $1", [String(e.message ?? e).slice(0, 300)]);
    await notify(pool, "staff", ["/api/admin/settings"]);
    return { error: String(e.message ?? e) };
  }
}

// ---------- errors ----------

app.use("/api", (_req, _res, next) => next(new Fault(404, "Not found")));
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof Fault) return res.status(err.status).json({ error: err.message });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "That's too large" });
  // body-parser errors (bad JSON): a client mistake, and never logged, since the body may hold a password.
  if (err.expose && err.status < 500) return res.status(err.status).json({ error: "Invalid request" });
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

// ---------- live updates ----------

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const clients = new Map<WebSocket, Set<string>>();

server.on("upgrade", async (req, socket, head) => {
  if (req.url !== "/ws") return; // Vite's HMR socket handles its own upgrades in dev
  const who = await loadWho(readCookie(req)).catch(() => ({} as Who));
  const subs = new Set(["all"]);
  if (who.attendee) subs.add(`attendee:${who.attendee.id}`);
  if (who.staff) {
    subs.add("staff");
    subs.add(`staff:${who.staff.id}`);
    const roles = who.staff.roles.includes("admin") ? ["admin", "desk", "kitchen", "game_manager"] : who.staff.roles;
    roles.forEach((r) => subs.add(r));
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.set(ws, subs);
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("close", () => clients.delete(ws));
    ws.on("error", () => clients.delete(ws));
  });
});

// The ALB idles out after 300 s; a ping every 30 s keeps sockets open. A socket that missed the last pong
// (a phone that slept, a lost network) is dropped, so pushes stop going to it and its entry is freed.
const alive = new WeakSet<WebSocket>();
setInterval(() => {
  for (const ws of clients.keys()) {
    if (!alive.has(ws)) { ws.terminate(); continue; }
    alive.delete(ws);
    ws.ping();
  }
}, 30_000).unref();
// The admin dashboard refreshes every 10 s: a few cheap aggregates, fetched only by screens showing it.
setInterval(() => { for (const [ws, subs] of clients) if (subs.has("admin")) ws.send('["/api/admin/dashboard"]'); }, 10_000).unref();

async function listen() {
  const c = await pool.connect();
  c.on("notification", (n) => {
    const msg = JSON.parse(n.payload!);
    const data = JSON.stringify(msg.keys);
    for (const [ws, subs] of clients) if (subs.has(msg.to)) ws.send(data);
  });
  c.on("error", (e) => { console.error("LISTEN connection lost", e); process.exit(1); }); // ECS restarts the task
  await c.query("LISTEN party");
}

// ---------- start ----------

async function bootstrapAdmin() {
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM staff");
  if (rows[0].n > 0) return;
  // `||`, not `??`: .env.example leaves these empty, which must mean "use the default", not an unusable "".
  const username = process.env.ADMIN_USERNAME?.trim() || "admin";
  const given = process.env.ADMIN_PASSWORD?.trim() ? process.env.ADMIN_PASSWORD : "";
  if (given && given.length < 8) throw new Error("ADMIN_PASSWORD needs at least 8 characters");
  const password = given || token(12);
  await pool.query("INSERT INTO staff (username, name, password_hash, roles) VALUES ($1,'Admin',$2,'{admin}')",
    [username, hashPassword(password)]);
  console.log(`Created staff account "${username}"${given ? "" : ` with password: ${password}`}`);
}

await migrate();
await loadPlayerSecret();
await bootstrapAdmin();
await listen();

if (PROD) {
  const dist = path.resolve(import.meta.dirname, "public");
  app.use(express.static(dist, { index: false }));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  app.use(vite.middlewares);
}

server.listen(PORT, () => console.log(`Listening on http://localhost:${PORT}`));
// ECS sends SIGTERM before replacing a task: finish requests in flight, then exit. Clients reconnect to the other task.
process.on("SIGTERM", () => {
  for (const ws of clients.keys()) ws.close(1001);
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10_000).unref();
});
syncSparsh();
setInterval(syncSparsh, 5 * 60_000).unref();
// Expired sessions are already refused; this only keeps their token hashes from piling up.
setInterval(() => pool.query("DELETE FROM sessions WHERE created_at < now() - make_interval(days => $1)", [SESSION_DAYS])
  .catch((e) => console.error("Session cleanup failed", e)), 60 * 60_000).unref();
