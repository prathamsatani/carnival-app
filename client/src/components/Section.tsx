import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

/**
 * First / Previous / page box / Next / Last under a table. Type a page number and press Enter (or leave the box) to
 * jump there. Hidden when everything fits on one page, and on paper.
 */
export function Pager({ page, total, onPage, size = PAGE_SIZE, className }: {
  page: number; total: number; onPage: (page: number) => void; size?: number; className?: string;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  /** Goes to page n, clamped to 1..pages; a box that can't be read snaps back to the current page. */
  const jump = (input: HTMLInputElement) => {
    const v = Math.floor(Number(input.value));
    const n = input.value.trim() === "" || !Number.isFinite(v) ? page : Math.min(pages, Math.max(1, v));
    if (n !== page) onPage(n); else input.value = String(page);
  };
  const btn = "min-h-11 md:min-h-8";
  return (
    <nav aria-label="Pages" className={cn("flex flex-wrap items-center justify-between gap-3 py-3 text-sm print:hidden", className)}>
      <span className="tabular-nums text-sp-muted">{(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}</span>
      <div className="flex items-center gap-1.5">
        <Button variant="outline" size="sm" className={btn} disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page"><ChevronsLeft aria-hidden /></Button>
        <Button variant="outline" size="sm" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft aria-hidden className="sm:hidden" /><span className="max-sm:sr-only">Previous</span>
        </Button>
        <form noValidate className="flex items-center gap-1.5 tabular-nums" onSubmit={(e) => { e.preventDefault(); jump(e.currentTarget.elements.namedItem("page") as HTMLInputElement); }}>
          <span className="max-sm:sr-only">Page</span>
          {/* Keyed by page, so the box shows the new page after any move. */}
          <Input key={page} name="page" type="number" inputMode="numeric" min={1} max={pages} defaultValue={page}
            aria-label={`Page number, 1 to ${pages}`} onBlur={(e) => jump(e.currentTarget)}
            className="h-11 w-16 px-2 text-center md:h-8" />
          <span>of {pages}</span>
        </form>
        <Button variant="outline" size="sm" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          <span className="max-sm:sr-only">Next</span><ChevronRight aria-hidden className="sm:hidden" />
        </Button>
        <Button variant="outline" size="sm" className={btn} disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page"><ChevronsRight aria-hidden /></Button>
      </div>
    </nav>
  );
}
