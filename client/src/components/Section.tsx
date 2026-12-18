import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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
