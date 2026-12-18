import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** The one card look; add padding next to it, e.g. cn(CARD, "p-5"). */
export const CARD = "overflow-hidden rounded-[14px] border border-sp-border bg-white shadow-sp-card";

/** Figma form/detail card: serif Heading/20 row (with optional action) over a body. */
export function Section({ title, info, description, action, children, bodyClass = "p-5", className }: {
  title: ReactNode;
  /** An (i) `InfoTip` beside the title, for an explanation that would otherwise be the description (C4, W13). */
  info?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  bodyClass?: string;
  className?: string;
}) {
  return (
    <section className={cn(CARD, className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sp-border px-5 py-4">
        <div className="flex flex-col gap-0.5">
          {info ? (
            <div className="flex items-center gap-1">
              <h2 className="text-xl font-semibold leading-7 text-sp-text">{title}</h2>
              {info}
            </div>
          ) : <h2 className="text-xl font-semibold leading-7 text-sp-text">{title}</h2>}
          {description && <p className="text-[13px] font-medium leading-[18px] text-sp-muted">{description}</p>}
        </div>
        {action}
      </div>
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export const PAGE_SIZE = 10;

/** A page number that goes back to 1 whenever `filters` changes, so a new filter never opens on an empty page. */
export function usePage(filters: string) {
  const [s, set] = useState({ filters, page: 1 });
  return [s.filters === filters ? s.page : 1, (page: number) => set({ filters, page })] as const;
}

/** The rows on `page` of a list held in full on the client. Clamped, so a list that shrinks never shows an empty page. */
export function pageOf<T>(rows: T[], page: number) {
  const p = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
  return { page: p, start: (p - 1) * PAGE_SIZE, rows: rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE) };
}

/** Previous / Next under a table. Hidden when everything fits on one page, and on paper. */
export function Pager({ page, total, onPage, size = PAGE_SIZE, className }: {
  page: number; total: number; onPage: (page: number) => void; size?: number; className?: string;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className={cn("flex flex-wrap items-center justify-between gap-3 py-3 text-sm print:hidden", className)}>
      <span className="tabular-nums text-sp-muted">{(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="min-h-11 md:min-h-8" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="tabular-nums" aria-current="page">Page {page} of {pages}</span>
        <Button variant="outline" size="sm" className="min-h-11 md:min-h-8" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}
