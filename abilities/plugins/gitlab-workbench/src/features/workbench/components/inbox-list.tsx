import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import type { InboxItem } from "../../../domain/inbox";
import { StatusPill, type PillTone } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";

const GROUP_TONE: Record<InboxItem["group"], PillTone> = {
    review: "running",
    failed: "failed",
    assigned: "neutral",
    mentions: "neutral",
    other: "neutral",
};

/** One to-do row: what it is, which project, and why it is here. */
export function InboxRow({ item, selected, onSelect }: { item: InboxItem; selected: boolean; onSelect: (item: InboxItem) => void }) {
    const { t, locale } = useTranslation();
    const groupLabel = t(`inbox.group.${item.group}`);
    return (
        <button
            type="button"
            onClick={() => onSelect(item)}
            aria-current={selected ? "true" : undefined}
            className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                selected ? "bg-accent" : "hover:bg-accent/45"
            }`}
        >
            <StatusPill tone={GROUP_TONE[item.group]} label={groupLabel} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{item.title}</span>
                    {item.reminders > 1 ? (
                        <span className="shrink-0 rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">×{item.reminders}</span>
                    ) : null}
                </span>
                <span className="flex min-w-0 items-baseline gap-1.5 text-[11px] text-muted-foreground">
                    <span className="truncate">
                        {item.project}
                        {item.iid === null ? "" : `!${item.iid}`}
                    </span>
                    {item.since ? (
                        <>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{relativeTime(item.since, locale)}</span>
                        </>
                    ) : null}
                </span>
            </span>
            <span aria-hidden="true" className={`mt-1 shrink-0 ${item.kind === "mr" ? "icon-[solar--git-pull-request-linear]" : "icon-[solar--clipboard-list-linear]"} size-4 text-muted-foreground/70`} />
        </button>
    );
}

/** The inbox itself; empty and failed states are handled by the page. */
export function InboxList({ items, selectedKey, onSelect }: { items: readonly InboxItem[]; selectedKey: string | null; onSelect: (item: InboxItem) => void }) {
    const [query, setQuery] = useState("");
    const { t } = useTranslation();
    const filtered = query.trim()
        ? items.filter((item) => `${item.title} ${item.project} ${item.author?.username ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
        : items;

    return (
        <div className="flex min-h-0 flex-col gap-2">
            {items.length > 3 ? (
                <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("inbox.search")}
                    aria-label={t("inbox.search")}
                    className="mx-3 h-8 rounded-md bg-muted/60 px-2.5 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
            ) : null}
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {filtered.map((item) => (
                    <li key={item.key}>
                        <InboxRow item={item} selected={selectedKey === item.key} onSelect={onSelect} />
                    </li>
                ))}
            </ul>
        </div>
    );
}
