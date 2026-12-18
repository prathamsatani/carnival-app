import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Megaphone, X } from "lucide-react";
import { api, useAction } from "@/lib/api";
import { CARD, Pager, Section, pageOf, usePage } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export type FeedItem = { id: number; priority: "normal" | "urgent"; body: string; created_at: string; role?: string | null; acked?: boolean };

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const ROLE_LABEL: Record<string, string> = { desk: "Desk", kitchen: "Kitchen", game_manager: "Game managers" };

function alarm() {
  navigator.vibrate?.([400, 150, 400, 150, 400]);
  try {
    const ctx = new AudioContext();
    [0, 0.35].forEach((at) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 660; g.gain.value = 0.25;
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.25);
    });
  } catch { /* no audio before the first tap */ }
}

const DISMISSED = "party.dismissed";
const dismissedIds = (): number[] => { try { return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]"); } catch { return []; } };

/**
 * Sits in every shell. New messages ring (urgent) or pop a toast (normal); a retracted one is announced.
 * Attendees get a full-width banner for urgent messages until dismissed. Staff get a banner for the newest
 * message they haven't acknowledged, with a Got it button.
 */
export function FeedAlerts({ staff }: { staff: boolean }) {
  const feed = useQuery<FeedItem[]>({ queryKey: ["/api/feed"] });
  const seen = useRef<Set<number> | null>(null);
  const [dismissed, setDismissed] = useState(dismissedIds);
  const ack = useAction((id: number) => api("POST", `/api/feed/${id}/ack`));

  useEffect(() => {
    if (!feed.data) return;
    const now = new Set(feed.data.map((m) => m.id));
    const prev = seen.current;
    seen.current = now;
    if (!prev) return;
    const fresh = feed.data.filter((m) => !prev.has(m.id));
    if (fresh.some((m) => m.priority === "urgent")) alarm();
    for (const m of fresh.filter((m) => m.priority === "normal"))
      toast({ title: staff ? "New staff message" : "New announcement", description: m.body });
    if ([...prev].some((id) => !now.has(id)))
      toast({ title: staff ? "A staff message was retracted" : "An announcement was withdrawn" });
  }, [feed.data, staff]);

  const banner = staff
    ? feed.data?.find((m) => !m.acked)
    : feed.data?.find((m) => m.priority === "urgent" && !dismissed.includes(m.id));
  if (!banner) return null;
  const urgent = banner.priority === "urgent";
  const dismiss = () => {
    const next = [...dismissed, banner.id].slice(-50);
    localStorage.setItem(DISMISSED, JSON.stringify(next));
    setDismissed(next);
  };
  return (
    <div role={urgent ? "alert" : "status"}
      className={cn("sticky top-0 z-40 border-b pt-safe", urgent ? "border-sp-danger/30 bg-sp-danger-subtle text-sp-danger" : "border-sp-border bg-sp-info-subtle text-sp-info")}>
      <div className="mx-auto flex max-w-[1440px] items-start gap-3 px-4 py-3">
        {urgent ? <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" /> : <Megaphone aria-hidden className="mt-0.5 size-5 shrink-0" />}
        <p className="flex-1 text-base font-medium">{banner.body}</p>
        {staff
          ? <Button size="sm" variant="outline" className="shrink-0 bg-white" disabled={ack.isPending} onClick={() => ack.mutate(banner.id)}>Got it</Button>
          : <Button size="icon" variant="ghost" className="shrink-0" aria-label="Dismiss" onClick={dismiss}><X /></Button>}
      </div>
    </div>
  );
}

function FeedList({ staff }: { staff: boolean }) {
  const feed = useQuery<FeedItem[]>({ queryKey: ["/api/feed"] });
  const ack = useAction((id: number) => api("POST", `/api/feed/${id}/ack`));
  if (feed.isLoading) return <Skeleton className="h-32 w-full" />;
  if (!feed.data?.length) return <p className={cn(CARD, "p-5 text-sp-muted")}>{staff ? "No messages yet." : "No announcements yet."}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {feed.data.map((m) => (
        <li key={m.id} className={cn(CARD, "p-5", m.priority === "urgent" && "border-sp-danger/40")}>
          <div className="mb-1 flex items-center gap-2 text-sm text-sp-muted">
            {m.priority === "urgent" && <span className="rounded-md bg-sp-danger-subtle px-2 py-0.5 font-medium text-sp-danger">Urgent</span>}
            {staff && <span>{m.role ? ROLE_LABEL[m.role] : "All staff"}</span>}
            <span>{time(m.created_at)}</span>
          </div>
          <p className="text-base">{m.body}</p>
          {staff && (m.acked
            ? <p className="mt-3 text-sm text-sp-success">You acknowledged this</p>
            : <Button className="mt-3" disabled={ack.isPending} onClick={() => ack.mutate(m.id)}>Got it</Button>)}
        </li>
      ))}
    </ul>
  );
}

export function Announcements() {
  return <div className="flex flex-col gap-4"><h1 className="text-2xl font-semibold">Announcements</h1><FeedList staff={false} /></div>;
}

export function StaffMessages() {
  return <div className="mx-auto flex max-w-2xl flex-col gap-4"><h1 className="text-2xl font-semibold">Messages</h1><FeedList staff /></div>;
}

/** The newest announcement, for the attendee Home screen. */
export function LatestAnnouncement() {
  const feed = useQuery<FeedItem[]>({ queryKey: ["/api/feed"] });
  const m = feed.data?.[0];
  if (!m) return null;
  return (
    <section className={cn(CARD, "flex gap-3 p-5")}>
      <Megaphone aria-hidden className="mt-0.5 size-5 shrink-0 text-sp-accent" />
      <div><p className="text-sm text-sp-muted">Announcement · {time(m.created_at)}</p><p className="text-base">{m.body}</p></div>
    </section>
  );
}

// ---------- admin: send and track ----------

type Sent = FeedItem & { audience: string; sender: string; acks: number; recipients: number | null; retracted_at: string | null };
const TARGETS = [
  { value: "attendees", label: "Every attendee" }, { value: "staff", label: "All staff" },
  { value: "staff:desk", label: "Desk" }, { value: "staff:kitchen", label: "Kitchen" }, { value: "staff:game_manager", label: "Game managers" },
];

export function AdminBroadcasts() {
  const sent = useQuery<Sent[]>({ queryKey: ["/api/admin/broadcasts"] });
  const [target, setTarget] = useState("attendees");
  const [urgent, setUrgent] = useState(false);
  const [body, setBody] = useState("");
  const [audience, role] = target.split(":");
  const send = useAction(() => api("POST", "/api/admin/broadcasts", { audience, role: role ?? null, priority: urgent ? "urgent" : "normal", body }), {
    success: "Sent", onDone: () => { setBody(""); setUrgent(false); },
  });
  const retract = useAction((id: number) => api("POST", `/api/admin/broadcasts/${id}/retract`), { success: "Retracted" });
  const who = TARGETS.find((t) => t.value === target)!.label;
  const [page, setPage] = usePage("");
  const shown = pageOf(sent.data ?? [], page);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[420px_1fr]">
      <Section title="Send a message" description="Sent right away. It can't be edited: retract it and send a new one.">
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Goes to</legend>
            <div className="flex flex-wrap gap-2">
              {TARGETS.map((t) => (
                <button key={t.value} type="button" onClick={() => setTarget(t.value)} aria-pressed={target === t.value}
                  className={cn("min-h-11 rounded-full border px-4 text-sm font-medium",
                    target === t.value ? "border-sp-accent bg-sp-accent-subtle text-sp-accent" : "border-sp-border bg-white text-sp-text-secondary")}>
                  {t.label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Message
            <Textarea value={body} maxLength={280} rows={4} onChange={(e) => setBody(e.target.value)} className="text-base" required />
            <span className={cn("text-right font-normal", body.length > 260 ? "text-sp-warning" : "text-sp-muted")}>{body.length} / 280</span>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-sp-accent" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
            <span><span className="font-medium">Urgent</span>: sound, vibration and a banner that stays. For safety or change of plan.</span>
          </label>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="lg" disabled={!body.trim() || send.isPending}>{send.isPending ? "Sending…" : `Send to ${who.toLowerCase()}`}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Send {urgent ? "an urgent " : "a "}message to {who.toLowerCase()}?</AlertDialogTitle>
                <AlertDialogDescription>"{body.trim()}"</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep editing</AlertDialogCancel>
                <AlertDialogAction onClick={() => send.mutate()}>Send now</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </form>
      </Section>
      <Section title="Sent" bodyClass="p-0">
        <ul className="divide-y divide-sp-border">
          {sent.data?.length === 0 && <li className="p-5 text-sp-muted">Nothing sent yet.</li>}
          {shown.rows.map((m) => (
            <li key={m.id} className={cn("flex flex-wrap items-start gap-3 p-5", m.retracted_at && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-sp-muted">
                  {m.audience === "attendees" ? "Every attendee" : m.role ? ROLE_LABEL[m.role] : "All staff"} · {time(m.created_at)} · {m.sender}
                  {m.priority === "urgent" && <span className="ml-2 rounded-md bg-sp-danger-subtle px-2 py-0.5 font-medium text-sp-danger">Urgent</span>}
                </p>
                <p className={cn("text-base", m.retracted_at && "line-through")}>{m.body}</p>
                {m.audience === "staff" && <p className="mt-1 text-sm tabular-nums text-sp-text-secondary">{m.acks} of {m.recipients} acknowledged</p>}
                {m.retracted_at && <p className="mt-1 text-sm text-sp-muted">Retracted at {time(m.retracted_at)}</p>}
              </div>
              {!m.retracted_at && (
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button variant="outline" size="sm">Retract</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Retract this message?</AlertDialogTitle>
                      <AlertDialogDescription>It disappears from every feed and a notice goes out that it was withdrawn.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <AlertDialogAction onClick={() => retract.mutate(m.id)}>Retract</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </li>
          ))}
        </ul>
        <Pager page={shown.page} total={sent.data?.length ?? 0} onPage={setPage} className="border-t border-sp-border px-5" />
      </Section>
    </div>
  );
}
