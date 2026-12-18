import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import QRCode from "qrcode";
import {
  BookText, ChefHat, CircleUser, ClipboardCheck, Dices, Ellipsis, LayoutDashboard, LogOut, Megaphone, MessageSquare, Settings,
  ShieldCheck, Users, UtensilsCrossed, type LucideIcon,
} from "lucide-react";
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

type NavItem = { href: string; label: string; icon: LucideIcon };

export const ADMIN_TABS: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard }, { href: "/admin/people", label: "People", icon: Users },
  { href: "/admin/ledger", label: "Ledger", icon: BookText }, { href: "/admin/broadcasts", label: "Messages", icon: Megaphone },
  { href: "/admin/setup", label: "Setup", icon: Settings },
];
export const adminTabOn = (loc: string, href: string) => href === "/admin" ? loc === href : loc === href || loc.startsWith(`${href}/`);

/** A dialog that slides up from the bottom edge on every screen size. Overrides the centred dialog's position and zoom. */
const SHEET = "top-auto bottom-0 left-0 w-full max-w-none translate-x-0 translate-y-0 gap-3 rounded-none rounded-t-[20px] border-x-0 border-b-0 p-5 " +
  "pb-[calc(1.25rem+env(safe-area-inset-bottom))] [--tw-enter-translate-x:0]! [--tw-exit-translate-x:0]! [--tw-enter-translate-y:100%]! " +
  "[--tw-exit-translate-y:100%]! [--tw-enter-scale:1]! [--tw-exit-scale:1]!";
const TAB = (on: boolean) => cn("flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium",
  on ? "text-sp-accent" : "text-sp-muted");

/**
 * Desktop: one header row with every staff area. Phones: a slim top bar, and one row of tabs at the bottom: the admin
 * tabs inside Admin, the staff areas elsewhere. The account button opens a sheet with every staff area and Log out.
 */
export function StaffShell({ staff, children }: { staff: Staff; children: ReactNode }) {
  const [loc, go] = useLocation();
  const [sheet, setSheet] = useState(false);
  const links = [
    can(staff, "desk") && { href: "/desk", label: "Desk", icon: ClipboardCheck },
    can(staff, "kitchen") && { href: "/kitchen", label: "Orders", icon: ChefHat },
    can(staff, "kitchen") && { href: "/kitchen/menu", label: "Menu", icon: UtensilsCrossed },
    can(staff, "game_manager") && { href: "/games", label: "Games", icon: Dices },
    { href: "/messages", label: "Messages", icon: MessageSquare },
    staff.roles.includes("admin") && { href: "/admin", label: "Admin", icon: ShieldCheck },
  ].filter(Boolean) as NavItem[];
  const logout = async () => { await api("POST", "/api/logout"); await queryClient.invalidateQueries(); go("/staff/login"); };
  const inAdmin = loc === "/admin" || loc.startsWith("/admin/");
  const active = (href: string) => href === "/admin" ? inAdmin : loc === href;
  // Admin goes first on phones, so it never hides under More.
  const phone = [...links.filter((l) => l.href === "/admin"), ...links.filter((l) => l.href !== "/admin")];
  const more = !inAdmin && phone.length > 5;
  const bar = inAdmin ? ADMIN_TABS.map((t) => ({ ...t, on: adminTabOn(loc, t.href) }))
    : (more ? phone.slice(0, 4) : phone).map((l) => ({ ...l, on: active(l.href) }));
  return (
    <div className="min-h-dvh bg-background">
      <div className="print:hidden"><FeedAlerts staff /></div>
      <header className="border-b border-sp-border bg-card pt-safe print:hidden">
        <div className="mx-auto flex min-h-14 max-w-[1440px] items-center gap-6 px-4 sm:px-6 md:py-2 lg:px-10">
          <span className="min-w-0 truncate font-[family-name:var(--font-display)] text-lg font-semibold">{APP_NAME}</span>
          <nav aria-label="Staff" className="hidden flex-1 flex-wrap gap-1 md:flex">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={active(l.href) ? "page" : undefined}
                className={cn("inline-flex min-h-9 items-center rounded-md px-3 text-sm font-medium",
                  active(l.href) ? "bg-sp-accent-subtle text-sp-accent" : "text-sp-text-secondary hover:bg-sp-subtle")}>
                {l.label}
              </Link>
            ))}
          </nav>
          <span className="hidden max-w-48 truncate text-sm text-sp-muted md:block" title={staff.name}>{staff.name}</span>
          <Button variant="ghost" size="sm" className="hidden md:inline-flex" onClick={logout}>Log out</Button>
          <Button variant="ghost" size="icon" className="-mr-2 ml-auto md:hidden [&_svg]:size-6" aria-label={`${staff.name}: staff areas and log out`}
            title={staff.name} onClick={() => setSheet(true)}><CircleUser aria-hidden /></Button>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 md:pb-6 lg:px-10 print:pb-0">{children}</main>
      <nav aria-label={inAdmin ? "Admin" : "Staff areas"} className="fixed inset-x-0 bottom-0 z-40 border-t border-sp-border bg-card pb-safe md:hidden print:hidden">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${bar.length + (more ? 1 : 0)}, minmax(0, 1fr))` }}>
          {bar.map(({ href, label, icon: Icon, on }) => (
            <li key={href}>
              <Link href={href} aria-current={on ? "page" : undefined} className={TAB(on)}><Icon aria-hidden className="size-5" />{label}</Link>
            </li>
          ))}
          {more && (
            <li><button type="button" className={TAB(!bar.some((b) => b.on))} onClick={() => setSheet(true)}>
              <Ellipsis aria-hidden className="size-5" />More
            </button></li>
          )}
        </ul>
      </nav>
      <Dialog open={sheet} onOpenChange={setSheet}>
        <DialogContent className={SHEET}>
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="truncate" title={staff.name}>{staff.name}</DialogTitle>
            <DialogDescription>Staff areas</DialogDescription>
          </DialogHeader>
          <ul className="-mx-2 flex flex-col">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link href={href} onClick={() => setSheet(false)} aria-current={active(href) ? "page" : undefined}
                  className={cn("flex min-h-12 items-center gap-3 rounded-md px-3 text-base font-medium",
                    active(href) ? "bg-sp-accent-subtle text-sp-accent" : "text-sp-text hover:bg-sp-subtle")}>
                  <Icon aria-hidden className="size-5" />{label}
                </Link>
              </li>
            ))}
          </ul>
          <Button variant="outline" className="min-h-11" onClick={logout}><LogOut aria-hidden />Log out</Button>
        </DialogContent>
      </Dialog>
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
