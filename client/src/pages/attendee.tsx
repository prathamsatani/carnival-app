import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useRoute } from "wouter";
import { Home as HomeIcon, UtensilsCrossed, ReceiptText, History as HistoryIcon, Minus, Plus, Bell, QrCode, Map as MapIcon, Menu as MoreIcon, Megaphone, ChevronRight } from "lucide-react";
import { FeedAlerts, LatestAnnouncement } from "./broadcasts";
import QRCode from "qrcode";
import { api, useAction, orderNo, tokens } from "@/lib/api";
import { CARD } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn, randomUUID } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";

export const APP_NAME = "New Year Carnival";

type Me = { id: number; name: string; balance: number };
type Order = {
  id: number; number: number; status: string; total: number; reject_reason: string | null;
  created_at: string; items: { itemId: number; name: string; qty: number }[];
};
type MenuItem = { id: number; name: string; category: string; tags: string[]; price: number; available: boolean };

const OPEN = ["received", "preparing", "ready"];

// ---------- login landing ----------

export function LoginLanding() {
  const [, params] = useRoute("/l/:secret");
  const [error, setError] = useState("");
  useEffect(() => {
    api("POST", "/api/login", { secret: params!.secret }).then(
      // A full load, not a client-side go("/"): the router re-rendered before the new session reached it, so a phone
      // still holding a staff login was redirected to the staff home and then to /staff/login. It also drops that
      // login's live socket and cached data. replace keeps the secret out of history, the address bar and screenshots.
      () => location.replace("/"),
      (e) => setError(e.message));
  }, [params!.secret]);
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 pt-safe pb-safe">
      <p className="text-center font-[family-name:var(--font-display)] text-2xl font-semibold">{APP_NAME}</p>
      <div className={cn(CARD, "p-5 text-center")}>
        {error ? <>
          <h1 className="text-2xl font-semibold">That didn't work</h1>
          <p className="mt-2 text-sp-muted">{error}</p>
        </> : <p className="text-sp-muted" role="status">Logging you in…</p>}
      </div>
    </div>
  );
}

export function NotLoggedIn() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 pt-safe pb-safe">
      <p className="text-center font-[family-name:var(--font-display)] text-2xl font-semibold">{APP_NAME}</p>
      <div className={cn(CARD, "p-5 text-center")}>
        <h1 className="text-2xl font-semibold">Welcome to the party</h1>
        <p className="mt-2 text-sp-muted">Please visit the registration desk. They'll give you a QR code to scan with this phone.</p>
      </div>
      <Link href="/staff/login" className="mx-auto inline-flex min-h-11 items-center text-sm text-sp-muted underline">Staff login</Link>
    </div>
  );
}

// ---------- shell ----------

const NAV = [
  { href: "/", label: "Home", icon: HomeIcon },
  { href: "/menu", label: "Menu", icon: UtensilsCrossed },
  { href: "/play", label: "Play", icon: QrCode },
  { href: "/guide", label: "Guide", icon: MapIcon },
  { href: "/more", label: "More", icon: MoreIcon, also: ["/orders", "/history", "/news"] },
];

