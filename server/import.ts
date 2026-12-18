import * as XLSX from "xlsx";
import { mobileKey } from "../shared/phone";

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 5000;

export type Candidate = { id: number; full_name: string; mobile_key: string; approved: boolean };
export type PreviewRow = {
  row: number; name: string; mobile: string;
  status: "matched" | "new" | "decide" | "rejected";
  reason?: string; attendeeId?: number; candidates?: { id: number; name: string }[];
};

/** Reads the first sheet of a .csv or .xlsx. Formulas come back as their stored values, never evaluated. */
export function readSheet(buf: Buffer): { name: string; mobile: string }[] {
  if (buf.length > MAX_BYTES) throw new Error("File is over 2 MB");
  const wb = XLSX.read(buf, { type: "buffer", cellFormula: false, cellHTML: false, sheetRows: MAX_ROWS + 2 });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false });
  if (raw.length > MAX_ROWS) throw new Error(`File has more than ${MAX_ROWS} rows`);
  return raw.map((r) => {
    const lower = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase(), String(v).trim()]));
    return { name: lower.name ?? "", mobile: lower.mobile ?? "" };
  });
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function classify(rows: { name: string; mobile: string }[], people: Candidate[]): PreviewRow[] {
  const byMobile = new Map<string, Candidate[]>();
  for (const p of people) byMobile.set(p.mobile_key, [...(byMobile.get(p.mobile_key) ?? []), p]);
  const seen = new Set<string>();
  return rows.map(({ name, mobile }, i) => {
    const base = { row: i + 2, name, mobile }; // row 1 is the header
    const key = mobileKey(mobile);
    if (!name) return { ...base, status: "rejected", reason: "Missing name" };
    if (!key) return { ...base, status: "rejected", reason: "Invalid mobile number" };
    const dup = `${key}|${norm(name)}`;
    if (seen.has(dup)) return { ...base, status: "rejected", reason: "Duplicate of an earlier row" };
    seen.add(dup);
    const matches = byMobile.get(key) ?? [];
    if (matches.length === 0) return { ...base, status: "new" };
    if (matches.length === 1) return { ...base, status: "matched", attendeeId: matches[0].id };
    const byName = matches.filter((m) => norm(m.full_name) === norm(name));
    if (byName.length === 1) return { ...base, status: "matched", attendeeId: byName[0].id };
    return { ...base, status: "decide", candidates: matches.map((m) => ({ id: m.id, name: m.full_name })) };
  });
}
