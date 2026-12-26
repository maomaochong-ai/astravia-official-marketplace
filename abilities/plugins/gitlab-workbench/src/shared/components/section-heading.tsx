import type { ReactNode } from "react";

/** A small uppercase-ish section label with an optional count and right-side action. */
export function SectionHeading({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
    return (
        <div className="flex items-center gap-2 px-3 pt-5 pb-2">
            <h3 className="glw-panel-head m-0 text-[12px] font-semibold text-muted-foreground">{title}</h3>
            {count !== undefined && count > 0 ? <span className="rounded-full bg-muted/60 px-1.5 text-[11px] leading-4 tabular-nums text-muted-foreground">{count}</span> : null}
            {action ? <div className="ml-auto">{action}</div> : null}
        </div>
    );
}
