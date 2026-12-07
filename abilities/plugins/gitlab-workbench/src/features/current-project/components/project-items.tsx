import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_ITEM_FILTER, type ItemFilter, type ItemKind, type StateCounts, extraFilterCount, fetchStateCounts, parseSearch, statesFor } from "../../../domain/item-filter";
import { type IssueRow, listIssues } from "../../../domain/issues";
import { type LabelRow, listLabels } from "../../../domain/labels";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import type { RemoteTarget } from "../../../domain/instance";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type MemberRow, listMembers } from "../../../domain/project-extras";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

const PER_PAGE = 20;
/** 面板里所有下拉共用一个类名，避免看起来像两套控件。 */
const SELECT_CLASS = "h-6 w-full rounded-md border border-border/50 bg-muted/50 px-1.5 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
const SEARCH_DEBOUNCE_MS = 250;

type Row = MergeRequestRow | IssueRow;

/**
 * 活动面板里的「这个仓库有什么待办」。
 *
 * 对齐 GitHub 插件的仓库浏览：状态分段带条数、`author:` / `label:` / `assignee:` 词法搜索、
 * 筛选弹层（类型 / 标签 / 负责人 / 排序 / 只看我的）。差异是这里没有本地缓存层，条数直接读
 * `X-Total`，所以筛选一变就重算。
 */
