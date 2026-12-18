import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { api, useAction } from "@/lib/api";
import { CARD, Section } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn, showForm } from "@/lib/utils";

type Place = { id: number | string; name: string; type: string; description: string; location: string; hours: string; open: boolean };
type Guide = { places: Place[]; mapVersion: number };

export const PLACE_TYPES: [string, string][] = [
  ["game", "Games"], ["food", "Food"], ["desk", "Desk"], ["stage", "Stage"], ["restrooms", "Restrooms"], ["first_aid", "First aid"], ["other", "Other"],
];

export function GuidePage() {
  const g = useQuery<Guide>({ queryKey: ["/api/guide"] });
  const [openOnly, setOpenOnly] = useState(false);
  const places = (g.data?.places ?? []).filter((p) => !openOnly || p.open);
  const mapUrl = g.data?.mapVersion ? `/api/guide/map?v=${g.data.mapVersion}` : null;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Guide</h1>
      <div className="flex gap-2" role="group" aria-label="Show">
        {[[false, "Everything"], [true, "Open now"]].map(([v, label]) => (
          <button key={String(v)} type="button" onClick={() => setOpenOnly(v as boolean)} aria-pressed={openOnly === v}
            className={cn("min-h-11 rounded-full border px-4 text-sm font-medium",
              openOnly === v ? "border-sp-accent bg-sp-accent-subtle text-sp-accent" : "border-sp-border bg-white text-sp-text-secondary")}>
            {label as string}
          </button>
        ))}
      </div>
      {g.isLoading && <Skeleton className="h-40 w-full" />}
      {g.data && places.length === 0 && <p className={cn(CARD, "p-5 text-sp-muted")}>{openOnly ? "Nothing is open right now." : "Nothing listed yet."}</p>}
      {PLACE_TYPES.map(([type, label]) => {
        const group = places.filter((p) => p.type === type);
        if (!group.length) return null;
        return (
          <section key={type} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{label}</h2>
            <ul className={cn(CARD, "divide-y divide-sp-border")}>
              {group.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">{p.name}</p>
                    {p.location && <p className="flex items-center gap-1 text-sm text-sp-text-secondary"><MapPin aria-hidden className="size-4" />{p.location}</p>}
                    {p.description && <p className="text-sm text-sp-muted">{p.description}</p>}
                    {p.hours && <p className="text-sm text-sp-muted">{p.hours}</p>}
                  </div>
                  <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-sm font-medium",
                    p.open ? "bg-sp-success-subtle text-sp-success" : "bg-sp-subtle text-sp-muted")}>{p.open ? "Open" : "Closed"}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {mapUrl && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Map</h2>
          {/* A plain link to the image: the phone's own viewer pinches to zoom far better than anything in the page. */}
          <a href={mapUrl} target="_blank" rel="noopener" className={cn(CARD, "block")}>
            <img src={mapUrl} alt="Venue map. Location labels like B4 match the markers on it." className="w-full" />
            <span className="block p-3 text-center text-sm font-medium text-sp-accent">Open the map full screen to zoom</span>
          </a>
        </section>
      )}
    </div>
  );
}

// ---------- admin ----------

const EMPTY = { id: 0, name: "", type: "food", description: "", location: "", hours: "", open: true };

export function AdminPlaces() {
  const g = useQuery<Guide>({ queryKey: ["/api/guide"] });
  const [f, setF] = useState(EMPTY);
  const save = useAction(() => api("POST", "/api/admin/places", { ...f, id: f.id || undefined }), {
    success: f.id ? "Place saved" : "Place added", onDone: () => setF(EMPTY),
  });
  const toggle = useAction((v: { id: number; open: boolean }) => api("POST", `/api/admin/places/${v.id}/open`, { open: v.open }));
  const remove = useAction((id: number) => api("POST", `/api/admin/places/${id}/delete`), { success: "Place removed" });
  const upload = useAction(async (file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return api("POST", "/api/admin/map", { data: btoa(bin) });
  }, { success: "Map uploaded" });
  const field = (k: keyof typeof EMPTY) => ({ value: f[k] as string, onChange: (e: any) => setF({ ...f, [k]: e.target.value }) });
  const own = (g.data?.places ?? []).filter((p) => typeof p.id === "number");
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <Section title="Guide and map" description="Games are listed automatically from the game setup. Location labels should match markers drawn on the map.">
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-4">
          <ul className="divide-y divide-sp-border rounded-[10px] border border-sp-border">
            {own.length === 0 && <li className="p-4 text-sp-muted">No places yet.</li>}
            {own.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-sm text-sp-muted">{PLACE_TYPES.find((t) => t[0] === p.type)?.[1]}{p.location && ` · ${p.location}`}{p.hours && ` · ${p.hours}`}</p>
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm">{p.open ? "Open" : "Closed"}
                  <Switch checked={p.open} onCheckedChange={(v) => toggle.mutate({ id: p.id as number, open: v })} aria-label={`${p.name} open`} /></label>
                <Button variant="outline" size="sm" onClick={() => { setF({ ...EMPTY, ...p, id: p.id as number }); showForm("place-form"); }}>Edit</Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button variant="ghost" size="sm">Remove</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {p.name}?</AlertDialogTitle>
                      <AlertDialogDescription>It disappears from every attendee's guide.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove.mutate(p.id as number)}>Remove</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Venue map {g.data?.mapVersion ? "(uploaded)" : "(none yet)"}</p>
            {g.data?.mapVersion ? <img src={`/api/guide/map?v=${g.data.mapVersion}`} alt="Current venue map" className="max-h-64 w-fit rounded-md border border-sp-border" /> : null}
            <input type="file" accept="image/png,image/jpeg" disabled={upload.isPending} aria-label="Upload venue map (PNG or JPG, up to 5 MB)"
              className="min-h-11 text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-sp-border-strong file:bg-white file:px-4"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate(file); e.target.value = ""; }} />
            <p className="text-sm text-sp-muted">PNG or JPG, up to 5 MB. A new upload replaces the old map.</p>
          </div>
        </div>
        <form id="place-form" className="flex scroll-mt-4 flex-col gap-3" onSubmit={submit}>
          <h3 className="text-lg font-semibold">{f.id ? "Edit place" : "Add a place"}</h3>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Name<Input required {...field("name")} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Type
            <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="min-h-11 rounded-md border border-sp-border bg-white px-3 text-base md:min-h-9 md:text-sm">
              {PLACE_TYPES.filter((t) => t[0] !== "game").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">Location label<Input placeholder="B4" {...field("location")} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Hours<Input placeholder="7 to 10 PM" {...field("hours")} /></label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Description<Input {...field("description")} /></label>
          <div className="flex gap-2 max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-sp-border max-md:bg-white max-md:px-5 max-md:py-3">
            {f.id > 0 && <Button type="button" variant="outline" onClick={() => setF(EMPTY)}>Cancel</Button>}
            <Button type="submit" className="flex-1" disabled={save.isPending}>{save.isPending ? "Saving…" : f.id ? "Save place" : "Add place"}</Button>
          </div>
        </form>
      </div>
    </Section>
  );
}