export function AttendeeShell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const orders = useQuery<Order[]>({ queryKey: ["/api/me/orders"] });
  const [ready, setReady] = useState<Order | null>(null);
  const seen = useRef<Map<number, string> | null>(null);
  const history = useQuery<Entry[]>({ queryKey: ["/api/me/history"] });
  const lastEntry = useRef<number | null>(null);

  // Each game charge or prize shows on the phone as it happens, so a wrong charge is noticed at the booth.
  useEffect(() => {
    if (!history.data) return;
    const prev = lastEntry.current;
    lastEntry.current = history.data[0]?.id ?? 0;
    if (prev === null) return;
    for (const e of history.data.filter((e) => e.id > prev && e.play_id).reverse())
      toast({ title: `${e.amount > 0 ? "+" : "−"}${tokens(Math.abs(e.amount))} · ${e.reason}` });
  }, [history.data]);

  // The phone buzzes and a full-screen alert shows when an order becomes Ready.
  useEffect(() => {
    if (!orders.data) return;
    const prev = seen.current;
    seen.current = new Map(orders.data.map((o) => [o.id, o.status]));
    if (!prev) return;
    const now = orders.data.find((o) => o.status === "ready" && prev.get(o.id) !== "ready");
    if (now) { setReady(now); navigator.vibrate?.([300, 150, 300, 150, 300]); }
  }, [orders.data]);

  return (
    <div className="min-h-dvh bg-background">
      <FeedAlerts staff={false} />
      <header className="sticky top-0 z-30 border-b border-sp-border bg-background/95 pt-safe backdrop-blur">
        <div className="mx-auto flex h-14 max-w-md items-center px-4">
          <span className="font-[family-name:var(--font-display)] text-lg font-semibold">{APP_NAME}</span>
        </div>
      </header>
      <main className="mx-auto max-w-md px-4 py-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-sp-border bg-card pb-safe">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {NAV.map(({ href, label, icon: Icon, also }) => {
            const active = href === "/" ? loc === "/" : [href, ...(also ?? [])].some((h) => loc.startsWith(h));
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium",
                    active ? "text-sp-accent" : "text-sp-muted")}>
                  <Icon aria-hidden className="size-5" />{label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {ready && (
        <div role="alertdialog" aria-labelledby="ready-title"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-sp-success px-6 text-center text-white">
          <Bell aria-hidden className="size-14" />
          <h2 id="ready-title" className="text-4xl font-semibold">Ready for pickup</h2>
          <p className="font-[family-name:var(--font-display)] text-6xl font-semibold tabular-nums">{orderNo(ready.number)}</p>
          <p className="text-lg">Show this number at the pickup counter.</p>
          <Button size="lg" variant="secondary" className="mt-4 min-w-48" onClick={() => setReady(null)}>OK</Button>
        </div>
      )}
    </div>
  );
}

// ---------- shared pieces ----------

function Balance({ value }: { value: number }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value !== prev.current) {
      setFlash(value > prev.current ? "up" : "down");
      prev.current = value;
      const t = setTimeout(() => setFlash(null), 900);
      return () => clearTimeout(t);
    }
  }, [value]);
  return (
    <div className="text-center">
      <p className={cn("font-[family-name:var(--font-display)] text-6xl font-semibold tabular-nums transition-colors duration-500",
        flash === "up" ? "text-sp-success" : flash === "down" ? "text-sp-accent" : "text-sp-text")}
        aria-live="polite">{value}</p>
      <p className="mt-1 text-sm font-medium text-sp-muted">tokens</p>
    </div>
  );
}

const STEPS = [
  { key: "received", label: "Received", color: "bg-sp-info" },
  { key: "preparing", label: "Preparing", color: "bg-sp-warning" },
  { key: "ready", label: "Ready", color: "bg-sp-success" },
  { key: "picked_up", label: "Picked up", color: "bg-sp-muted" },
];

function OrderProgress({ status }: { status: string }) {
  const at = STEPS.findIndex((s) => s.key === status);
  return (
    <div>
      <div className="grid grid-cols-4 gap-1" aria-hidden>
        {STEPS.map((s, i) => <div key={s.key} className={cn("h-2 rounded-full", i <= at ? STEPS[at].color : "bg-sp-inset")} />)}
      </div>
      <ol className="mt-2 grid grid-cols-4 gap-1 text-xs">
        {STEPS.map((s, i) => (
          <li key={s.key} className={cn(i === at ? "font-semibold text-sp-text" : "text-sp-muted")}
            aria-current={i === at ? "step" : undefined}>{s.label}</li>
        ))}
      </ol>
    </div>
  );
}

