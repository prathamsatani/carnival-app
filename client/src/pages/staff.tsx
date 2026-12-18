import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import QRCode from "qrcode";
import { api, useAction, queryClient, tokens } from "@/lib/api";
import { CARD, Section } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { APP_NAME } from "./attendee";
import { FeedAlerts } from "./broadcasts";

export type Staff = { id: number; name: string; roles: string[] };
export const can = (s: Staff, role: string) => s.roles.includes("admin") || s.roles.includes(role);

export function StaffLogin() {
  const [, go] = useLocation();
  const [u, setU] = useState(""), [p, setP] = useState("");
  const login = useAction(() => api("POST", "/api/staff/login", { username: u, password: p }), {
    onDone: async () => { await queryClient.invalidateQueries(); go("/staff"); },
  });
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4">
      <p className="text-center font-[family-name:var(--font-display)] text-2xl font-semibold">{APP_NAME}</p>
      <form className={cn(CARD, "flex flex-col gap-4 p-5")} onSubmit={(e) => { e.preventDefault(); login.mutate(); }}>
        <h1 className="text-xl font-semibold">Staff login</h1>
        <div className="flex flex-col gap-1.5"><Label htmlFor="u">Username</Label>
          <Input id="u" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} required /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="p">Password</Label>
          <Input id="p" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} required /></div>
        <Button type="submit" disabled={login.isPending}>{login.isPending ? "Logging in…" : "Log in"}</Button>
      </form>
    </div>
  );
}

export function StaffShell({ staff, children }: { staff: Staff; children: ReactNode }) {
  const [loc, go] = useLocation();
  const links = [
    can(staff, "desk") && { href: "/desk", label: "Desk" },
    can(staff, "kitchen") && { href: "/kitchen", label: "Orders" },
    can(staff, "kitchen") && { href: "/kitchen/menu", label: "Menu" },
    can(staff, "game_manager") && { href: "/games", label: "Games" },
    { href: "/messages", label: "Messages" },
    staff.roles.includes("admin") && { href: "/admin", label: "Admin" },
  ].filter(Boolean) as { href: string; label: string }[];
  const logout = async () => { await api("POST", "/api/logout"); await queryClient.invalidateQueries(); go("/staff/login"); };
  const active = (href: string) => href === "/admin" ? loc.startsWith("/admin") : loc === href;
  return (
    <div className="min-h-dvh bg-background">
      <div className="print:hidden"><FeedAlerts staff /></div>
      <header className="border-b border-sp-border bg-card pt-safe print:hidden">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:px-6 lg:px-10">
          <span className="font-[family-name:var(--font-display)] text-lg font-semibold">{APP_NAME}</span>
          <nav aria-label="Staff" className="flex flex-1 flex-wrap gap-1">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={active(l.href) ? "page" : undefined}
                className={cn("inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium",
                  active(l.href) ? "bg-sp-accent-subtle text-sp-accent" : "text-sp-text-secondary hover:bg-sp-subtle")}>
                {l.label}
              </Link>
            ))}
          </nav>
          <span className="text-sm text-sp-muted">{staff.name}</span>
          <Button variant="ghost" size="sm" onClick={logout}>Log out</Button>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10">{children}</main>
    </div>
  );
}

// ---------- desk ----------

type Person = {
  id: number; name: string; mobile_last4: string; source: string; approved: boolean; approved_source: string | null;
  checked_in_at: string | null; active: boolean; balance: number; starting: { base: number; bonus: number };
};
type People = { requireApproval: boolean; people: Person[] };

export function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export function LoginQrDialog({ url, name, onClose }: { url: string | null; name: string; onClose: () => void }) {
  const [img, setImg] = useState("");
  useEffect(() => { if (url) QRCode.toDataURL(url, { width: 480, margin: 2 }).then(setImg); else setImg(""); }, [url]);
  return (
    <Dialog open={!!url} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Login for {name}</DialogTitle>
          <DialogDescription>Ask them to scan this with their phone camera, then close this window.</DialogDescription>
        </DialogHeader>
        {img && <img src={img} alt={`Login QR code for ${name}`} className="mx-auto w-full max-w-sm bg-white" />}
        <Button onClick={onClose}>Done</Button>
      </DialogContent>
    </Dialog>
  );
}

