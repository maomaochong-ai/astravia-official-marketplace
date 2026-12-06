import type { ReactNode } from "react";

/** Centred message with an optional action; used where a list would otherwise be blank. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
    return (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center" role="status">
            <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-8 text-muted-foreground/60" />
            <p className="m-0 text-sm font-medium text-foreground">{title}</p>
            {children ? <p className="m-0 max-w-sm text-xs leading-relaxed text-muted-foreground">{children}</p> : null}
            {action ? <div className="mt-1">{action}</div> : null}
        </div>
    );
}