function OrderCard({ o }: { o: Order }) {
  const cancel = useAction(() => api("POST", `/api/orders/${o.id}/cancel`), { success: "Order cancelled. Your tokens are back." });
  const closed = !OPEN.includes(o.status) && o.status !== "picked_up";
  return (
    <section className={cn(CARD, "p-5")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-[family-name:var(--font-display)] text-3xl font-semibold tabular-nums">{orderNo(o.number)}</h2>
        <span className="text-sm text-sp-muted">{tokens(o.total)}</span>
      </div>
      <p className="mt-1 text-sm text-sp-text-secondary">{o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</p>
      <div className="mt-4">
        {closed
          ? <p className="rounded-md bg-sp-danger-subtle px-3 py-2 text-sm text-sp-danger">
              {o.status === "cancelled" ? "Cancelled" : `Not accepted: ${o.reject_reason}`}. Your tokens were returned.
            </p>
          : <OrderProgress status={o.status} />}
      </div>
      {o.status === "received" && ( // once the kitchen accepts, it can't be cancelled
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="mt-4 w-full" disabled={cancel.isPending}>
              {cancel.isPending ? "Cancelling…" : "Cancel order"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel order {orderNo(o.number)}?</AlertDialogTitle>
              <AlertDialogDescription>{tokens(o.total)} will go back to your balance.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep order</AlertDialogCancel>
              <AlertDialogAction onClick={() => cancel.mutate()}>Cancel order</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}

// ---------- pages ----------

export function Home() {
  const me = useQuery<Me>({ queryKey: ["/api/me"] });
  const orders = useQuery<Order[]>({ queryKey: ["/api/me/orders"] });
  const open = orders.data?.find((o) => OPEN.includes(o.status));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{me.data ? `Hi, ${me.data.name.split(" ")[0]}` : <Skeleton className="h-8 w-32" />}</h1>
      <section className={cn(CARD, "p-5")}>
        {me.data ? <Balance value={me.data.balance} /> : <Skeleton className="mx-auto h-20 w-32" />}
      </section>
      {open && <OrderCard o={open} />}
      <LatestAnnouncement />
      <div className="grid grid-cols-3 gap-3">
        <Button asChild size="lg"><Link href="/menu">Order food</Link></Button>
        <Button asChild size="lg" variant="outline"><Link href="/play">Play</Link></Button>
        <Button asChild size="lg" variant="outline"><Link href="/guide">Guide</Link></Button>
      </div>
    </div>
  );
}

export function Menu() {
  const [, go] = useLocation();
  const me = useQuery<Me>({ queryKey: ["/api/me"] });
  const menu = useQuery<{ items: MenuItem[]; paused: boolean }>({ queryKey: ["/api/menu"] });
  const [cart, setCart] = useState<Record<number, number>>({});
  const key = useRef(randomUUID()); // one key per cart: a double tap or retry places one order

  const items = menu.data?.items ?? [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && byId.get(+id)?.available);
  const total = lines.reduce((s, [id, q]) => s + byId.get(+id)!.price * q, 0);
  const count = lines.reduce((s, [, q]) => s + q, 0);
  const short = me.data ? total > me.data.balance : false;

  const place = useAction(
    () => api("POST", "/api/orders", { key: key.current, items: lines.map(([id, qty]) => ({ id: +id, qty })) }),
    { success: "Order placed", onDone: () => { setCart({}); key.current = randomUUID(); go("/orders"); } });

  const set = (id: number, d: number) => {
    setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(10, (c[id] ?? 0) + d)) }));
    key.current = randomUUID(); // a changed cart is a new order
  };

  const categories = [...new Set(items.map((i) => i.category))];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Menu</h1>
        {me.data && <span className="text-sm text-sp-muted tabular-nums">You have {tokens(me.data.balance)}</span>}
      </div>
      {menu.data?.paused && (
        <p className="rounded-md bg-sp-warning-subtle px-3 py-2 text-sm text-sp-warning">
          The kitchen has paused ordering for a moment. Please check back soon.
        </p>
      )}
      {menu.isLoading && <Skeleton className="h-40 w-full" />}
      {categories.map((cat) => (
        <section key={cat} className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{cat}</h2>
          <ul className={cn(CARD, "divide-y divide-sp-border")}>
            {items.filter((i) => i.category === cat).map((i) => {
              const q = cart[i.id] ?? 0;
              return (
                <li key={i.id} className={cn("flex items-center gap-3 p-4", !i.available && "opacity-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.name}</p>
                    <p className="text-sm text-sp-muted tabular-nums">
                      {tokens(i.price)}{!i.available && " · Sold out"}
                    </p>
                    {i.tags.length > 0 && (
                      <p className="mt-1 flex flex-wrap gap-1">
                        {i.tags.map((t) => <span key={t} className="rounded-sm bg-sp-subtle px-1.5 py-0.5 text-xs text-sp-text-secondary">{t}</span>)}
                      </p>
                    )}
                  </div>
                  {i.available && (q === 0
                    ? <Button variant="outline" onClick={() => set(i.id, 1)} aria-label={`Add ${i.name}`}>Add</Button>
                    : <div className="flex items-center gap-1">
                        <Button size="icon" variant="outline" onClick={() => set(i.id, -1)} aria-label={`One less ${i.name}`}><Minus /></Button>
                        <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">{q}</span>
                        <Button size="icon" variant="outline" onClick={() => set(i.id, 1)} aria-label={`One more ${i.name}`}><Plus /></Button>
                      </div>)}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {count > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-sp-border bg-card px-4 py-3">
          <div className="mx-auto max-w-md">
            {short && <p className="mb-2 text-sm text-sp-danger">You need {tokens(total - me.data!.balance)} more.</p>}
            <Button size="lg" className="w-full" disabled={place.isPending || short || menu.data?.paused}
              onClick={() => place.mutate()}>
              {place.isPending ? "Placing order…" : `Place order · ${count} ${count === 1 ? "item" : "items"} · ${tokens(total)}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Orders() {
  const orders = useQuery<Order[]>({ queryKey: ["/api/me/orders"] });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Your orders</h1>
      {orders.isLoading && <Skeleton className="h-40 w-full" />}
      {orders.data?.length === 0 && (
        <div className={cn(CARD, "p-5 text-center")}>
          <p className="text-sp-muted">No orders yet.</p>
          <Button asChild className="mt-4"><Link href="/menu">See the menu</Link></Button>
        </div>
      )}
      {orders.data?.map((o) => <OrderCard key={o.id} o={o} />)}
    </div>
  );
}

const LABEL: Record<string, string> = {
  ticket_grant: "Ticket", early_bird_bonus: "Early bird bonus", food_order: "Food order", refund: "Refund",
  adjustment: "Correction", game_entry: "Game", game_award: "Prize",
};

type Entry = { id: number; type: string; amount: number; reason: string | null; created_at: string; order_number: number | null; play_id: number | null };

function entryTitle(e: Entry) {
  if (e.order_number) return `${e.type === "refund" ? "Refund" : "Food order"} ${orderNo(e.order_number)}`;
  if (e.type === "game_entry") return `Played ${e.reason}`;
  if (e.type === "game_award") return `Prize: ${e.reason}`;
  if (e.type === "refund") return e.amount < 0 ? "Correction" : "Refund";
  return LABEL[e.type] ?? e.type;
}

export function History() {
  const h = useQuery<Entry[]>({ queryKey: ["/api/me/history"] });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">History</h1>
      {h.isLoading && <Skeleton className="h-40 w-full" />}
      {h.data && (
        <ul className={cn(CARD, "divide-y divide-sp-border")}>
          {h.data.length === 0 && <li className="p-5 text-center text-sp-muted">Nothing yet.</li>}
          {h.data.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="font-medium">{entryTitle(e)}</p>
                <p className="text-sm text-sp-muted">
                  {new Date(e.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  {(e.type === "adjustment" || (e.type === "refund" && e.play_id)) && e.reason ? ` · ${e.reason}` : ""}
                </p>
              </div>
              <span className={cn("font-semibold tabular-nums", e.amount > 0 ? "text-sp-success" : "text-sp-text")}>
                {e.amount > 0 ? "+" : "−"}{Math.abs(e.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Play() {
  const q = useQuery<{ qr: string; code: string; refreshMs: number }>({
    queryKey: ["/api/me/player-code"], staleTime: 0, refetchInterval: 30_000, refetchOnWindowFocus: true,
  });
  const [img, setImg] = useState("");
  useEffect(() => {
    if (q.data) QRCode.toDataURL(q.data.qr, { width: 560, margin: 2, errorCorrectionLevel: "M" }).then(setImg);
  }, [q.data?.qr]);

  // Keep the screen awake while the code is shown (Wake Lock API, where supported).
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const get = () => { if (document.visibilityState === "visible") (navigator as any).wakeLock?.request("screen").then((l: any) => { lock = l; }, () => {}); };
    get();
    document.addEventListener("visibilitychange", get);
    return () => { document.removeEventListener("visibilitychange", get); lock?.release(); };
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Play</h1>
      <section className={cn(CARD, "flex flex-col items-center gap-4 bg-white p-5")}>
        {img
          ? <img src={img} alt="Your player QR code" className="aspect-square w-full max-w-[320px] min-w-60 bg-white [image-rendering:pixelated]" />
          : <Skeleton className="aspect-square w-full max-w-[320px]" />}
        <p className="font-mono text-4xl font-semibold tracking-[0.3em] text-black" aria-label={q.data ? `Player code ${q.data.code.split("").join(" ")}` : undefined}>
          {q.data?.code ?? "·····"}
        </p>
      </section>
      <p className="text-center text-sm text-sp-muted">
        Show this at a game booth. The game manager scans it to start your play. It changes every 30 seconds, so a photo of it won't work later.
      </p>
    </div>
  );
}

export function More() {
  const links = [
    { href: "/orders", label: "Your orders", icon: ReceiptText },
    { href: "/history", label: "History", icon: HistoryIcon },
    { href: "/news", label: "Announcements", icon: Megaphone },
  ];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">More</h1>
      <ul className={cn(CARD, "divide-y divide-sp-border")}>
        {links.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-14 items-center gap-3 px-4 font-medium">
              <Icon aria-hidden className="size-5 text-sp-muted" /><span className="flex-1">{label}</span><ChevronRight aria-hidden className="size-5 text-sp-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
