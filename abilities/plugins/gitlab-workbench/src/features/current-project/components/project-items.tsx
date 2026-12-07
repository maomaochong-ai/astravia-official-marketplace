import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_ITEM_FILTER, type ItemFilter, type ItemKind, type StateCounts, extraFilterCount, fetchStateCounts, parseSearch, statesFor } from "../../../domain/item-filter";
import { type IssueRow, listIssues } from "../../../domain/issues";
import { type LabelRow, listLabels } from "../../../domain/labels";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import type { RemoteTarget } from "../../../domain/instance";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type MemberRow, listMembers } from "../../../domain/project-extras";
import { SelectMenu } from "../../../shared/components/select-menu";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { markFetched, recentlyFetched } from "../../../shared/state/project-refresh-cache";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

const PER_PAGE = 20;
const SEARCH_DEBOUNCE_MS = 250;

type Row = MergeRequestRow | IssueRow;

/**
 * 一个项目的事项列表 —— 活动面板与侧栏共用这一份实现。
 *
 * 只负责「筛 + 列 + 交出去」：点一条由调用方决定是打开弹窗（活动面板）还是打开抽屉（侧栏）。
 * 详情、动作、AI 提示词都在弹窗/抽屉里，避免同一个交互有两套实现。
 */
export function ProjectItems({
    deps,
    target,
    active,
    layout = "inline",
    kind,
    onOpen,
    limit,
    filterRequest,
}: {
    deps: WorkbenchDeps;
    target: RemoteTarget;
    active: boolean;
    layout?: "inline" | "page";
    /** `page` 排布下类型由所在 tab 决定，不给用户切。 */
    kind?: ItemKind;
    onOpen?: (kind: ItemKind, iid: number) => void;
    /** 只显示前 N 条（活动面板首屏用）。 */
    limit?: number;
    /** 外部（统计卡）要求切换筛选：`at` 变化即重新应用。 */
    filterRequest?: { kind: ItemKind; mine: boolean; at: number } | null;
}) {
    const { t, locale } = useTranslation();
    const page = layout === "page";
    const [filter, setFilter] = useState<ItemFilter>(kind ? { ...DEFAULT_ITEM_FILTER, kind } : DEFAULT_ITEM_FILTER);
    const [items, setItems] = useState<Row[]>([]);
    const [counts, setCounts] = useState<StateCounts | null>(null);
    const [labels, setLabels] = useState<LabelRow[]>([]);
    const [members, setMembers] = useState<MemberRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const popover = useRef<HTMLDivElement | null>(null);

    const activeKind = kind ?? filter.kind;

    useEffect(() => {
        if (kind) setFilter((current) => ({ ...current, kind }));
    }, [kind]);

    // 统计卡点数字：切类型与「只看我的」，并回到打开状态（否则会停在已关闭上看到空列表）。
    useEffect(() => {
        if (!filterRequest || kind) return;
        setFilter((current) => ({ ...current, kind: filterRequest.kind, mine: filterRequest.mine, state: "opened" }));
    }, [filterRequest?.at, kind]);

    const parsed = useMemo(() => parseSearch(filter.search), [filter.search]);
    const effectiveLabels = filter.labels || parsed.label;
    const effectiveAssignee = filter.assignee || parsed.assignee;
    const effectiveAuthor = filter.mine ? "" : parsed.author;

    const load = useCallback(async () => {
        const key = `${target.host}:${target.path}:${activeKind}:${filter.state}`;
        if (items.length && recentlyFetched(key)) return;
        setLoading(true);
        setError(null);
        try {
            const common = {
                state: filter.state,
                scope: filter.mine ? ("assigned_to_me" as const) : ("all" as const),
                search: parsed.text.trim() || undefined,
                labels: effectiveLabels || undefined,
                assigneeUsername: effectiveAssignee || undefined,
                authorUsername: effectiveAuthor || filter.author || undefined,
                orderBy: filter.orderBy,
                sort: filter.sort,
                perPage: PER_PAGE,
            };
            if (activeKind === "issue") {
                const result = await listIssues(deps.client, target.host, target.path, {
                    ...common,
                    // Issue 没有 merged：类型切换时上层已经把状态收回到 opened。
                    state: filter.state === "merged" ? "opened" : filter.state,
                });
                setItems(result.items);
            } else {
                const result = await listMergeRequests(deps.client, target.host, target.path, common);
                setItems(result.items);
            }
            markFetched(key);
        } catch (reason) {
            setError(reason);
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [
        deps.client,
        target.host,
        target.path,
        activeKind,
        filter.state,
        filter.mine,
        filter.author,
        filter.orderBy,
        filter.sort,
        parsed.text,
        effectiveLabels,
        effectiveAssignee,
        effectiveAuthor,
    ]);

    // 去抖只给搜索；状态/筛选切换立刻生效。
    useEffect(() => {
        const timer = setTimeout(() => void load(), filter.search ? SEARCH_DEBOUNCE_MS : 0);
        return () => clearTimeout(timer);
    }, [load, filter.search]);

    // 条数随「搜索 / 我的 / 标签 / 负责人」变化，状态分段本身不参与。
    // 三态计数是三次请求，跟着搜索一起防抖。
    useEffect(() => {
        let live = true;
        const timer = setTimeout(
            () => {
                void fetchStateCounts(deps.client, target.host, target.path, {
                    ...filter,
                    kind: activeKind,
                    state: "all",
                    search: parsed.text,
                    labels: effectiveLabels,
                    assignee: effectiveAssignee,
                }).then((next) => {
                    if (live) setCounts(next);
                });
            },
            parsed.text ? SEARCH_DEBOUNCE_MS : 0,
        );
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [deps.client, target.host, target.path, activeKind, filter.mine, parsed.text, effectiveLabels, effectiveAssignee]);

    // 标签与成员只取一次：它们是下拉的数据源。
    useEffect(() => {
        let live = true;
        void Promise.all([listLabels(deps.client, target.host, target.path), listMembers(deps.client, target.host, target.path, { perPage: 100 })])
            .then(([labelRows, memberPage]) => {
                if (!live) return;
                setLabels(labelRows);
                setMembers(memberPage.items);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path]);

    useEffect(() => {
        if (!active) return;
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, target.host, target.path]);

    useEffect(() => {
        if (!filtersOpen) return;
        const onDown = (event: MouseEvent) => {
            if (popover.current && !popover.current.contains(event.target as Node)) setFiltersOpen(false);
        };
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [filtersOpen]);

    const states = statesFor(activeKind).map((value) => ({
        value,
        label: t(`mr.state.${value}`),
        count: value === "opened" ? (counts?.opened ?? null) : value === "merged" ? (counts?.merged ?? null) : value === "closed" ? (counts?.closed ?? null) : (counts?.all ?? null),
    }));

    // 标签下拉 = 项目标签接口 + 已加载条目上出现的标签：老实例的 /labels 可能返回不全。
    const labelOptions = useMemo(() => {
        const seen = new Set(labels.map((label) => label.name));
        for (const item of items) {
            for (const name of item.labels ?? []) seen.add(typeof name === "string" ? name : ((name as { name?: string }).name ?? ""));
        }
        return [...seen].filter(Boolean).sort((a, b) => a.localeCompare(b));
    }, [labels, items]);

    const extra = extraFilterCount(filter);
    const shown = limit ? items.slice(0, limit) : items;

    return (
        <section className="flex flex-col gap-1.5" aria-label={t("items.title")}>
            <div className="flex items-center gap-1">
                {page ? (
                    <div className="flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5">
                        {states.map((entry) => (
                            <button
                                key={entry.value}
                                type="button"
                                aria-pressed={filter.state === entry.value}
                                onClick={() => setFilter((current) => ({ ...current, state: entry.value }))}
                                className={`h-6 rounded-md px-2 text-[11px] ${filter.state === entry.value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                            >
                                {entry.label}
                                {entry.count !== null ? <span className="ml-1 tabular-nums opacity-60">{entry.count}</span> : null}
                            </button>
                        ))}
                    </div>
                ) : null}
                <span className="flex-1" />
                <div ref={popover} className="relative">
                    <button
                        type="button"
                        onClick={() => setFiltersOpen((value) => !value)}
                        aria-expanded={filtersOpen}
                        aria-label={t("items.filters")}
                        title={t("items.filters")}
                        className={`relative inline-flex size-6 items-center justify-center rounded-md hover:bg-accent ${extra ? "text-foreground" : "text-muted-foreground"}`}
                    >
                        <span aria-hidden="true" className="icon-[solar--filter-linear] size-3.5" />
                        {extra ? <span className="absolute -top-0.5 -right-0.5 flex size-3 items-center justify-center rounded-full bg-primary text-[8px] font-semibold text-primary-foreground">{extra}</span> : null}
                    </button>
                    {filtersOpen ? (
                        <div role="dialog" aria-label={t("items.filters")} className="absolute right-0 z-40 mt-1 w-64 rounded-xl border border-border/60 bg-popover/95 p-2 shadow-xl backdrop-blur-xl">
                            {!kind ? (
                                <FilterRow label={t("items.filter.state")}>
                                    <SelectMenu
                                        label={t("items.filter.state")}
                                        value={filter.state}
                                        options={states.map((entry) => ({ value: entry.value, label: entry.count !== null ? `${entry.label} (${entry.count})` : entry.label }))}
                                        onChange={(next) => setFilter((current) => ({ ...current, state: next as ItemFilter["state"] }))}
                                    />
                                </FilterRow>
                            ) : null}
                            {!kind ? (
                                <FilterRow label={t("items.filter.kind")}>
                                    <SelectMenu
                                        label={t("items.filter.kind")}
                                        value={filter.kind}
                                        options={[
                                            { value: "mr", label: t("items.kind.mr") },
                                            { value: "issue", label: t("items.kind.issue") },
                                        ]}
                                        onChange={(next) => {
                                            const nextKind = next as ItemKind;
                                            setFilter((current) => ({
                                                ...current,
                                                kind: nextKind,
                                                state: nextKind === "issue" && current.state === "merged" ? "opened" : current.state,
                                            }));
                                        }}
                                    />
                                </FilterRow>
                            ) : null}
                            <FilterRow label={t("items.filter.label")}>
                                <SelectMenu
                                    label={t("items.filter.label")}
                                    value={filter.labels}
                                    options={[{ value: "", label: t("items.filter.anyLabel") }, ...labelOptions.map((name) => ({ value: name, label: name, dot: labels.find((label) => label.name === name)?.color }))]}
                                    onChange={(next) => setFilter((current) => ({ ...current, labels: next }))}
                                />
                            </FilterRow>
                            <FilterRow label={t("items.filter.assignee")}>
                                <SelectMenu
                                    label={t("items.filter.assignee")}
                                    value={filter.assignee}
                                    options={[{ value: "", label: t("items.filter.anyone") }, ...members.map((member) => ({ value: member.username, label: `@${member.username}` }))]}
                                    onChange={(next) => setFilter((current) => ({ ...current, assignee: next }))}
                                />
                            </FilterRow>
                            <FilterRow label={t("items.filter.author")}>
                                <SelectMenu
                                    label={t("items.filter.author")}
                                    value={filter.author}
                                    options={[{ value: "", label: t("items.filter.anyone") }, ...members.map((member) => ({ value: member.username, label: `@${member.username}` }))]}
                                    onChange={(next) => setFilter((current) => ({ ...current, author: next }))}
                                />
                            </FilterRow>
                            {!kind ? (
                                <FilterRow label={t("items.filter.sort")}>
                                    <SelectMenu
                                        label={t("items.filter.sort")}
                                        value={`${filter.orderBy}:${filter.sort}`}
                                        options={[
                                            { value: "updated_at:desc", label: t("items.sort.updatedDesc") },
                                            { value: "updated_at:asc", label: t("items.sort.updatedAsc") },
                                            { value: "created_at:desc", label: t("items.sort.createdDesc") },
                                            { value: "created_at:asc", label: t("items.sort.createdAsc") },
                                        ]}
                                        onChange={(next) => {
                                            const [orderBy, sort] = next.split(":");
                                            setFilter((current) => ({
                                                ...current,
                                                orderBy: orderBy === "created_at" ? "created_at" : "updated_at",
                                                sort: sort === "asc" ? "asc" : "desc",
                                            }));
                                        }}
                                    />
                                </FilterRow>
                            ) : null}
                            <label className="mt-1 flex items-center gap-1.5 text-[11px] text-foreground">
                                <input type="checkbox" checked={filter.mine} onChange={(event) => setFilter((current) => ({ ...current, mine: event.target.checked }))} />
                                {t("items.mine")}
                            </label>
                        </div>
                    ) : null}
                </div>
            </div>

            <input
                value={filter.search}
                onChange={(event) => setFilter((current) => ({ ...current, search: event.target.value }))}
                placeholder={t("items.searchHint")}
                aria-label={t("items.search")}
                className="h-7 rounded-md border border-border/40 bg-muted/40 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            {extra || parsed.author || parsed.label || parsed.assignee ? (
                <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    {parsed.author ? <Chip label={`author:${parsed.author}`} /> : null}
                    {parsed.label ? <Chip label={`label:${parsed.label}`} /> : null}
                    {parsed.assignee ? <Chip label={`assignee:${parsed.assignee}`} /> : null}
                    {filter.labels ? <Chip label={filter.labels} /> : null}
                    {filter.assignee ? <Chip label={`@${filter.assignee}`} /> : null}
                    {filter.author ? <Chip label={`author:${filter.author}`} /> : null}
                    {filter.mine ? <Chip label={t("items.mine")} /> : null}
                    <button type="button" onClick={() => setFilter({ ...DEFAULT_ITEM_FILTER, kind: activeKind, state: filter.state })} className="ml-auto hover:text-foreground">
                        {t("items.clear")}
                    </button>
                </div>
            ) : null}

            {error ? (
                <p className="m-0 px-1 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
            ) : loading && !items.length ? (
                <InboxSkeleton rows={page ? 6 : 3} />
            ) : shown.length ? (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {shown.map((item) => {
                        const iid = item.iid;
                        const author = "author" in item ? item.author?.username : undefined;
                        const pipeline = "head_pipeline" in item ? item.head_pipeline : null;
                        return (
                            <li key={`${activeKind}-${iid}`}>
                                <button
                                    type="button"
                                    onClick={() => onOpen?.(activeKind, iid)}
                                    className="flex w-full items-start gap-2 rounded-lg bg-card/20 px-2 py-1.5 text-left backdrop-blur-sm transition-colors hover:bg-accent/40"
                                >
                                    <span
                                        aria-hidden="true"
                                        className={`mt-0.5 size-3.5 shrink-0 ${activeKind === "mr" ? "icon-[solar--git-pull-request-linear] text-violet-500" : "icon-[solar--clipboard-list-linear] text-sky-500"}`}
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] text-foreground">{item.title}</span>
                                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="shrink-0 tabular-nums">#{iid}</span>
                                            {author ? <span className="truncate">· @{author}</span> : null}
                                            {item.updated_at ? <span className="shrink-0">· {relativeTime(item.updated_at, locale)}</span> : null}
                                            {item.state !== "opened" ? <span className="shrink-0">· {t(`mr.state.${item.state === "closed" ? "closed" : "merged"}`)}</span> : null}
                                        </span>
                                    </span>
                                    {pipeline ? <StatusPill tone={pipelineTone(pipeline.status)} label={t(`pipeline.status.${pipeline.status}`)} /> : null}
                                    <span aria-hidden="true" className="mt-0.5 shrink-0 icon-[solar--alt-arrow-right-linear] size-3 text-muted-foreground" />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="m-0 flex items-center gap-1.5 px-1 py-1 text-[11px] text-muted-foreground">
                    <span aria-hidden="true" className="icon-[solar--check-circle-linear] size-3.5 shrink-0 text-emerald-500" />
                    {t(activeKind === "mr" ? "items.empty.mr" : "items.empty.issue")}
                    {filter.state === "opened" ? (
                        <button type="button" onClick={() => setFilter((current) => ({ ...current, state: "all" }))} className="ml-0.5 underline decoration-dotted hover:text-foreground">
                            {t("items.empty.viewAll")}
                        </button>
                    ) : null}
                </p>
            )}

            {limit && items.length > limit ? (
                <button
                    type="button"
                    onClick={() => {
                        deps.store.openProject(`${target.host}:${target.path}`);
                        deps.openWorkbench();
                    }}
                    className="self-start rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                    {t("items.showAll", { count: items.length })}
                </button>
            ) : null}
        </section>
    );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-center gap-2 py-0.5">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground">{label}</span>
            <span className="min-w-0 flex-1">{children}</span>
        </div>
    );
}

function Chip({ label }: { label: string }) {
    return <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">{label}</span>;
}