function PersonRow({ p, requireApproval, staff, onQr }: { p: Person; requireApproval: boolean; staff: Staff; onQr: (url: string, name: string) => void }) {
  const checkin = useAction(() => api("POST", `/api/desk/checkin/${p.id}`), { onDone: (r) => onQr(r.url, p.name) });
  const reissue = useAction(() => api("POST", `/api/desk/reissue/${p.id}`), { onDone: (r) => onQr(r.url, p.name) });
  const approve = useAction(() => api("POST", `/api/admin/attendees/${p.id}/approve`), { success: `${p.name} approved` });
  const blocked = requireApproval && !p.approved;
  const { base, bonus } = p.starting;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-48 flex-1">
        <p className="font-medium">{p.name}</p>
        <p className="text-sm text-sp-muted">
          Mobile ending {p.mobile_last4} · {p.source === "sparsh" ? "Registered" : p.source === "import" ? "Imported" : "Walk-in"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {requireApproval && (
          <span className={cn("rounded-md px-2 py-0.5 font-medium",
            p.approved ? "bg-sp-success-subtle text-sp-success" : "bg-sp-warning-subtle text-sp-warning")}>
            {p.approved ? "Approved" : "Not approved"}
          </span>
        )}
        {!p.active && <span className="rounded-md bg-sp-danger-subtle px-2 py-0.5 font-medium text-sp-danger">Deactivated</span>}
        {p.checked_in_at
          ? <span className="rounded-md bg-sp-info-subtle px-2 py-0.5 font-medium text-sp-info">Checked in · {tokens(p.balance)}</span>
          : <span className="text-sp-muted tabular-nums">Base {base}{bonus ? ` + early bird ${bonus}` : ""} = {tokens(base + bonus)}</span>}
      </div>
      <div className="flex gap-2">
        {blocked && staff.roles.includes("admin") && (
          <Button variant="outline" disabled={approve.isPending} onClick={() => approve.mutate()}>Approve</Button>
        )}
        {!p.checked_in_at ? (
          <Button disabled={blocked || !p.active || checkin.isPending} onClick={() => checkin.mutate()}>
            {checkin.isPending ? "Checking in…" : "Check in & issue login"}
          </Button>
        ) : (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={!p.active || reissue.isPending}>{reissue.isPending ? "Reissuing…" : "Reissue login"}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reissue login for {p.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Their old QR code stops working and every phone logged in as them is logged out. Their tokens stay.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep current login</AlertDialogCancel>
                <AlertDialogAction onClick={() => reissue.mutate()}>Reissue</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </li>
  );
}

export function Desk({ staff }: { staff: Staff }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 250);
  const res = useQuery<People>({ queryKey: ["/api/people", `?q=${encodeURIComponent(dq)}`], enabled: dq.length >= 2 });
  const [qr, setQr] = useState<{ url: string; name: string } | null>(null);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <Section title="Find a guest" description="Search by name or mobile number, then check their identity in person.">
        <Input autoFocus type="search" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)}
          aria-label="Search guests" className="h-11 text-base" />
        {dq.length >= 2 && res.data && (
          <ul className="mt-4 divide-y divide-sp-border rounded-[10px] border border-sp-border">
            {res.data.people.length === 0 && <li className="p-4 text-sp-muted">No one found. Add them as a walk-in.</li>}
            {res.data.people.map((p) => (
              <PersonRow key={p.id} p={p} requireApproval={res.data.requireApproval} staff={staff}
                onQr={(url, name) => setQr({ url, name })} />
            ))}
          </ul>
        )}
      </Section>
      <WalkIn staff={staff} onAdded={(name) => setQ(name)} />
      <LoginQrDialog url={qr?.url ?? null} name={qr?.name ?? ""} onClose={() => setQr(null)} />
    </div>
  );
}

function WalkIn({ staff, onAdded }: { staff: Staff; onAdded: (name: string) => void }) {
  const [name, setName] = useState(""), [mobile, setMobile] = useState(""), [approve, setApprove] = useState(false);
  const add = useAction(() => api("POST", "/api/desk/walkin", { name, mobile, approve }), {
    success: "Walk-in added", onDone: () => { onAdded(name); setName(""); setMobile(""); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); add.mutate(); };
  return (
    <Section title="Add a walk-in" description="For someone who isn't registered. They get the base tokens only.">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-1.5"><Label htmlFor="wn">Full name</Label>
          <Input id="wn" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="wm">Mobile</Label>
          <Input id="wm" type="tel" inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} required /></div>
        {staff.roles.includes("admin") && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-sp-accent" checked={approve} onChange={(e) => setApprove(e.target.checked)} />
            Approve now
          </label>
        )}
        <Button type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add walk-in"}</Button>
      </form>
    </Section>
  );
}
