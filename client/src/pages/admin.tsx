import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, useAction, tokens } from "@/lib/api";
import { Section } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn, randomUUID } from "@/lib/utils";
import { Link, Redirect, useLocation, useRoute, useSearch } from "wouter";
import { AlertTriangle } from "lucide-react";
import { CARD, PAGE_SIZE as PAGE, Pager, pageOf, usePage } from "@/components/Section";
import { ADMIN_TABS, adminTabOn, useDebounced } from "./staff";
import { AdminGames } from "./games";
import { AdminPlaces } from "./guide";
import { AdminBroadcasts } from "./broadcasts";
import { orderNo } from "@/lib/api";

const ROLES = [["admin", "Admin"], ["desk", "Desk"], ["kitchen", "Kitchen"], ["game_manager", "Game manager"]] as const;

/** Desktop only: on phones the same tabs are the bottom bar (StaffShell). */
function AdminNav() {
  const [loc] = useLocation();
  return (
    <nav aria-label="Admin" className="mb-6 hidden gap-1 border-b border-sp-border md:flex print:hidden">
      {ADMIN_TABS.map(({ href, label }) => {
        const on = adminTabOn(loc, href);
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium",
              on ? "border-sp-accent text-sp-accent" : "border-transparent text-sp-text-secondary hover:text-sp-text")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

type Sections = readonly (readonly [slug: string, label: string, page: () => React.ReactNode])[];

/**
 * A tab with several sections: one section at a time, picked from a left sidebar (a native select on phones),
 * each at its own URL (/admin/setup/games) so it can be linked and survives a reload.
 */
function SectionedTab({ base, label, sections }: { base: string; label: string; sections: Sections }) {
  const [, params] = useRoute<{ section?: string }>(`${base}/:section?`);
  const [, go] = useLocation();
  const known = sections.some(([s]) => s === params?.section);
  // The bare tab (or a mistyped section) shows the first section and moves the URL there. It renders the same tree
  // as a real section, so clicking the tab from inside it doesn't unmount the sections and lose their state.
  const slug = known ? params!.section! : sections[0][0];
  return (
    <>
      <AdminNav />
      <label className="mb-4 flex flex-col gap-1.5 text-sm font-medium md:hidden print:hidden">{label}
        <select value={slug} onChange={(e) => go(`${base}/${e.target.value}`)}
          className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-base">
          {sections.map(([s, l]) => <option key={s} value={s}>{l}</option>)}
        </select>
      </label>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav aria-label={`${label} sections`} className="hidden md:sticky md:top-6 md:flex md:w-52 md:shrink-0 md:flex-col md:gap-1 print:hidden">
          {sections.map(([s, l]) => (
            <Link key={s} href={`${base}/${s}`} aria-current={s === slug ? "page" : undefined}
              className={cn("inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium",
                s === slug ? "bg-sp-accent-subtle text-sp-accent" : "text-sp-text-secondary hover:bg-sp-subtle hover:text-sp-text")}>
              {l}
            </Link>
          ))}
        </nav>
        {/* Every section stays mounted and only the current one shows, so an unconfirmed import or a half-filled
            form survives a look at another section. */}
        {sections.map(([s, , Page]) => <div key={s} className={cn("min-w-0 flex-1", s !== slug && "hidden")}><Page /></div>)}
      </div>
      {!known && <Redirect to={`${base}/${slug}`} replace />}
    </>
  );
}

const PEOPLE: Sections = [["attendees", "Attendees", Attendees], ["import", "Approved list import", ApprovedImport]];
const SETUP: Sections = [
  ["settings", "Event settings", SettingsForm], ["staff", "Staff accounts", StaffAccounts],
  ["games", "Games", AdminGames], ["places", "Guide and map", AdminPlaces],
];

export const AdminDashboardPage = () => <><AdminNav /><Dashboard /></>;
export const AdminPeoplePage = () => <SectionedTab base="/admin/people" label="People" sections={PEOPLE} />;
export const AdminLedgerPage = () => <><AdminNav /><Ledger /></>;
export const AdminBroadcastsPage = () => <><AdminNav /><AdminBroadcasts /></>;
export const AdminSetupPage = () => <SectionedTab base="/admin/setup" label="Setup" sections={SETUP} />;

// ---------- settings + sync ----------

/** `datetime-local` wants local time without a zone; the server stores an exact instant. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function SettingsForm() {
  const s = useQuery<any>({ queryKey: ["/api/admin/settings"] });
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (s.data && !f) setF({ ...s.data, early_bird_cutoff: toLocalInput(s.data.early_bird_cutoff) }); }, [s.data, f]);
  const save = useAction(() => api("POST", "/api/admin/settings", {
    ...f, base_amount: Number(f.base_amount), early_bird_bonus: Number(f.early_bird_bonus),
    open_order_limit: Number(f.open_order_limit),
    early_bird_cutoff: f.early_bird_cutoff ? new Date(f.early_bird_cutoff).toISOString() : null,
  }), { success: "Settings saved" });
  const sync = useAction(() => api("POST", "/api/admin/sync"), { success: "Sync finished" });
  if (!f) return <Section title="Settings"><p className="text-sp-muted">Loading…</p></Section>;
  const num = (k: string) => ({ value: f[k], onChange: (e: any) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Section title="Settings" description="Token changes apply only to check-ins from now on.">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
          <span>Require approval<span className="block font-normal text-sp-muted">Only approved people can be checked in.</span></span>
          <Switch checked={f.require_approval} onCheckedChange={(v) => setF({ ...f, require_approval: v })} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5"><Label htmlFor="ba">Base tokens</Label><Input id="ba" type="number" min={0} {...num("base_amount")} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="eb">Early-bird bonus</Label><Input id="eb" type="number" min={0} {...num("early_bird_bonus")} /></div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ec">Early-bird cutoff ({Intl.DateTimeFormat().resolvedOptions().timeZone})</Label>
          <Input id="ec" type="datetime-local" {...num("early_bird_cutoff")} />
        </div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="ol">Open orders per person</Label><Input id="ol" type="number" min={1} max={10} {...num("open_order_limit")} /></div>
        <div className="flex flex-col max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-sp-border max-md:bg-white max-md:px-5 max-md:py-3">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Button>
        </div>
      </form>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-sp-border pt-4 text-sm">
        <p className="text-sp-muted">
          Sparsh sync: {s.data.last_sync_at ? `last ${new Date(s.data.last_sync_at).toLocaleTimeString()}` : "not yet"}
          {s.data.last_sync_error && <span className="block text-sp-danger">{s.data.last_sync_error}</span>}
        </p>
        <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? "Syncing…" : "Sync now"}</Button>
      </div>
    </Section>
  );
}

// ---------- staff ----------

type StaffAccount = { id: number; username: string; name: string; roles: string[]; active: boolean };

function StaffRow({ s, self, onChange }: { s: StaffAccount; self: boolean; onChange: () => void }) {
  const [pw, setPw] = useState<string | null>(null);
  const setActive = useAction((active: boolean) => api("POST", `/api/admin/staff/${s.id}/active`, { active }), {
    success: s.active ? `${s.name} deactivated` : `${s.name} reactivated`, onDone: onChange,
  });
  const reset = useAction(() => api("POST", `/api/admin/staff/${s.id}/password`, { password: pw }), {
    success: `New password set for ${s.name}`, onDone: () => setPw(null),
  });
  return (
    <li className={cn("flex items-center justify-between gap-3 py-2", !s.active && "text-sp-muted")}>
      <div className="min-w-0">
        <p className="font-medium">{s.name} <span className="font-normal text-sp-muted">({s.username})</span></p>
        <p className="text-sp-muted">{s.roles.map((r) => ROLES.find((x) => x[0] === r)?.[1]).join(", ")}{!s.active && " · Deactivated"}</p>
      </div>
      <span className="flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" className="min-h-11 md:min-h-8" onClick={() => setPw("")}>New password</Button>
        {!s.active ? (
          <Button size="sm" variant="outline" className="min-h-11 md:min-h-8" disabled={setActive.isPending} onClick={() => setActive.mutate(true)}>Reactivate</Button>
        ) : !self && (
          <AlertDialog>
            <AlertDialogTrigger asChild><Button size="sm" variant="ghost" className="min-h-11 md:min-h-8">Deactivate</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Deactivate {s.name}?</AlertDialogTitle>
                <AlertDialogDescription>Every device logged in as {s.username} is logged out and they can't log in again until an admin reactivates them.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep active</AlertDialogCancel>
                <AlertDialogAction onClick={() => setActive.mutate(false)}>Deactivate</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </span>
      <Dialog open={pw !== null} onOpenChange={(o) => !o && setPw(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New password for {s.name}</DialogTitle>
            <DialogDescription>Every device logged in as {s.username} is logged out. Give them the new password in person.</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); reset.mutate(); }}>
            <div className="flex flex-col gap-2"><Label htmlFor={`pw${s.id}`}>Password (8+ characters)</Label>
              <Input id={`pw${s.id}`} type="password" autoComplete="new-password" required minLength={8} value={pw ?? ""} onChange={(e) => setPw(e.target.value)} /></div>
            <Button type="submit" disabled={reset.isPending}>{reset.isPending ? "Saving…" : "Set password"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </li>
  );
}

function StaffAccounts() {
  const list = useQuery<StaffAccount[]>({ queryKey: ["/api/admin/staff"] });
  const me = useQuery<{ staff?: { id: number } }>({ queryKey: ["/api/session"] });
  const [f, setF] = useState({ username: "", name: "", password: "", roles: [] as string[] });
  const add = useAction(() => api("POST", "/api/admin/staff", f), {
    success: "Staff account created", onDone: () => { setF({ username: "", name: "", password: "", roles: [] }); list.refetch(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); add.mutate(); };
  return (
    <Section title="Staff accounts">
      <ul className="mb-5 divide-y divide-sp-border text-sm">
        {list.data?.map((s) => <StaffRow key={s.id} s={s} self={s.id === me.data?.staff?.id} onChange={() => list.refetch()} />)}
      </ul>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5"><Label htmlFor="sn">Name</Label><Input id="sn" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="su">Username</Label><Input id="su" required autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></div>
        </div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="sp">Password (8+ characters)</Label>
          <Input id="sp" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
        <fieldset className="flex flex-wrap gap-x-5">
          <legend className="mb-1 text-sm font-medium">Roles</legend>
          {ROLES.map(([r, label]) => (
            <label key={r} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-sp-accent" checked={f.roles.includes(r)}
                onChange={(e) => setF({ ...f, roles: e.target.checked ? [...f.roles, r] : f.roles.filter((x) => x !== r) })} />{label}
            </label>
          ))}
        </fieldset>
        <Button type="submit" disabled={add.isPending}>{add.isPending ? "Creating…" : "Create account"}</Button>
      </form>
    </Section>
  );
}

// ---------- approved list import ----------

type PreviewRow = {
  row: number; name: string; mobile: string; status: "matched" | "new" | "decide" | "rejected";
  reason?: string; candidates?: { id: number; name: string }[];
};
const STATUS_LABEL = { matched: "Matched", new: "New", decide: "Needs a decision", rejected: "Rejected" };

function ApprovedImport() {
  const [preview, setPreview] = useState<{ batchId: number; rows: PreviewRow[]; fileName: string } | null>(null);
  const [decisions, setDecisions] = useState<Record<number, number | null>>({});
  const [show, setShow] = useState<string>("all");
  const upload = useAction(async (file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await api("POST", "/api/admin/import/preview", { fileName: file.name, data: btoa(bin) });
    return { ...r, fileName: file.name };
  }, { onDone: (r) => { setPreview(r); setDecisions({}); setShow("all"); } });
  const confirm = useAction(() => api("POST", `/api/admin/import/${preview!.batchId}/confirm`, { decisions }), {
    onDone: () => setPreview(null),
    success: "Import confirmed",
  });

  const counts = { matched: 0, new: 0, decide: 0, rejected: 0 };
  preview?.rows.forEach((r) => counts[r.status]++);
  const decided = Object.values(decisions).filter(Boolean).length;
  const rows = preview?.rows.filter((r) => show === "all" || r.status === show) ?? [];
  const [page, setPage] = usePage(`${preview?.batchId}:${show}`);
  const shown = pageOf(rows, page);

  return (
    <Section title="Approved list import" description="Upload a .csv or .xlsx with name and mobile columns. Imports only add approvals."
      action={<a className="inline-flex min-h-11 items-center text-sm text-sp-accent underline" href="/api/admin/import/template.csv">Download template</a>}>
      {!preview ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">Choose a file (up to 2 MB, 5,000 rows)
          <input type="file" accept=".csv,.xlsx" disabled={upload.isPending}
            className="min-h-11 text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-sp-border-strong file:bg-white file:px-4"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ""; }} />
          {upload.isPending && <span className="text-sp-muted">Reading file…</span>}
        </label>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            <span className="font-medium">{preview.fileName}</span>: {counts.matched} matched, {counts.new} new,{" "}
            {counts.decide} need a decision, {counts.rejected} rejected. Nothing changes until you confirm.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="show" className="text-sm">Show</Label>
            <select id="show" value={show} onChange={(e) => setShow(e.target.value)}
              className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-sm">
              <option value="all">All rows</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="max-h-[480px] overflow-auto rounded-[10px] border border-sp-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-sp-subtle text-left text-sp-muted">
                <tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Mobile</th><th className="px-3 py-2 font-medium">Result</th></tr>
              </thead>
              <tbody>
                {shown.rows.map((r) => (
                  <tr key={r.row} className="border-t border-sp-border">
                    <td className="px-3 py-2 tabular-nums">{r.row}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 tabular-nums">{r.mobile}</td>
                    <td className="px-3 py-2">
                      {r.status === "decide" ? (
                        <select aria-label={`Who is row ${r.row}?`} value={decisions[r.row] ?? ""}
                          onChange={(e) => setDecisions({ ...decisions, [r.row]: e.target.value ? Number(e.target.value) : null })}
                          className="min-h-11 rounded-md border border-sp-border bg-white px-2">
                          <option value="">Skip this row</option>
                          {r.candidates!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      ) : (
                        <span className={cn(r.status === "rejected" ? "text-sp-danger" : r.status === "new" ? "text-sp-info" : "text-sp-success")}>
                          {STATUS_LABEL[r.status]}{r.reason ? `: ${r.reason}` : ""}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={shown.page} total={rows.length} onPage={setPage} className="-mt-3" />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setPreview(null)}>Discard</Button>
            <AlertDialog>
              <AlertDialogTrigger asChild><Button disabled={confirm.isPending}>{confirm.isPending ? "Confirming…" : "Confirm import"}</Button></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Confirm this import?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {counts.matched + decided} people will be approved and {counts.new} new people added and approved.{" "}
                    {counts.decide - decided} rows will be skipped and {counts.rejected} rejected rows ignored. Nobody is removed.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Go back</AlertDialogCancel>
                  <AlertDialogAction onClick={() => confirm.mutate()}>Confirm import</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      )}
    </Section>
  );
}

// ---------- attendees ----------

type Person = { id: number; name: string; mobile_last4: string; source: string; approved: boolean; checked_in_at: string | null; active: boolean; balance: number };

function Attendees() {
  const res = useQuery<{ requireApproval: boolean; people: Person[] }>({ queryKey: ["/api/people", "?q="] });
  const [text, setText] = useState(""), [show, setShow] = useState("all");
  const act = useAction((v: { id: number; action: string }) => api("POST", `/api/admin/attendees/${v.id}/${v.action}`));
  const t = text.trim().toLowerCase();
  const rows = (res.data?.people ?? []).filter((p) =>
    (!t || p.name.toLowerCase().includes(t) || p.mobile_last4.includes(t)) &&
    (show === "all" || (show === "approved" ? p.approved : show === "not_approved" ? !p.approved
      : show === "checked_in" ? !!p.checked_in_at : !p.checked_in_at)));
  const all = res.data?.people ?? [];
  const [page, setPage] = usePage(`${t}:${show}`);
  const { page: p0, start } = pageOf(rows, page);
  return (
    <Section title="Attendees"
      description={`${all.length} people · ${all.filter((p) => p.checked_in_at).length} checked in · ${all.filter((p) => p.approved).length} approved`}
      action={<Button variant="outline" className="print:hidden" onClick={() => window.print()}>Print balances</Button>}>
      <p className="mb-2 hidden text-sm print:block">Paper fallback, printed {new Date().toLocaleString()}. Balances at time of printing.</p>
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Input className="max-w-xs" type="search" placeholder="Filter by name or last 4 digits" aria-label="Filter attendees" value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)} className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-sm md:min-h-9">
          <option value="all">Everyone</option><option value="approved">Approved</option><option value="not_approved">Not approved</option>
          <option value="checked_in">Checked in</option><option value="not_checked_in">Not checked in</option>
        </select>
      </div>
      <ul className="-mx-5 divide-y divide-sp-border border-y border-sp-border md:hidden print:hidden">
        {res.data && rows.length === 0 && <li className="px-5 py-4 text-sp-muted">{t || show !== "all" ? "No one matches." : "No attendees yet."}</li>}
        {rows.slice(start, start + PAGE).map((p) => (
          <li key={p.id} className={cn("flex flex-col gap-1 px-5 py-3", !p.active && "text-sp-muted")}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 break-words font-medium">{p.name}{!p.active && " (deactivated)"}</p>
              {p.checked_in_at && <span className="shrink-0 font-semibold tabular-nums">{tokens(p.balance)}</span>}
            </div>
            <p className="text-sm text-sp-muted">
              …{p.mobile_last4} · {p.source} · {p.approved ? "Approved" : "Not approved"} · {p.checked_in_at
                ? `In at ${new Date(p.checked_in_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Not checked in"}
            </p>
            <div className="-ml-2 flex flex-wrap items-center gap-2 [&_button]:min-h-11"><AttendeeActions p={p} act={act.mutate} /></div>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block print:block">
        <table className="w-full text-sm">
          <thead className="text-left text-sp-muted"><tr>
            <th className="py-2 pr-3 font-medium">Name</th><th className="px-3 py-2 font-medium">Mobile</th><th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Approved</th><th className="px-3 py-2 font-medium">Checked in</th>
            <th className="px-3 py-2 text-right font-medium">Balance</th><th className="py-2 pl-3 print:hidden" /></tr></thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.id} className={cn("border-t border-sp-border", !p.active && "text-sp-muted",
                (i < start || i >= start + PAGE) && "hidden print:table-row")}>
                <td className="py-2 pr-3 font-medium">{p.name}{!p.active && " (deactivated)"}</td>
                <td className="px-3 py-2 tabular-nums">…{p.mobile_last4}</td>
                <td className="px-3 py-2">{p.source}</td>
                <td className="px-3 py-2">{p.approved ? "Yes" : "No"}</td>
                <td className="px-3 py-2">{p.checked_in_at ? new Date(p.checked_in_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "No"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.checked_in_at ? tokens(p.balance) : ""}</td>
                <td className="py-2 pl-3 text-right whitespace-nowrap print:hidden">
                  <AttendeeActions p={p} act={act.mutate} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={p0} total={rows.length} onPage={setPage} />
    </Section>
  );
}

/** History, then the one next step for this person. Shared by the desktop table and the phone cards. */
function AttendeeActions({ p, act }: { p: Person; act: (v: { id: number; action: string }) => void }) {
  return (
    <>
      <Link href={`/admin/ledger?attendee=${p.id}`} className="mr-1 inline-flex min-h-11 items-center px-2 text-sm text-sp-accent underline md:min-h-8">History</Link>
      {!p.approved && <Button size="sm" variant="outline" onClick={() => act({ id: p.id, action: "approve" })}>Approve</Button>}
      {p.approved && !p.checked_in_at && <Button size="sm" variant="ghost" onClick={() => act({ id: p.id, action: "unapprove" })}>Un-approve</Button>}
      {p.checked_in_at && p.active && (
        <AlertDialog>
          <AlertDialogTrigger asChild><Button size="sm" variant="ghost">Deactivate</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Deactivate {p.name}?</AlertDialogTitle>
              <AlertDialogDescription>Every phone logged in as them is logged out and they can't log in again. Their {tokens(p.balance)} and history are kept.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep active</AlertDialogCancel>
              <AlertDialogAction onClick={() => act({ id: p.id, action: "deactivate" })}>Deactivate</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

// ---------- live dashboard ----------

type Dash = {
  at: string;
  people: { registered: number; approved: number; checked_in: number; walk_ins: number; requireApproval: boolean };
  tokens: { issued: Record<string, number>; spent: { food: number; games: number }; refunds: number; circulation: number; expected: number; ok: boolean };
  kitchen: { byStatus: Record<string, number>; oldest: { number: number; created_at: string } | null; last15: number; soldOut: string[]; paused: boolean };
  games: { id: number; name: string; open: boolean; awarded: number; budget: number | null;
    byManager: { name: string; wins: number; losses: number; last15: number }[] }[];
  broadcasts: { last: { body: string; created_at: string } | null; staff: { body: string; acks: number; recipients: number } | null };
};

function Stat({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return <div className="flex justify-between gap-3 py-1"><dt className="text-sp-text-secondary">{label}</dt><dd className={cn("tabular-nums", strong && "font-semibold")}>{value}</dd></div>;
}
const more = (href: string, label: string) => <Link href={href} className="inline-flex min-h-11 items-center text-sm text-sp-accent underline md:min-h-8">{label}</Link>;

/** Read-only by design: every action lives on its own screen, so a stray tap here changes nothing. */
function Dashboard() {
  const d = useQuery<Dash>({ queryKey: ["/api/admin/dashboard"] }).data;
  if (!d) return <div className="grid gap-6 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className={cn(CARD, "h-48 animate-pulse")} />)}</div>;
  const k = d.kitchen, t = d.tokens, p = d.people;
  const waited = k.oldest ? Math.floor((Date.now() - +new Date(k.oldest.created_at)) / 60_000) : 0;
  const issued = Object.values(t.issued).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-sp-muted">Updates every 10 seconds · last {new Date(d.at).toLocaleTimeString()}</p>
      <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Section title="People" action={more("/admin/people/attendees", "Attendees")}>
          <p className="font-[family-name:var(--font-display)] text-4xl font-semibold tabular-nums">{p.checked_in}
            <span className="text-lg font-normal text-sp-muted"> checked in</span></p>
          <dl className="mt-3 text-sm">
            <Stat label="Registered in Sparsh" value={p.registered} />
            {p.requireApproval && <Stat label="Approved" value={p.approved} />}
            <Stat label="Walk-ins added" value={p.walk_ins} />
          </dl>
        </Section>
        <Section title="Tokens" action={more("/admin/ledger", "Ledger")}>
          {!t.ok && (
            <p role="alert" className="mb-3 flex gap-2 rounded-md bg-sp-danger-subtle px-3 py-2 text-sm font-medium text-sp-danger">
              <AlertTriangle aria-hidden className="size-4 shrink-0" />Balances add up to {t.circulation} but the ledger says {t.expected}. Check the ledger.
            </p>
          )}
          <dl className="text-sm">
            <Stat label="Issued" value={issued} strong />
            <Stat label="  Ticket grants" value={t.issued.ticket} /><Stat label="  Early-bird bonuses" value={t.issued.earlyBird} />
            <Stat label="  Game prizes" value={t.issued.prizes} /><Stat label="  Adjustments (net)" value={t.issued.adjustments} />
            <Stat label="Spent" value={t.spent.food + t.spent.games} strong />
            <Stat label="  Food" value={t.spent.food} /><Stat label="  Game entries" value={t.spent.games} />
            <Stat label="Refunds (net)" value={t.refunds} />
            <Stat label="In circulation" value={t.circulation} strong />
          </dl>
        </Section>
        <Section title="Kitchen" action={more("/kitchen", "Order queue")}>
          {k.paused && <p className="mb-2 rounded-md bg-sp-warning-subtle px-3 py-2 text-sm text-sp-warning">Ordering is paused</p>}
          <dl className="text-sm">
            <Stat label="Received" value={k.byStatus.received ?? 0} /><Stat label="Preparing" value={k.byStatus.preparing ?? 0} />
            <Stat label="Ready for pickup" value={k.byStatus.ready ?? 0} />
            <Stat label="Oldest waiting" value={k.oldest ? `${orderNo(k.oldest.number)}, ${waited} min` : "None"} strong={waited >= 15} />
            <Stat label="Orders in the last 15 min" value={k.last15} />
          </dl>
          <p className="mt-2 text-sm text-sp-muted">Sold out: {k.soldOut.length ? k.soldOut.join(", ") : "nothing"}</p>
        </Section>
        <Section title="Games" action={more("/admin/setup/games", "Game setup")} className="md:col-span-2" bodyClass="p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-sp-muted"><tr>
              <th className="px-5 py-2 font-medium">Game</th><th className="px-2 py-2 text-right font-medium">Plays, 15 min</th>
              <th className="px-2 py-2 text-right font-medium">Awarded</th><th className="px-5 py-2 font-medium">Win rate by manager</th></tr></thead>
            <tbody>
              {d.games.length === 0 && <tr><td colSpan={4} className="px-5 py-3 text-sp-muted">No games yet.</td></tr>}
              {d.games.map((g) => (
                <tr key={g.id} className="border-t border-sp-border">
                  <td className="px-5 py-2"><span className="font-medium">{g.name}</span> <span className={g.open ? "text-sp-success" : "text-sp-muted"}>{g.open ? "Open" : "Closed"}</span></td>
                  <td className="px-2 py-2 text-right tabular-nums">{g.byManager.reduce((n, m) => n + m.last15, 0)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{g.awarded}{g.budget !== null && ` / ${g.budget}`}</td>
                  <td className="px-5 py-2 text-sp-text-secondary">
                    {g.byManager.map((m) => `${m.name} ${m.wins + m.losses ? Math.round((100 * m.wins) / (m.wins + m.losses)) + "%" : "–"}`).join(" · ") || "No plays"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Messages" action={more("/admin/broadcasts", "Send")}>
          <p className="text-sm text-sp-muted">Last sent</p>
          <p className="text-base">{d.broadcasts.last?.body ?? "Nothing yet"}</p>
          {d.broadcasts.staff && (
            <p className="mt-3 text-sm"><span className="font-semibold tabular-nums">{d.broadcasts.staff.acks} of {d.broadcasts.staff.recipients}</span> staff acknowledged "{d.broadcasts.staff.body}"</p>
          )}
        </Section>
      </div>
    </div>
  );
}

// ---------- ledger and adjustments ----------

type Row = { id: number; type: string; amount: number; reason: string | null; created_at: string; attendee_id: number; name: string;
  staff_name: string | null; order_number: number | null; game_name: string | null };
const TYPE_LABEL: Record<string, string> = {
  ticket_grant: "Ticket grant", early_bird_bonus: "Early-bird bonus", game_entry: "Game entry", game_award: "Game prize",
  food_order: "Food order", refund: "Refund", adjustment: "Adjustment",
};

const details = (r: Row) => [r.order_number && `Order ${orderNo(r.order_number)}`, r.game_name, r.reason]
  .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" · ");

function Ledger() {
  const search = new URLSearchParams(useSearch());
  const attendee = Number(search.get("attendee")) || null;
  const [, go] = useLocation();
  const [text, setText] = useState(""), [type, setType] = useState("all");
  const [sort, setSort] = useState<{ by: "time" | "amount"; desc: boolean }>({ by: "time", desc: true });
  const q = useDebounced(text.trim(), 250);
  const filters = new URLSearchParams({ attendeeId: String(attendee ?? ""), q, type, sort: sort.by, dir: sort.desc ? "desc" : "asc" }).toString();
  // Page 1 always reads the ledger as it is now. Later pages stay on page 1's snapshot (asOf), so entries
  // arriving while the admin browses can't shift rows between pages. New filters start again at page 1.
  const [nav, setNav] = useState({ filters, page: 1, asOf: "" });
  const { page, asOf } = nav.filters === filters ? nav : { page: 1, asOf: "" };
  // Filtered, sorted and paged on the server: the ledger outgrows what one table should hold within the first hour.
  const res = useQuery<{ rows: Row[]; total: number; page: number; size: number; asOf: string; person: string | null }>({
    queryKey: ["/api/admin/ledger", `?${filters}&page=${page}${asOf ? `&asOf=${asOf}` : ""}`],
    // Keep the old rows on screen only while turning pages, never across a filter change: they'd pass for the new filter's.
    placeholderData: (prev, prevQuery) => (String(prevQuery?.queryKey[1]).startsWith(`?${filters}&page=`) ? prev : undefined),
  });
  const turn = (n: number) => setNav({ filters, page: n, asOf: n === 1 ? "" : res.data!.asOf });
  const shown = res.data?.rows ?? [];
  const header = (by: "time" | "amount", label: string, right?: boolean) => (
    <th className={cn("px-3 py-2 font-medium", right && "text-right")} aria-sort={sort.by === by ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" className="min-h-8 font-medium" onClick={() => setSort({ by, desc: sort.by === by ? !sort.desc : true })}>
        {label}{sort.by === by ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
      <Section title="Ledger" description="Every token movement. Nothing is edited or deleted: a correction is a new entry." bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-2 p-5 pb-3">
          {attendee && (
            <span className="inline-flex items-center gap-2 rounded-full bg-sp-accent-subtle px-3 py-1 text-sm text-sp-accent">
              {res.data?.person ?? "One person"}
              <button type="button" className="min-h-8 underline" onClick={() => go("/admin/ledger")}>Show everyone</button>
            </span>
          )}
          <Input className="max-w-xs" type="search" placeholder="Filter by name or reason" aria-label="Filter ledger" value={text} onChange={(e) => setText(e.target.value)} />
          <select aria-label="Entry type" value={type} onChange={(e) => setType(e.target.value)} className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-sm md:min-h-9">
            <option value="all">All types</option>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select aria-label="Sort by" value={`${sort.by}:${sort.desc}`} className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-base md:hidden"
            onChange={(e) => { const [by, desc] = e.target.value.split(":"); setSort({ by: by as "time" | "amount", desc: desc === "true" }); }}>
            <option value="time:true">Newest first</option><option value="time:false">Oldest first</option>
            <option value="amount:true">Largest amount</option><option value="amount:false">Smallest amount</option>
          </select>
          <span className="text-sm text-sp-muted">{res.data?.total ?? 0} entries</span>
        </div>
        <ul className="divide-y divide-sp-border border-t border-sp-border md:hidden">
          {res.data && shown.length === 0 && <li className="px-5 py-4 text-sp-muted">{attendee || q || type !== "all" ? "No entries match." : "No entries yet."}</li>}
          {shown.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 px-5 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/admin/ledger?attendee=${r.attendee_id}`} className="min-w-0 break-words font-medium underline">{r.name}</Link>
                <span className={cn("shrink-0 font-semibold tabular-nums", r.amount > 0 ? "text-sp-success" : "text-sp-text")}>{r.amount > 0 ? "+" : "−"}{Math.abs(r.amount)}</span>
              </div>
              <p className="text-sp-muted">
                {new Date(r.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {TYPE_LABEL[r.type]}
                {(r.staff_name || r.type === "food_order") && ` · by ${r.staff_name ?? "attendee"}`}
              </p>
              {details(r) && <p className="text-sp-text-secondary">{details(r)}</p>}
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="text-left text-sp-muted"><tr>
              {header("time", "Time")}<th className="px-3 py-2 font-medium">Person</th><th className="px-3 py-2 font-medium">Type</th>
              {header("amount", "Amount", true)}<th className="px-3 py-2 font-medium">Details</th><th className="px-3 py-2 font-medium">By</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-sp-border">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{new Date(r.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</td>
                  <td className="px-3 py-2"><Link href={`/admin/ledger?attendee=${r.attendee_id}`} className="underline">{r.name}</Link></td>
                  <td className="px-3 py-2">{TYPE_LABEL[r.type]}</td>
                  <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", r.amount > 0 ? "text-sp-success" : "text-sp-text")}>{r.amount > 0 ? "+" : "−"}{Math.abs(r.amount)}</td>
                  <td className="px-3 py-2 text-sp-text-secondary">{details(r)}</td>
                  <td className="px-3 py-2 text-sp-muted">{r.staff_name ?? (r.type === "food_order" ? "Attendee" : "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {res.data && <Pager page={res.data.page} total={res.data.total} size={res.data.size} onPage={turn} className="border-t border-sp-border px-5" />}
      </Section>
      <Adjustment presetId={attendee} />
    </div>
  );
}

function Adjustment({ presetId }: { presetId: number | null }) {
  const [q, setQ] = useState("");
  const [who, setWho] = useState<{ id: number; name: string; balance: number } | null>(null);
  const [amount, setAmount] = useState(""), [reason, setReason] = useState("");
  const [keyNow, setKeyNow] = useState(randomUUID); // one key per adjustment: a double click records it once
  const found = useQuery<{ people: { id: number; name: string; balance: number; mobile_last4: string }[] }>(
    { queryKey: ["/api/people", `?q=${encodeURIComponent(q.trim())}`], enabled: q.trim().length >= 2 && !who });
  const preset = useQuery<{ people: { id: number; name: string; balance: number }[] }>({ queryKey: ["/api/people", "?q="], enabled: !!presetId && !who });
  useEffect(() => {
    const p = preset.data?.people.find((x) => x.id === presetId);
    if (p && !who) setWho(p);
  }, [preset.data, presetId]);
  const n = Number(amount);
  const valid = who && Number.isInteger(n) && n !== 0 && reason.trim();
  const save = useAction(() => api("POST", "/api/admin/adjustments", { attendeeId: who!.id, amount: n, reason, key: keyNow }), {
    success: "Adjustment recorded", onDone: (r) => { setWho(who && { ...who, balance: r.balance ?? who.balance }); setAmount(""); setReason(""); setKeyNow(randomUUID()); },
  });
  return (
    <Section title="Make an adjustment" description="Admins only. The person sees it as a Correction in their history.">
      <div className="flex flex-col gap-3">
        {who ? (
          <div className="flex items-center justify-between gap-2 rounded-md bg-sp-subtle px-3 py-2">
            <span className="text-sm"><span className="font-medium">{who.name}</span> · balance {tokens(who.balance)}</span>
            <Button variant="ghost" size="sm" onClick={() => { setWho(null); setQ(""); }}>Change</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adj-q">Person</Label>
            <Input id="adj-q" type="search" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
            {found.data?.people.slice(0, 8).map((p) => (
              <button key={p.id} type="button" onClick={() => setWho(p)}
                className="flex min-h-11 items-center justify-between rounded-md px-3 text-left text-sm hover:bg-sp-subtle">
                <span>{p.name} <span className="text-sp-muted">…{p.mobile_last4}</span></span><span className="tabular-nums text-sp-muted">{p.balance}</span>
              </button>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">Amount (use − to take tokens away)
          <Input inputMode="numeric" placeholder="20 or -5" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">Reason (required)
          <Input value={reason} maxLength={200} placeholder="Early bird bonus for walk-in" onChange={(e) => setReason(e.target.value)} /></label>
        <AlertDialog>
          <AlertDialogTrigger asChild><Button disabled={!valid || save.isPending}>{save.isPending ? "Saving…" : "Record adjustment"}</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{n > 0 ? `Give ${who?.name} ${tokens(n)}?` : `Take ${tokens(Math.abs(n))} from ${who?.name}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                Their balance goes from {who?.balance} to {(who?.balance ?? 0) + n}. Reason: "{reason.trim()}". This can't be edited later; a mistake needs another adjustment.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Go back</AlertDialogCancel>
              <AlertDialogAction onClick={() => save.mutate()}>Record it</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Section>
  );
}
