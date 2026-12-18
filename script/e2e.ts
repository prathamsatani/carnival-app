// End-to-end checks for admin adjustments, ledger, dashboard, broadcasts, guide/map and login limits.
// Creates test data (a walk-in, a desk account, places, broadcasts): dev database only.
//   npm run dev, then: BASE_URL=http://localhost:5000 npm run e2e
const BASE = process.env.BASE_URL ?? "http://localhost:5000";
let fails = 0;
const ok = (cond: unknown, msg: string) => { console.log(`${cond ? "PASS" : "FAIL"} ${msg}`); if (!cond) fails++; };
class C {
  cookie = ""; ip = "";
  async call(method: string, path: string, body?: unknown, ct = "application/json") {
    const r = await fetch(BASE + path, { method, headers: { "Content-Type": ct, Cookie: this.cookie, ...(this.ip ? { "X-Forwarded-For": this.ip } : {}) }, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body ?? {}) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let data: any = text; try { data = JSON.parse(text); } catch {}
    return { status: r.status, data, type: r.headers.get("content-type") };
  }
}
const admin = new C();
ok((await admin.call("POST", "/api/staff/login", { username: process.env.ADMIN_USERNAME ?? "admin", password: process.env.ADMIN_PASSWORD })).status === 200, "admin login");
ok((await new C().call("GET", "/api/health")).data.ok === true, "health");

// --- adjustments, ledger, dashboard ---
const w = await admin.call("POST", "/api/desk/walkin", { name: "E2E Person", mobile: `+1617${Math.floor(1e6 + Math.random() * 8e6)}`, approve: true });
const id = w.data.id;
const ci = await admin.call("POST", `/api/desk/checkin/${id}`);
const guest = new C(); await guest.call("POST", "/api/login", { secret: ci.data.url.split("/l/")[1] });
const bal0 = (await guest.call("GET", "/api/me")).data.balance;
const key = `k${Date.now()}`;
let r = await admin.call("POST", "/api/admin/adjustments", { attendeeId: id, amount: 7, reason: "Lost wristband", key });
r = await admin.call("POST", "/api/admin/adjustments", { attendeeId: id, amount: 7, reason: "Lost wristband", key });
ok(r.status === 200 && (await guest.call("GET", "/api/me")).data.balance === bal0 + 7, `adjustment +7 applied once (double click)`);
r = await admin.call("POST", "/api/admin/adjustments", { attendeeId: id, amount: -(bal0 + 100), reason: "too much", key: key + "b" });
ok(r.status === 409, `adjustment below zero refused (${r.status} ${r.data.error})`);
ok((await admin.call("POST", "/api/admin/adjustments", { attendeeId: id, amount: 5, reason: " ", key: key + "c" })).status === 400, "adjustment without reason refused");
ok((await guest.call("POST", "/api/admin/adjustments", { attendeeId: id, amount: 5, reason: "me", key: key + "d" })).status >= 401, "guest cannot adjust");
const led = (await admin.call("GET", `/api/admin/ledger?attendeeId=${id}`)).data;
ok(led.length >= 2 && led.every((l: any) => l.attendee_id === id) && led[0].type === "adjustment" && led[0].reason === "Lost wristband", "ledger filtered by person, newest first");
const dash = (await admin.call("GET", "/api/admin/dashboard")).data;
ok(dash.tokens.ok && dash.tokens.circulation === dash.tokens.expected, `dashboard reconciles (${dash.tokens.circulation} = ${dash.tokens.expected})`);
ok(dash.people.checked_in > 0 && "byStatus" in dash.kitchen, "dashboard people + kitchen");

// --- broadcasts ---
const desk = new C();
const deskName = `desk${Date.now() % 100000}`;
await admin.call("POST", "/api/admin/staff", { username: deskName, name: "E2E Desk", password: "test-pass-123", roles: ["desk"] });
ok((await desk.call("POST", "/api/staff/login", { username: deskName, password: "test-pass-123" })).status === 200, "desk staff login");
ok((await admin.call("POST", "/api/admin/broadcasts", { audience: "attendees", priority: "normal", body: "x".repeat(281) })).status === 400, "281-char broadcast refused");
await admin.call("POST", "/api/admin/broadcasts", { audience: "attendees", priority: "urgent", body: "E2E: fireworks at 11:55" });
await admin.call("POST", "/api/admin/broadcasts", { audience: "staff", role: "kitchen", priority: "normal", body: "E2E: kitchen only" });
await admin.call("POST", "/api/admin/broadcasts", { audience: "staff", role: "desk", priority: "normal", body: "E2E: desk only" });
const gf = (await guest.call("GET", "/api/feed")).data;
ok(gf[0]?.body === "E2E: fireworks at 11:55" && !gf.some((b: any) => b.body.includes("only")), "guest sees attendee broadcast, not staff ones");
const df = (await desk.call("GET", "/api/feed")).data;
ok(df[0]?.body === "E2E: desk only" && !df.some((b: any) => b.body === "E2E: kitchen only") && df[0].acked === false, "desk sees desk broadcast only, unacked");
await desk.call("POST", `/api/feed/${df[0].id}/ack`); await desk.call("POST", `/api/feed/${df[0].id}/ack`);
const sent = (await admin.call("GET", "/api/admin/broadcasts")).data;
const deskMsg = sent.find((b: any) => b.id === df[0].id);
ok(deskMsg.acks === 1 && deskMsg.recipients >= 1 && (await desk.call("GET", "/api/feed")).data[0].acked, `ack counted once (${deskMsg.acks} of ${deskMsg.recipients})`);
ok((await guest.call("POST", `/api/feed/${df[0].id}/ack`)).status >= 401, "guest cannot ack");
const urgent = sent.find((b: any) => b.body === "E2E: fireworks at 11:55");
await admin.call("POST", `/api/admin/broadcasts/${urgent.id}/retract`);
ok((await admin.call("POST", `/api/admin/broadcasts/${urgent.id}/retract`)).status === 409, "retract twice refused");
ok(!(await guest.call("GET", "/api/feed")).data.some((b: any) => b.id === urgent.id), "retracted broadcast gone from guest feed");

// --- guide and map ---
await admin.call("POST", "/api/admin/places", { name: "E2E Chai Stall", type: "food", location: "B2", hours: "9pm–1am" });
let g = (await guest.call("GET", "/api/guide")).data;
const chai = g.places.find((p: any) => p.name === "E2E Chai Stall");
ok(chai?.open === true && g.places.some((p: any) => p.type === "game" && String(p.id).startsWith("g")), "guide lists places and games");
ok((await admin.call("POST", "/api/admin/places", { name: "Bad", type: "casino" })).status === 400, "bad place type refused");
await admin.call("POST", `/api/admin/places/${chai.id}/open`, { open: false });
ok((await guest.call("GET", "/api/guide")).data.places.find((p: any) => p.id === chai.id).open === false, "place closed");
ok((await guest.call("POST", "/api/admin/places", { name: "Hack", type: "food" })).status >= 401, "guest cannot edit places");
ok((await admin.call("POST", "/api/admin/map", { data: Buffer.from("<svg onload=alert(1)>").toString("base64") })).status === 400, "non-image map refused");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const v0 = g.mapVersion;
ok((await admin.call("POST", "/api/admin/map", { data: png.toString("base64") })).status === 200, "PNG map uploaded");
g = (await guest.call("GET", "/api/guide")).data;
const m = await guest.call("GET", `/api/guide/map?v=${g.mapVersion}`);
ok(g.mapVersion === v0 + 1 && m.status === 200 && m.type === "image/png", "map served as PNG, version bumped");
ok((await new C().call("GET", "/api/guide/map")).status === 401, "map needs login");
await admin.call("POST", `/api/admin/places/${chai.id}/delete`);
ok(!(await guest.call("GET", "/api/guide")).data.places.some((p: any) => p.id === chai.id), "place deleted");

// --- cancelling: only while Received, always a full refund ---
{
  const w2 = await admin.call("POST", "/api/desk/walkin", { name: "E2E Canceller", mobile: `+1617${Math.floor(1e6 + Math.random() * 8e6)}`, approve: true });
  const g2 = new C(); await g2.call("POST", "/api/login", { secret: (await admin.call("POST", `/api/desk/checkin/${w2.data.id}`)).data.url.split("/l/")[1] });
  const item = (await g2.call("GET", "/api/menu")).data.items.find((i: any) => i.available);
  const start = (await g2.call("GET", "/api/me")).data.balance;
  const order = async () => (await g2.call("POST", "/api/orders", { key: `c${Math.random()}`, items: [{ id: item.id, qty: 1 }] })).data;
  const bal = async () => (await g2.call("GET", "/api/me")).data.balance;

  let o = await order();
  ok((await g2.call("POST", `/api/orders/${o.id}/cancel`)).status === 200 && await bal() === start, "cancel while Received refunds in full");
  ok((await g2.call("POST", `/api/orders/${o.id}/cancel`)).status === 409, "cancel twice refused");

  o = await order();
  ok((await guest.call("POST", `/api/orders/${o.id}/cancel`)).status === 409, "cannot cancel someone else's order");
  for (const [n, f] of ["received", "preparing", "ready"].entries()) {
    await admin.call("POST", `/api/kitchen/orders/${o.id}/advance`, { from: f });
    r = await g2.call("POST", `/api/orders/${o.id}/cancel`);
    ok(r.status === 409 && await bal() === start - item.price, `cancel refused after ${["accept", "Ready", "pickup"][n]} (${r.data.error})`);
  }
  ok((await admin.call("GET", "/api/admin/dashboard")).data.tokens.ok, "tokens still reconcile");
}

// --- rate limits: failures only, per IP ---
const bad = new C(); bad.ip = "203.0.113.9"; let last = 0;
for (let i = 0; i < 11; i++) last = (await bad.call("POST", "/api/staff/login", { username: deskName, password: "wrong" })).status;
ok(last === 429, `staff login locked after repeated failures (${last})`);
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
export {};
