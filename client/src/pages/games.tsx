import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import QrScanner from "qr-scanner";
import { ScanLine, X } from "lucide-react";
import { api, useAction, tokens } from "@/lib/api";
import { CARD } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn, showForm, randomUUID } from "@/lib/utils";

type PlayRow = {
  id: number; game_id: number; status: "open" | "won" | "lost"; entry_cost: number; placing: number | null;
  prize: number; created_at: string; closed_at: string | null; name: string;
};
type Game = {
  id: number; name: string; location: string; entry_cost: number; prizes: number[]; open: boolean;
  player_cap: number | null; budget: number | null; awarded: number; plays: PlayRow[];
};
type Mine = { now: string; undoMinutes: number; games: Game[] };

/** "Priya Shah" → "Priya S." */
const short = (name: string) => { const [f, ...r] = name.split(" "); return r.length ? `${f} ${r[r.length - 1][0]}.` : f; };
const PLACE = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];

export function MyGames() {
  const mine = useQuery<Mine>({ queryKey: ["/api/games/mine"] });
  const [picked, setPicked] = useState<number | null>(null);
  const games = mine.data?.games ?? [];
  const game = games.find((g) => g.id === picked) ?? (games.length === 1 ? games[0] : null);

  if (mine.isLoading) return <Skeleton className="h-40 w-full" />;
  if (games.length === 0) return <p className={cn(CARD, "p-5 text-sp-muted")}>No games are assigned to you yet. Ask an admin.</p>;
  if (game) return <RunGame game={game} mine={mine.data!} onBack={games.length > 1 ? () => setPicked(null) : undefined} />;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-2xl font-semibold">My games</h1>
      <ul className="flex flex-col gap-3">
        {games.map((g) => (
          <li key={g.id} className={cn(CARD, "flex items-center gap-3 p-5")}>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{g.name}</p>
              <p className="text-sm text-sp-muted">{g.location || "No location"} · {g.open ? "Open" : "Closed"} · {g.plays.filter((p) => p.status === "open").length} playing</p>
            </div>
            <Button onClick={() => setPicked(g.id)}>Run</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunGame({ game: g, mine, onBack }: { game: Game; mine: Mine; onBack?: () => void }) {
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState("");
  const [last, setLast] = useState<{ text: string; ok: boolean } | null>(null);
  const toggle = useAction((open: boolean) => api("POST", `/api/games/${g.id}/open`, { open }));
  const scan = useAction((code: string) => api("POST", `/api/games/${g.id}/scan`, { code, key: randomUUID() }), {
    onDone: (r) => {
      setTyped("");
      setLast(r.charged
        ? { ok: true, text: `${g.name}: ${short(r.play.name)}, ${r.play.entry_cost ? `−${tokens(r.play.entry_cost)}, ` : ""}play started` }
        : { ok: true, text: `${short(r.play.name)} is already playing. No charge.` });
    },
  });
  // Surface refusals on the card too, not only in a toast: the manager is looking at the booth, not the corner.
  useEffect(() => { if (scan.error) setLast({ ok: false, text: scan.error.message }); }, [scan.error]);

  const open = g.plays.filter((p) => p.status === "open");
  const recent = g.plays.filter((p) => p.status !== "open");
  const [pinned, ...others] = open; // the newest open play's buttons pin to the bottom on phones (P4)
  const submit = (e: FormEvent) => { e.preventDefault(); if (typed.trim()) scan.mutate(typed.trim()); };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 pb-40 md:pb-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {onBack && <button type="button" onClick={onBack} className="min-h-11 text-sm text-sp-accent underline">All my games</button>}
          <h1 className="text-2xl font-semibold">{g.name}</h1>
          <p className="text-sm text-sp-muted">
            {g.entry_cost ? `${tokens(g.entry_cost)} to play` : "Free to play"} · Prize {g.prizes.length > 1 ? g.prizes.join(" / ") : g.prizes[0]}
            {g.budget !== null && ` · ${g.budget - g.awarded} left in budget`}
          </p>
        </div>
        <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm font-medium">
          {g.open ? "Open" : "Closed"}
          <Switch checked={g.open} disabled={toggle.isPending} onCheckedChange={(v) => toggle.mutate(v)} aria-label={`${g.name} open`} />
        </label>
      </div>

      <section className={cn(CARD, "flex flex-col gap-3 p-5")}>
        <Button size="lg" className="h-14 text-base" disabled={!g.open || scan.isPending} onClick={() => setScanning(true)}>
          <ScanLine aria-hidden />{scan.isPending ? "Starting play…" : "Scan player"}
        </Button>
        <form onSubmit={submit} className="flex gap-2">
          <Input aria-label="Player code" placeholder="Or type their code" value={typed} maxLength={5}
            autoCapitalize="characters" autoComplete="off" spellCheck={false}
            onChange={(e) => setTyped(e.target.value.toUpperCase())} className="font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal" />
          <Button type="submit" variant="outline" disabled={!g.open || typed.trim().length !== 5 || scan.isPending}>Start</Button>
        </form>
        {!g.open && <p className="text-sm text-sp-warning">Open the game to start plays.</p>}
        {last && (
          <p role="status" className={cn("rounded-md px-3 py-2 text-sm font-medium",
            last.ok ? "bg-sp-success-subtle text-sp-success" : "bg-sp-danger-subtle text-sp-danger")}>{last.text}</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Playing now</h2>
        {open.length === 0 && <p className="text-sm text-sp-muted">No one is playing. Scan a player to start.</p>}
        {others.map((p) => <OpenPlay key={p.id} p={p} g={g} mine={mine} />)}
        {pinned && <OpenPlay p={pinned} g={g} mine={mine} pinned />}
      </section>

      {recent.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Just finished</h2>
          <ul className={cn(CARD, "divide-y divide-sp-border")}>
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="text-sm">
                  <span className="font-medium">{short(p.name)}</span>{" "}
                  {p.status === "won" ? `won${p.placing ? ` ${PLACE[p.placing - 1]}` : ""}, +${p.prize}` : "lost"}
                </span>
                <UndoButton p={p} g={g} mine={mine} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {scanning && <Scanner onClose={() => setScanning(false)} onCode={(code) => { setScanning(false); scan.mutate(code); }} />}
    </div>
  );
}

function OpenPlay({ p, g, mine, pinned }: { p: PlayRow; g: Game; mine: Mine; pinned?: boolean }) {
  const result = useAction((v: { result: "won" | "lost"; placing?: number }) => api("POST", `/api/plays/${p.id}/result`, v), {
    onDone: (r) => { if (r.limitedBy) alertLimited(r); },
  });
  const [limited, setLimited] = useState<string | null>(null);
  function alertLimited(r: { prize: number; full: number; limitedBy: string }) {
    setLimited(`${short(p.name)} got ${tokens(r.prize)} instead of ${r.full}: the ${r.limitedBy} is reached.`);
  }
  const byPlacing = g.prizes.length > 1;
  return (
    <div className={cn(CARD, "flex flex-col gap-3 p-4",
      pinned && "max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-30 max-md:rounded-none max-md:border-x-0 max-md:border-b-0")}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">{short(p.name)}</p>
        <UndoButton p={p} g={g} mine={mine} />
      </div>
      {limited && <p className="rounded-md bg-sp-warning-subtle px-3 py-2 text-sm text-sp-warning">{limited}</p>}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${(byPlacing ? Math.min(g.prizes.length, 3) : 1) + 1}, minmax(0, 1fr))` }}>
        {byPlacing
          ? g.prizes.slice(0, 3).map((prize, i) => (
              <Button key={i} size="lg" className="h-14 flex-col gap-0 px-2 leading-tight" disabled={result.isPending}
                onClick={() => result.mutate({ result: "won", placing: i + 1 })}>
                <span>{PLACE[i]}</span><span className="text-xs font-normal">+{prize}</span>
              </Button>
            ))
          : <Button size="lg" className="h-14 text-base" disabled={result.isPending} onClick={() => result.mutate({ result: "won" })}>
              Won +{g.prizes[0]}
            </Button>}
        <Button size="lg" variant="outline" className="h-14 text-base" disabled={result.isPending} onClick={() => result.mutate({ result: "lost" })}>
          Lost
        </Button>
      </div>
      {byPlacing && g.prizes.length > 3 && (
        <div className="flex flex-wrap gap-2">
          {g.prizes.slice(3).map((prize, j) => (
            <Button key={j} variant="outline" disabled={result.isPending} onClick={() => result.mutate({ result: "won", placing: j + 4 })}>
              {PLACE[j + 3]} +{prize}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function UndoButton({ p, g, mine }: { p: PlayRow; g: Game; mine: Mine }) {
  const undo = useAction(() => api("POST", `/api/plays/${p.id}/undo`), { success: "Undone" });
  // Count down against the server's clock, so a phone with the wrong time still shows the right window.
  const skew = useRef(Date.now() - +new Date(mine.now));
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5_000); return () => clearInterval(t); }, []);
  const at = +new Date(p.status === "open" ? p.created_at : p.closed_at!);
  const left = mine.undoMinutes * 60_000 - (Date.now() - skew.current - at);
  if (left <= 0) return null;
  const what = p.status === "open"
    ? { title: `Undo ${short(p.name)}'s play?`, body: p.entry_cost ? `The play is cancelled and ${tokens(p.entry_cost)} go back to them.` : "The play is cancelled." }
    : p.status === "won"
      ? { title: `Undo ${short(p.name)}'s win?`, body: `${p.prize ? `${tokens(p.prize)} are taken back. ` : ""}The play goes back to Playing now so you can pick the right result.` }
      : { title: `Undo ${short(p.name)}'s loss?`, body: "The play goes back to Playing now so you can pick the right result." };
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={undo.isPending}>Undo · {Math.ceil(left / 60_000)} min</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{what.title}</AlertDialogTitle>
          <AlertDialogDescription>{what.body} This is recorded in {g.name}'s history.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={() => undo.mutate()}>Undo</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const s = new QrScanner(video.current!, (r) => {
      if (done.current) return; // the decoder fires several times a second; take the first read only
      done.current = true;
      onCode(r.data);
    }, { preferredCamera: "environment", highlightScanRegion: true, maxScansPerSecond: 8, returnDetailedScanResult: true });
    s.start().catch(() => setError("The camera isn't available. Allow camera access in the browser, or type the player's code."));
    return () => { s.stop(); s.destroy(); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black pt-safe pb-safe" role="dialog" aria-label="Scan player QR code">
      <div className="flex items-center justify-between px-4 py-2 text-white">
        <span className="font-medium">Point at the player's code</span>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close scanner" className="text-white"><X /></Button>
      </div>
      <video ref={video} className="min-h-0 flex-1 object-cover" muted playsInline />
      {error && <p className="m-4 rounded-md bg-sp-danger-subtle px-3 py-2 text-sm text-sp-danger">{error}</p>}
    </div>
  );
}

// ---------- admin setup ----------

type AdminGame = Omit<Game, "plays"> & {
  description: string; managers: { id: number; name: string }[];
  byManager: { name: string; plays: number; wins: number; losses: number; last15: number; awarded: number }[];
};
const EMPTY = { id: 0, name: "", location: "", description: "", entry_cost: "0", prizes: "", player_cap: "", budget: "", open: false, managers: [] as number[] };

export function AdminGames() {
  const games = useQuery<AdminGame[]>({ queryKey: ["/api/admin/games"] });
  const staff = useQuery<{ id: number; name: string; roles: string[] }[]>({ queryKey: ["/api/admin/staff"] });
  const [f, setF] = useState(EMPTY);
  const prizes = f.prizes.split(",").map((x) => x.trim()).filter(Boolean).map(Number);
  const save = useAction(() => api("POST", "/api/admin/games", {
    id: f.id || undefined, name: f.name, location: f.location, description: f.description, open: f.open,
    entry_cost: Number(f.entry_cost), prizes, managers: f.managers,
    player_cap: f.player_cap === "" ? null : Number(f.player_cap), budget: f.budget === "" ? null : Number(f.budget),
  }), { success: f.id ? "Game saved" : "Game added", onDone: () => setF(EMPTY) });
  const edit = (g: AdminGame) => setF({
    id: g.id, name: g.name, location: g.location, description: g.description, entry_cost: String(g.entry_cost),
    prizes: g.prizes.join(", "), player_cap: g.player_cap === null ? "" : String(g.player_cap),
    budget: g.budget === null ? "" : String(g.budget), open: g.open, managers: g.managers.map((m) => m.id),
  });
  const field = (k: keyof typeof EMPTY) => ({ value: f[k] as string, onChange: (e: any) => setF({ ...f, [k]: e.target.value }) });
  const managers = (staff.data ?? []).filter((s) => s.roles.includes("game_manager") || s.roles.includes("admin"));

  return (
    <section className={cn(CARD)}>
      <div className="border-b border-sp-border px-5 py-4"><h2 className="text-xl font-semibold">Games</h2>
        <p className="text-[13px] font-medium text-sp-muted">Awards per manager show how each booth is running. Win rate counts results each manager recorded.</p></div>
      <div className="grid gap-6 py-5 md:px-5 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-4">
          {games.data?.length === 0 && <p className="px-5 text-sp-muted md:px-0">No games yet.</p>}
          {games.data?.map((g) => {
            const plays = g.byManager.reduce((n, m) => n + m.plays, 0);
            return (
              <div key={g.id} className="border-y border-sp-border px-5 py-4 md:rounded-[10px] md:border md:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{g.name} <span className={cn("ml-1 rounded-md px-2 py-0.5 text-xs", g.open ? "bg-sp-success-subtle text-sp-success" : "bg-sp-subtle text-sp-muted")}>{g.open ? "Open" : "Closed"}</span></p>
                    <p className="text-sm text-sp-muted">
                      {g.location || "No location"} · Entry {g.entry_cost} · Prize {g.prizes.join(" / ")}
                      {g.player_cap !== null && ` · Cap ${g.player_cap} per player`} · {g.managers.map((m) => m.name).join(", ") || "No managers"}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => { edit(g); showForm("game-form"); }}>Edit</Button>
                </div>
                <p className="mt-2 text-sm tabular-nums">
                  {plays} plays · awarded {g.awarded}{g.budget !== null ? ` of ${g.budget} budget` : ""}
                </p>
                {g.byManager.length > 0 && (
                  <table className="mt-2 w-full text-sm">
                    <thead className="text-left text-sp-muted"><tr>
                      <th className="py-1 font-medium">Manager</th><th className="py-1 text-right font-medium">Plays</th>
                      <th className="py-1 text-right font-medium">Last 15 min</th><th className="py-1 text-right font-medium">Win rate</th>
                      <th className="py-1 text-right font-medium">Awarded</th></tr></thead>
                    <tbody>{g.byManager.map((m) => (
                      <tr key={m.name} className="border-t border-sp-border tabular-nums">
                        <td className="py-1">{m.name}</td><td className="py-1 text-right">{m.plays}</td><td className="py-1 text-right">{m.last15}</td>
                        <td className="py-1 text-right">{m.wins + m.losses ? `${Math.round((100 * m.wins) / (m.wins + m.losses))}%` : "–"}</td>
                        <td className="py-1 text-right">{m.awarded}</td>
                      </tr>))}</tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
        <form id="game-form" className="flex scroll-mt-4 flex-col gap-3 px-5 md:px-0" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <h3 className="text-lg font-semibold">{f.id ? "Edit game" : "Add a game"}</h3>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Name<Input required {...field("name")} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">Booth or location<Input placeholder="Booth 7" {...field("location")} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Entry cost<Input type="number" min={0} required {...field("entry_cost")} /></label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Description<Input {...field("description")} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Prize
            <Input required placeholder="10, or 10, 5, 2 for placings" {...field("prizes")} />
            <span className="font-normal text-sp-muted">One number for a fixed prize per win. Several numbers for 1st, 2nd, 3rd and so on.</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">Per-player cap<Input type="number" min={0} placeholder="No cap" {...field("player_cap")} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Game budget<Input type="number" min={0} placeholder="No budget" {...field("budget")} /></label>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Game managers</legend>
            {managers.length === 0 && <p className="text-sm text-sp-muted">Create a staff account with the Game manager role first.</p>}
            <div className="flex flex-wrap gap-x-5">
              {managers.map((s) => (
                <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-5 accent-sp-accent" checked={f.managers.includes(s.id)}
                    onChange={(e) => setF({ ...f, managers: e.target.checked ? [...f.managers, s.id] : f.managers.filter((x) => x !== s.id) })} />{s.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex min-h-11 items-center justify-between text-sm font-medium">Open now
            <Switch checked={f.open} onCheckedChange={(v) => setF({ ...f, open: v })} /></label>
          <div className="flex gap-2 max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-sp-border max-md:bg-white max-md:px-5 max-md:py-3">
            {f.id > 0 && <Button type="button" variant="outline" onClick={() => setF(EMPTY)}>Cancel</Button>}
            <Button type="submit" className="flex-1" disabled={save.isPending || prizes.some((n) => !Number.isInteger(n) || n < 0) || prizes.length === 0}>
              {save.isPending ? "Saving…" : f.id ? "Save game" : "Add game"}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