export function ProjectItems({ deps, target, active }: { deps: WorkbenchDeps; target: RemoteTarget; active: boolean }) {
    const { t, locale } = useTranslation();
    const [filter, setFilter] = useState<ItemFilter>(DEFAULT_ITEM_FILTER);
    const [items, setItems] = useState<Row[]>([]);
    const [counts, setCounts] = useState<StateCounts | null>(null);
    const [labels, setLabels] = useState<LabelRow[]>([]);
    const [members, setMembers] = useState<MemberRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const popover = useRef<HTMLDivElement | null>(null);

    const parsed = useMemo(() => parseSearch(filter.search), [filter.search]);
    const effectiveLabels = filter.labels || parsed.label;
    const effectiveAssignee = filter.assignee || parsed.assignee;
    const effectiveAuthor = filter.mine ? "" : parsed.author;

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const common = {
                state: filter.state,
                scope: filter.mine ? ("assigned_to_me" as const) : ("all" as const),
                search: parsed.text.trim() || undefined,
                labels: effectiveLabels || undefined,
                assigneeUsername: effectiveAssignee || undefined,
                // 作者：搜索里的 `author:` 词法优先，其次是下拉里选的。
                authorUsername: effectiveAuthor || filter.author || undefined,
                orderBy: filter.orderBy,
                sort: filter.sort,
                perPage: PER_PAGE,
            };
            if (filter.kind === "issue") {
                const page = await listIssues(deps.client, target.host, target.path, {
                    ...common,
                    // Issue 没有 merged：类型切换时上层已经把状态收回到 opened。
                    state: filter.state === "merged" ? "opened" : filter.state,
                });
                setItems(page.items);
            } else {
                const page = await listMergeRequests(deps.client, target.host, target.path, common);
                setItems(page.items);
            }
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
        filter.kind,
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
    // 三态计数是三次请求，所以跟着搜索一起防抖：不然每敲一个字打三次。
    useEffect(() => {
        let live = true;
        const timer = setTimeout(
            () => {
                void fetchStateCounts(deps.client, target.host, target.path, {
                    ...filter,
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
    }, [deps.client, target.host, target.path, filter.kind, filter.mine, parsed.text, effectiveLabels, effectiveAssignee]);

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

    const states = statesFor(filter.kind).map((value) => ({
        value,
        label: t(`mr.state.${value}`),
        count: value === "opened" ? (counts?.opened ?? null) : value === "merged" ? (counts?.merged ?? null) : value === "closed" ? (counts?.closed ?? null) : (counts?.all ?? null),
    }));
    // 标签下拉 = 项目标签接口 + 已加载条目上出现的标签：老实例的 /labels 可能返回不全。
    const labelOptions = useMemo(() => {
        const seen = new Set(labels.map((label) => label.name));
        for (const item of items) {
            for (const name of item.labels ?? []) seen.add(typeof name === "string" ? name : (name as { name?: string }).name ?? "");
        }
        return [...seen].filter(Boolean).sort((a, b) => a.localeCompare(b));
    }, [labels, items]);

    const extra = extraFilterCount(filter);

    return (
        <section className="flex flex-col gap-1.5 px-1" aria-label={t("items.title")}>
            <div className="flex items-center gap-1">
                <div className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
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
                        <div role="dialog" aria-label={t("items.filters")} className="absolute right-0 z-40 mt-1 w-60 rounded-xl border border-border/60 bg-popover p-2 shadow-lg">
                            <FilterRow label={t("items.filter.kind")}>
                                <select
                                    value={filter.kind}
                                    onChange={(event) => {
                                        const kind = event.target.value as ItemKind;
                                        setFilter((current) => ({
                                            ...current,
                                            kind,
                                            state: kind === "issue" && current.state === "merged" ? "opened" : current.state,
                                        }));
                                    }}
                                    aria-label={t("items.filter.kind")}
                                    className={SELECT_CLASS}
                                >
                                    <option value="mr">{t("items.kind.mr")}</option>
                                    <option value="issue">{t("items.kind.issue")}</option>
                                </select>
                            </FilterRow>
                            <FilterRow label={t("items.filter.label")}>
                                <select
                                    value={filter.labels}
                                    onChange={(event) => setFilter((current) => ({ ...current, labels: event.target.value }))}
                                    aria-label={t("items.filter.label")}
                                    className={SELECT_CLASS}
                                >
                                    <option value="">{t("items.filter.anyLabel")}</option>
                                    {labelOptions.map((name) => (
                                        <option key={name} value={name}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                            </FilterRow>
                            <FilterRow label={t("items.filter.assignee")}>
                                <select
                                    value={filter.assignee}
                                    onChange={(event) => setFilter((current) => ({ ...current, assignee: event.target.value }))}
                                    aria-label={t("items.filter.assignee")}
                                    className={SELECT_CLASS}
                                >
                                    <option value="">{t("items.filter.anyone")}</option>
                                    {members.map((member) => (
                                        <option key={member.username} value={member.username}>
                                            @{member.username}
                                        </option>
                                    ))}
                                </select>
                            </FilterRow>
                            <FilterRow label={t("items.filter.author")}>
                                <select
                                    value={filter.author}
                                    onChange={(event) => setFilter((current) => ({ ...current, author: event.target.value }))}
                                    aria-label={t("items.filter.author")}
                                    className={SELECT_CLASS}
                                >
                                    <option value="">{t("items.filter.anyone")}</option>
                                    {members.map((member) => (
                                        <option key={member.username} value={member.username}>
                                            @{member.username}
                                        </option>
                                    ))}
                                </select>
                            </FilterRow>
                            <FilterRow label={t("items.filter.sort")}>
                                <select
                                    value={`${filter.orderBy}:${filter.sort}`}
                                    onChange={(event) => {
                                        const [orderBy, sort] = event.target.value.split(":");
                                        setFilter((current) => ({
                                            ...current,
                                            orderBy: orderBy === "created_at" ? "created_at" : "updated_at",
                                            sort: sort === "asc" ? "asc" : "desc",
                                        }));
                                    }}
                                    aria-label={t("items.filter.sort")}
                                    className={SELECT_CLASS}
                                >
                                    <option value="updated_at:desc">{t("items.sort.updatedDesc")}</option>
                                    <option value="updated_at:asc">{t("items.sort.updatedAsc")}</option>
                                    <option value="created_at:desc">{t("items.sort.createdDesc")}</option>
                                    <option value="created_at:asc">{t("items.sort.createdAsc")}</option>
                                </select>
                            </FilterRow>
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
                className="h-6 rounded-md bg-muted/60 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
                    <button type="button" onClick={() => setFilter({ ...DEFAULT_ITEM_FILTER, kind: filter.kind, state: filter.state })} className="ml-auto hover:text-foreground">
                        {t("items.clear")}
                    </button>
                </div>
            ) : null}

            {error ? (
                <p className="m-0 px-2 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
            ) : loading && !items.length ? (
                <InboxSkeleton rows={4} />
            ) : items.length ? (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {items.map((item) => {
                        const iid = item.iid;
                        const author = "author" in item ? item.author?.username : undefined;
                        return (
                            <li key={`${filter.kind}-${iid}`}>
                                <button
                                    type="button"
                                    onClick={() => deps.store.openPreview({ host: target.host, project: target.path, iid })}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent/45"
                                >
                                    <span
                                        aria-hidden="true"
                                        className={`mt-0.5 size-3.5 shrink-0 ${filter.kind === "mr" ? "icon-[solar--git-pull-request-linear] text-violet-500" : "icon-[solar--clipboard-list-linear] text-sky-500"}`}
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
                                    {filter.kind === "mr" && "head_pipeline" in item && item.head_pipeline ? (
                                        <StatusPill tone={pipelineTone(item.head_pipeline.status)} label={t(`pipeline.status.${item.head_pipeline.status}`)} />
                                    ) : null}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                // 与 GitHub 插件一致：没有事项也把这一块留在原地，并给出下一步动作，
                // 而不是缩成一句「没有」或者整块消失。
                <EmptyState
                    title={t(filter.state === "opened" ? "items.empty.opened" : filter.kind === "mr" ? "items.empty.mr" : "items.empty.issue")}
                    actions={
                        filter.state === "opened" ? (
                            <button
                                type="button"
                                onClick={() => setFilter((current) => ({ ...current, state: "closed" }))}
                                className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                            >
                                {t("items.empty.viewClosed")}
                            </button>
                        ) : undefined
                    }
                >
                    {t("items.empty.body")}
                </EmptyState>
            )}
        </section>
    );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-center gap-2 py-0.5">
            <span className="w-16 shrink-0 text-[11px] text-muted-foreground">{label}</span>
            <span className="min-w-0 flex-1">{children}</span>
        </div>
    );
}

function Chip({ label }: { label: string }) {
    return <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">{label}</span>;
}
