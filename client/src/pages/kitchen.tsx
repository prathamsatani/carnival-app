import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, useAction, orderNo, tokens } from "@/lib/api";
import { CARD, Section } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn, showForm } from "@/lib/utils";

type KOrder = {
  id: number; number: number; status: "received" | "preparing" | "ready"; total: number; name: string;
  created_at: string; items: { itemId: number; name: string; qty: number }[];
};

const NEXT_LABEL = { received: "Start preparing", preparing: "Mark ready", ready: "Picked up" } as const;
const STATUS = {
  received: { label: "Received", cls: "bg-sp-info-subtle text-sp-info" },
  preparing: { label: "Preparing", cls: "bg-sp-warning-subtle text-sp-warning" },
  ready: { label: "Ready", cls: "bg-sp-success-subtle text-sp-success" },
};

function beep() {
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.2;
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
  } catch { /* no audio until the page has been tapped once */ }
}

const minutesAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - +new Date(iso)) / 60_000));

function OrderTicket({ o, highlight }: { o: KOrder; highlight: boolean }) {
  const advance = useAction(() => api("POST", `/api/kitchen/orders/${o.id}/advance`, { from: o.status }));
  const [reason, setReason] = useState("");
  const reject = useAction(() => api("POST", `/api/kitchen/orders/${o.id}/reject`, { reason }), { success: `Order ${orderNo(o.number)} rejected and refunded` });
  return (
    <li className={cn(CARD, "flex flex-col gap-3 p-5 transition-shadow", highlight && "ring-2 ring-sp-accent")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-[family-name:var(--font-display)] text-2xl font-semibold tabular-nums">{orderNo(o.number)}</span>
        <span className={cn("rounded-md px-2 py-0.5 text-sm font-medium", STATUS[o.status].cls)}>{STATUS[o.status].label}</span>
      </div>
      <p className="text-sm text-sp-text-secondary">{o.name} · {minutesAgo(o.created_at)} min ago</p>
      <ul className="text-base">
        {o.items.map((i) => <li key={i.itemId}><span className="font-semibold tabular-nums">{i.qty} ×</span> {i.name}</li>)}
      </ul>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button className="min-w-36 flex-1" size="lg" disabled={advance.isPending} onClick={() => advance.mutate()}>
          {advance.isPending ? "Saving…" : NEXT_LABEL[o.status]}
        </Button>
        {o.status !== "ready" && (
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="outline" size="lg" className="flex-1">Reject</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reject order {orderNo(o.number)}?</AlertDialogTitle>
                <AlertDialogDescription>
                  {o.name} gets {o.total} tokens back and sees your reason. The items go back into stock.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <Input aria-label="Reason" placeholder="Reason, e.g. Out of samosas" value={reason} onChange={(e) => setReason(e.target.value)} />
              <AlertDialogFooter>
                <AlertDialogCancel>Keep order</AlertDialogCancel>
                <AlertDialogAction disabled={!reason.trim()} onClick={() => reject.mutate()}>Reject and refund</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </li>
  );
}

export function KitchenQueue() {
  const q = useQuery<KOrder[]>({ queryKey: ["/api/kitchen/orders"] });
  const menu = useQuery<{ paused: boolean }>({ queryKey: ["/api/kitchen/menu"] });
  const pause = useAction((paused: boolean) => api("POST", "/api/kitchen/pause", { paused }));
  const [picked, setPicked] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  // A sound when a new order arrives.
  const lastMax = useRef<number | null>(null);
  useEffect(() => {
    if (!q.data) return;
    const max = Math.max(0, ...q.data.map((o) => o.id));
    if (lastMax.current !== null && max > lastMax.current) beep();
    lastMax.current = max;
  }, [q.data]);

  const orders = q.data ?? [];
  const batch = new Map<number, { name: string; received: number; preparing: number }>();
  for (const o of orders) if (o.status !== "ready") for (const i of o.items) {
    const b = batch.get(i.itemId) ?? { name: i.name, received: 0, preparing: 0 };
    b[o.status] += i.qty;
    batch.set(i.itemId, b);
  }
  const rows = [...batch].sort((a, b) => (b[1].received + b[1].preparing) - (a[1].received + a[1].preparing));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Order queue</h1>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          Pause all ordering
          <Switch checked={!!menu.data?.paused} disabled={pause.isPending} onCheckedChange={(v) => pause.mutate(v)} />
        </label>
      </div>
      {menu.data?.paused && <p className="rounded-md bg-sp-warning-subtle px-3 py-2 text-sm text-sp-warning">Ordering is paused. Guests can't place new orders.</p>}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <div>
          {q.isLoading && <Skeleton className="h-48 w-full" />}
          {q.data && orders.length === 0 && <p className={cn(CARD, "p-5 text-sp-muted")}>No open orders.</p>}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {orders.map((o) => <OrderTicket key={o.id} o={o} highlight={picked !== null && o.items.some((i) => i.itemId === picked)} />)}
          </ul>
        </div>
        <Section title="Batch counts" description="Tap an item to highlight its orders." bodyClass="p-0" className="lg:sticky lg:top-4">
          <table className="w-full text-sm">
            <thead className="text-left text-sp-muted">
              <tr><th className="px-5 py-2 font-medium">Item</th><th className="px-2 py-2 text-right font-medium">Received</th>
                <th className="px-2 py-2 text-right font-medium">Preparing</th><th className="px-5 py-2 text-right font-medium">Total</th></tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={4} className="px-5 py-4 text-sp-muted">Nothing waiting.</td></tr>}
              {rows.map(([id, b]) => (
                <tr key={id} className={cn("border-t border-sp-border", picked === id && "bg-sp-accent-subtle")}>
                  <td className="px-2 py-1">
                    <button type="button" onClick={() => setPicked(picked === id ? null : id)} aria-pressed={picked === id}
                      className="min-h-11 w-full rounded-md px-3 text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sp-border-focus">
                      {b.name}
                    </button>
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">{b.received}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{b.preparing}</td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums">{b.received + b.preparing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </div>
  );
}

// ---------- menu management ----------

type Item = { id: number; name: string; category: string; tags: string[]; price: number; stock: number | null; sold_out: boolean; active: boolean };
const EMPTY = { id: 0, name: "", category: "", tags: "", price: "", stock: "", active: true, sold_out: false };

export function KitchenMenu() {
  const menu = useQuery<{ items: Item[] }>({ queryKey: ["/api/kitchen/menu"] });
  const [f, setF] = useState(EMPTY);
  const save = useAction(() => api("POST", "/api/kitchen/menu", {
    id: f.id || undefined, name: f.name, category: f.category, price: Number(f.price),
    stock: f.stock === "" ? null : Number(f.stock), active: f.active, sold_out: f.sold_out,
    tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
  }), { success: f.id ? "Item saved" : "Item added", onDone: () => setF(EMPTY) });
  const soldOut = useAction((v: { id: number; soldOut: boolean }) => api("POST", `/api/kitchen/menu/${v.id}/sold-out`, { soldOut: v.soldOut }));
  const edit = (i: Item) => setF({ id: i.id, name: i.name, category: i.category, tags: i.tags.join(", "),
    price: String(i.price), stock: i.stock === null ? "" : String(i.stock), active: i.active, sold_out: i.sold_out });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const field = (k: keyof typeof EMPTY) => ({ value: f[k] as string, onChange: (e: any) => setF({ ...f, [k]: e.target.value }) });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
      <Section title="Menu" bodyClass="p-0" className="min-w-0">
        <ul className="divide-y divide-sp-border md:hidden">
          {menu.data?.items.map((i) => (
            <li key={i.id} className={cn("flex items-center gap-3 px-5 py-3 text-sm", !i.active && "text-sp-muted")}>
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{i.name}{!i.active && " (hidden)"}</p>
                <p className="text-sp-muted">{i.category}{i.tags.length ? ` · ${i.tags.join(", ")}` : ""}</p>
                <p className="tabular-nums">{tokens(i.price)} · {i.stock === null ? "No stock limit" : i.stock === 0 ? "None left" : `${i.stock} left`}</p>
              </div>
              <label className="flex min-h-11 shrink-0 flex-col items-center justify-center text-xs text-sp-muted">Sold out
                <Switch aria-label={`${i.name} sold out`} checked={i.sold_out} onCheckedChange={(v) => soldOut.mutate({ id: i.id, soldOut: v })} />
              </label>
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => { edit(i); showForm("menu-form"); }}>Edit</Button>
            </li>
          ))}
        </ul>
        <table className="hidden w-full text-sm md:table">
          <thead className="text-left text-sp-muted">
            <tr><th className="px-5 py-2 font-medium">Item</th><th className="px-2 py-2 font-medium">Price</th>
              <th className="px-2 py-2 font-medium">Stock</th><th className="px-2 py-2 font-medium">Sold out</th><th className="px-5 py-2" /></tr>
          </thead>
          <tbody>
            {menu.data?.items.map((i) => (
              <tr key={i.id} className={cn("border-t border-sp-border", !i.active && "text-sp-muted")}>
                <td className="px-5 py-3"><p className="font-medium">{i.name}{!i.active && " (hidden)"}</p>
                  <p className="text-sp-muted">{i.category}{i.tags.length ? ` · ${i.tags.join(", ")}` : ""}</p></td>
                <td className="px-2 py-3 tabular-nums">{i.price}</td>
                <td className="px-2 py-3 tabular-nums">{i.stock ?? "No limit"}{i.stock === 0 && " (sold out)"}</td>
                <td className="px-2 py-3"><Switch aria-label={`${i.name} sold out`} checked={i.sold_out}
                  onCheckedChange={(v) => soldOut.mutate({ id: i.id, soldOut: v })} /></td>
                <td className="px-5 py-3 text-right"><Button variant="outline" size="sm" onClick={() => { edit(i); showForm("menu-form"); }}>Edit</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title={f.id ? "Edit item" : "Add item"}>
        <form id="menu-form" className="flex scroll-mt-4 flex-col gap-4" onSubmit={submit}>
          <div className="flex flex-col gap-1.5"><Label htmlFor="mn">Name</Label><Input id="mn" required {...field("name")} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="mc">Category</Label><Input id="mc" required placeholder="Snacks" {...field("category")} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="mt">Tags</Label><Input id="mt" placeholder="Vegetarian, Contains nuts" {...field("tags")} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="mp">Price (tokens)</Label><Input id="mp" required type="number" min={1} inputMode="numeric" {...field("price")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="ms">Stock</Label><Input id="ms" type="number" min={0} inputMode="numeric" placeholder="No limit" {...field("stock")} /></div>
          </div>
          <label className="flex min-h-11 items-center justify-between text-sm font-medium">Show on menu
            <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} /></label>
          <div className="flex gap-2 max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-sp-border max-md:bg-white max-md:px-5 max-md:py-3">
            {f.id > 0 && <Button type="button" variant="outline" onClick={() => setF(EMPTY)}>Cancel</Button>}
            <Button type="submit" className="flex-1" disabled={save.isPending}>{save.isPending ? "Saving…" : f.id ? "Save item" : "Add item"}</Button>
          </div>
        </form>
      </Section>
    </div>
  );
}
