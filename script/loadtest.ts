// Load test (SPEC section 11): N simulated guests check in, log in, hold a live socket, browse and order food,
// while a kitchen bot works the queue. Run before the party only; remove its data with script/loadtest-cleanup.sql.
//   BASE_URL=http://localhost:5000 ADMIN_PASSWORD=... USERS=300 ORDERS=2 npm run loadtest
import WebSocket from "ws";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const USERS = Number(process.env.USERS ?? 300), ORDERS = Number(process.env.ORDERS ?? 2);
const timings = new Map<string, number[]>();
const failures = new Map<string, number>();
let refused = 0, socketsOpen = 0, pushes = 0;

class Client {
  cookie = "";
  async call(method: string, path: string, body?: unknown, label = `${method} ${path.replace(/\d+/g, ":id").split("?")[0]}`) {
    const t0 = performance.now();
    const res = await fetch(BASE + path, {
      method, headers: { "Content-Type": "application/json", Cookie: this.cookie },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    }).catch((e) => ({ ok: false, status: 0, headers: new Headers(), json: async () => ({ error: String(e) }) }) as unknown as Response);
    const ms = performance.now() - t0;
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const data: any = await res.json().catch(() => ({}));
    if (res.status === 409) refused++;
    else if (!res.ok) failures.set(`${label} ${res.status} ${data.error ?? ""}`, (failures.get(`${label} ${res.status} ${data.error ?? ""}`) ?? 0) + 1);
    else (timings.get(label) ?? timings.set(label, []).get(label)!).push(ms);
    return { ok: res.ok, status: res.status, data };
  }
  socket(onKeys: (keys: string[]) => void) {
    const ws = new WebSocket(BASE.replace(/^http/, "ws") + "/ws", { headers: { Cookie: this.cookie } });
    ws.on("open", () => socketsOpen++);
    ws.on("message", (m) => { pushes++; onKeys(JSON.parse(String(m))); });
    ws.on("error", () => failures.set("websocket", (failures.get("websocket") ?? 0) + 1));
    return ws;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => xs.length ? xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : 0;

async function pool<T>(items: T[], limit: number, fn: (t: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } }));
}

const admin = new Client();
const login = await admin.call("POST", "/api/staff/login", { username: process.env.ADMIN_USERNAME ?? "admin", password: process.env.ADMIN_PASSWORD });
if (!login.ok) throw new Error(`Admin login failed: ${login.data.error}`);
const settings = (await admin.call("GET", "/api/admin/settings")).data;
if (settings.ordering_paused) throw new Error("Ordering is paused; unpause it first");

console.log(`Checking in ${USERS} guests…`);
const run = Date.now().toString(36);
const urls: string[] = [];
await pool(Array.from({ length: USERS }, (_, i) => i), 20, async (i) => {
  const mobile = `+1617${String(9_000_000 + Math.floor(Math.random() * 999_999)).padStart(7, "0")}`;
  const w = await admin.call("POST", "/api/desk/walkin", { name: `Loadtest ${run} ${i}`, mobile, approve: true });
  if (!w.ok) return;
  const c = await admin.call("POST", `/api/desk/checkin/${w.data.id}`);
  if (c.ok) urls.push(c.data.url);
});

// Kitchen bot: moves every open order one step a second, like a busy kitchen.
let kitchenOn = true;
const kitchen = (async () => {
  while (kitchenOn) {
    const q = await admin.call("GET", "/api/kitchen/orders");
    await pool<any>(q.data ?? [], 10, async (o) => { await admin.call("POST", `/api/kitchen/orders/${o.id}/advance`, { from: o.status }); });
    await sleep(1000);
  }
})();

console.log(`${urls.length} checked in. Running guests…`);
const readyTimes: number[] = [];
const sockets: WebSocket[] = [];
const t0 = Date.now();
await Promise.all(urls.map(async (url, i) => {
  await sleep(i * 20); // ramp up over a few seconds
  const g = new Client();
  if (!(await g.call("POST", "/api/login", { secret: url.split("/l/")[1] })).ok) return;
  let wake: () => void = () => {};
  sockets.push(g.socket((keys) => { if (keys.includes("/api/me/orders")) wake(); }));
  await Promise.all(["/api/me", "/api/menu", "/api/me/orders", "/api/feed", "/api/guide", "/api/me/player-code"].map((p) => g.call("GET", p)));
  for (let n = 0; n < ORDERS; n++) {
    const menu = (await g.call("GET", "/api/menu")).data;
    const items = (menu.items ?? []).filter((it: any) => it.available);
    if (!items.length) break;
    const pick = items[Math.floor(Math.random() * items.length)];
    const placedAt = performance.now();
    const o = await g.call("POST", "/api/orders", { key: `lt-${run}-${i}-${n}`, items: [{ id: pick.id, qty: 1 }] });
    if (!o.ok) break;
    // Wait for the live push, then read the status, until the order is picked up.
    for (let tries = 0; tries < 60; tries++) {
      await Promise.race([new Promise<void>((r) => { wake = r; }), sleep(5000)]);
      const mine = (await g.call("GET", "/api/me/orders")).data;
      const st = mine?.find?.((x: any) => x.id === o.data.id)?.status;
      if (st === "ready" && !readyTimes[i * ORDERS + n]) readyTimes[i * ORDERS + n] = performance.now() - placedAt;
      if (st === "picked_up") break;
    }
  }
}));
kitchenOn = false;
await kitchen;
sockets.forEach((s) => s.close());

console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(0)} s. Sockets opened: ${socketsOpen}, live pushes received: ${pushes}, refused (409, e.g. sold out): ${refused}`);
console.log("\nEndpoint                          count    p50 ms   p95 ms   max ms");
for (const [label, xs] of [...timings].sort()) {
  console.log(`${label.padEnd(32)} ${String(xs.length).padStart(6)} ${pct(xs, 0.5).toFixed(0).padStart(9)} ${pct(xs, 0.95).toFixed(0).padStart(8)} ${Math.max(...xs).toFixed(0).padStart(8)}`);
}
const ready = readyTimes.filter(Boolean);
console.log(`\nOrder placed → seen as Ready on the phone: p50 ${(pct(ready, 0.5) / 1000).toFixed(1)} s, p95 ${(pct(ready, 0.95) / 1000).toFixed(1)} s (kitchen bot steps once a second)`);
console.log(failures.size ? `\nFailures:\n${[...failures].map(([k, n]) => `  ${n} × ${k}`).join("\n")}` : "\nNo failures.");
process.exit(failures.size ? 1 : 0);
