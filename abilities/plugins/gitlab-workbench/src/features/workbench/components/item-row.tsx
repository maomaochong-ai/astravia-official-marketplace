import { useTranslation } from "@astravia-org/plugin-sdk";
import { cn } from "@astravia-org/ui";
import { memo, useEffect, useRef, useState, type ReactElement } from "react";
import type { WorkItem } from "../../../domain/work-item";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { CiBadge, ItemKindIcon, LabelChip } from "../../../shared/components/item-kind-icon";

/**
 * 一行条目。三处列表（收件箱 / 看板 / 仓库）共用。
 *
 * 与 GitHub 插件的行一一对应：图标、标题、右侧 CI 与评论数、下面一行是「编号 · 作者 · 时间 ·
 * 原因 · 标签」。`content-visibility` 让长列表滚动与重渲染都便宜。
 */
export const ItemRow = memo(function ItemRow({
    item,
    selected,
    hideRepo,
    onSelect,
    onPreview,
    onOpen,
}: {
    item: WorkItem;
    selected: boolean;
    /** 单仓库列表里项目名是噪音，只留 `!12`。 */
    hideRepo?: boolean;
    onSelect: (item: WorkItem) => void;
    /** 右键菜单的「预览」：交给 global slot 里的 ProjectPreviewHost。 */
    onPreview?: (item: WorkItem) => void;
    /** 右键菜单的「在 GitLab 打开」。 */
    onOpen?: (item: WorkItem) => void;
}): ReactElement {
    const { t, locale } = useTranslation();
    const finished = item.state !== "open";
    const marker = item.kind === "mr" ? `!${item.number}` : `#${item.number}`;
    const rowRef = useRef<HTMLDivElement | null>(null);
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
    useEffect(() => {
        if (!menu) return;
        const close = (event: MouseEvent) => {
            if (rowRef.current && !rowRef.current.contains(event.target as Node)) setMenu(null);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMenu(null);
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", onKey);
        };
    }, [menu]);
    return (
        <div
            ref={rowRef}
            className="relative"
            onContextMenu={(event) => {
                event.preventDefault();
                const rect = rowRef.current?.getBoundingClientRect();
                if (!rect) return;
                setMenu({ x: Math.max(0, Math.min(event.clientX - rect.left, rect.width - 168)), y: event.clientY - rect.top });
            }}
        >
        <button
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(item)}
            className={cn(
                "glw-row flex w-full items-start gap-3 px-3 py-2.5 text-left [contain-intrinsic-size:auto_62px] [content-visibility:auto]",
                selected ? "bg-accent" : "hover:bg-accent/45",
            )}
        >
            <span className="pt-0.5">
                <ItemKindIcon kind={item.kind} state={item.state} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-start gap-2">
                    <span className={cn("min-w-0 flex-1 text-[13.5px] leading-[1.45] font-semibold tracking-[-0.01em]", finished ? "text-foreground/70" : "text-foreground")}>{item.title}</span>
                    <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        {finished ? null : <CiBadge status={item.ci} />}
                        {item.comments > 0 ? (
                            <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground tabular-nums">
                                <span aria-hidden="true" className="icon-[solar--chat-round-linear] size-3" />
                                {item.comments}
                            </span>
                        ) : null}
                    </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] leading-[1.45] text-muted-foreground">
                    <span className="tabular-nums">{hideRepo ? marker : `${item.repo}${marker}`}</span>
                    {item.author ? <span>· @{item.author}</span> : null}
                    {item.updatedAt ? <span>· {relativeTime(item.updatedAt, locale)}</span> : null}
                    {item.state === "merged" ? <span className="rounded-full bg-violet-500/12 px-1.5 py-px text-violet-600 dark:text-violet-400">{t("mr.state.merged")}</span> : null}
                    {item.state === "closed" ? <span className="rounded-full bg-red-500/12 px-1.5 py-px text-red-600 dark:text-red-400">{t("mr.state.closed")}</span> : null}
                    {item.reason ? <span className="rounded-full bg-primary/12 px-1.5 py-px text-primary">{t(`inbox.group.${item.reason}`)}</span> : null}
                    {item.reminders && item.reminders > 1 ? <span className="tabular-nums">×{item.reminders}</span> : null}
                    {item.labels.slice(0, 3).map((label) => (
                        <LabelChip key={label.name} label={label} />
                    ))}
                </span>
            </span>
        </button>
        {menu ? (
            <div
                role="menu"
                style={{ left: menu.x, top: menu.y }}
                className="absolute z-50 flex w-44 flex-col gap-0.5 rounded-2xl border border-border/50 bg-popover p-1.5 shadow-xl"
            >
                <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                        setMenu(null);
                        if (onPreview) onPreview(item);
                        else onSelect(item);
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-left text-[12px] leading-5 text-foreground transition-colors hover:bg-accent"
                >
                    {t("preview.open")}
                </button>
                {item.url && onOpen ? (
                    <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                            setMenu(null);
                            onOpen(item);
                        }}
                        className="rounded-lg px-2.5 py-1.5 text-left text-[12px] leading-5 text-foreground transition-colors hover:bg-accent"
                    >
                        {t("common.openInGitlab")}
                    </button>
                ) : null}
            </div>
        ) : null}
        </div>
    );
});
