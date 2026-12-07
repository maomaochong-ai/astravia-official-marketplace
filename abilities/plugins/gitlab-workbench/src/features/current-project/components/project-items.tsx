import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_ITEM_FILTER, type ItemFilter, type ItemKind, type StateCounts, extraFilterCount, fetchStateCounts, parseSearch, statesFor } from "../../../domain/item-filter";
import { type IssueRow, fetchIssue, listIssues } from "../../../domain/issues";
import { type LabelRow, listLabels } from "../../../domain/labels";
import {
    type MergeRequestDetail,
    type MergeRequestRow,
    fetchMergeRequestDetail,
    fetchMergeRequestDiscussions,
    fetchMergeRequestDiffs,
    fetchPipeline,
    listMergeRequests,
} from "../../../domain/merge-requests";
import type { RemoteTarget } from "../../../domain/instance";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type MemberRow, listMembers } from "../../../domain/project-extras";
import { fixPipelinePrompt, issuePrompt, replyPrompt, reviewPrompt } from "../../../domain/handoff-prompts";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { SelectMenu } from "../../../shared/components/select-menu";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { markFetched, recentlyFetched } from "../../../shared/state/project-refresh-cache";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

const PER_PAGE = 20;
const SEARCH_DEBOUNCE_MS = 250;

type Row = MergeRequestRow | IssueRow;

interface ExpandInfo {
    detail: MergeRequestDetail | null;
    failedJobs: string[];
    notes: Array<{ id: number; body?: string; author?: { username?: string } }>;
    files: Array<{ path: string; additions: number; deletions: number }>;
    /** Issue 的正文（MR 没有）。 */
    description?: string | null;
}

/** 展开一条时取到的补充信息，按 `host:path!iid` 缓存：来回点不再打接口。 */
const EXPAND_CACHE = new Map<string, ExpandInfo>();

/**
 * 一个项目的事项列表 —— 活动面板与侧栏共用这一份实现。
 *
 * 两种排布，同一份筛选模型（`item-filter.ts`）：
 * - `layout="inline"`（活动面板，对话时看）：只有搜索框 + 一个筛选按钮，点一条**就地展开**，
 *   不弹模态、不跳走——这是「边看边交互」的唯一形态。
 * - `layout="page"`（侧栏，深入处理）：状态分段内联展开显示，点一条交给上层打开详情抽屉。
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
    onOpen?: (iid: number) => void;
    /** 只显示前 N 条（活动面板首屏用）。 */
    limit?: number;
    /** 外部（统计卡）要求切换筛选：`at` 变化即重新应用，同一动作可重复触发。 */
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
    const [expanded, setExpanded] = useState<number | null>(null);
    const [expandedInfo, setExpandedInfo] = useState<ExpandInfo | null>(null);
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
                // 作者：搜索里的 `author:` 词法优先，其次是下拉里选的。
                authorUsername: effectiveAuthor || filter.author || undefined,
                orderBy: filter.orderBy,
                sort: filter.sort,
                perPage: PER_PAGE,
            };
            markFetched(key);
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
    // 三态计数是三次请求，所以跟着搜索一起防抖：不然每敲一个字打三次。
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

    /**
     * 就地展开：只多取「这条到底卡在哪」需要的两样东西（详情里的批准、失败 job 名）。
     * 结果按条目缓存，来回点不会重复打接口。
     */
    const toggleExpand = (iid: number) => {
        if (expanded === iid) {
            setExpanded(null);
            setExpandedInfo(null);
            return;
        }
        setExpanded(iid);
        const key = `${target.host}:${target.path}!${iid}`;
        const cached = EXPAND_CACHE.get(key);
        if (cached) {
            setExpandedInfo(cached);
            return;
        }
        setExpandedInfo(null);

        // 展开要看的是「这条到底说什么、卡在哪」：正文 + 最新讨论 + 变更文件。
        const pipelineId = (items.find((row) => row.iid === iid) as MergeRequestRow | undefined)?.head_pipeline?.id;
        const failedJobsOf = async (): Promise<string[]> => {
            if (!pipelineId) return [];
            const snapshot = await fetchPipeline(deps.client, target.host, target.path, pipelineId).catch(() => null);
            return (snapshot?.jobs ?? []).filter((job: { status: string }) => job.status === "failed").map((job: { name: string }) => job.name);
        };

        if (activeKind === "issue") {
            void fetchIssue(deps.client, target.host, target.path, iid)
                .then((issue) => {
                    const info: ExpandInfo = { detail: null, failedJobs: [], notes: issue.notes.slice(-2), files: [], description: issue.description };
                    EXPAND_CACHE.set(key, info);
                    setExpandedInfo(info);
                })
                .catch(() => setExpandedInfo({ detail: null, failedJobs: [], notes: [], files: [] }));
            return;
        }

        void Promise.all([
            fetchMergeRequestDetail(deps.client, target.host, target.path, iid).catch(() => null),
            failedJobsOf(),
            fetchMergeRequestDiscussions(deps.client, target.host, target.path, iid).catch(() => []),
            fetchMergeRequestDiffs(deps.client, target.host, target.path, iid).catch(() => []),
        ]).then(([detail, failedJobs, notes, diffs]) => {
            const info: ExpandInfo = {
                detail,
                failedJobs,
                notes: notes.filter((note) => !note.system).slice(-2).map((note) => ({ id: note.id, body: note.body, author: note.author })),
                files: diffs.slice(0, 3).map((file) => ({ path: file.new_path, additions: countAdded(file.diff), deletions: countRemoved(file.diff) })),
                description: detail?.description ?? null,
            };
            EXPAND_CACHE.set(key, info);
            setExpandedInfo(info);
        });
    };

    const states = statesFor(activeKind).map((value) => ({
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
    const shown = limit ? items.slice(0, limit) : items;

    const rowOf = (iid: number) => items.find((item) => item.iid === iid);
    const latestBodies = (info: ExpandInfo | null) => (info?.notes ?? []).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`);

    const handAnalyze = (iid: number) => {
        const row = rowOf(iid);
        if (activeKind === "issue") {
            deps.insertPrompt(issuePrompt({ target, issue: { iid, title: row?.title ?? "" } }));
            deps.notify(t("handoff.inserted"));
            return;
        }
        const mr = row as MergeRequestRow | undefined;
        deps.insertPrompt(
            reviewPrompt({
                target,
                mr: { iid, title: mr?.title ?? "", source_branch: mr?.source_branch ?? "?", target_branch: mr?.target_branch ?? "?" },
                pipeline: mr?.head_pipeline ? { id: mr.head_pipeline.id, status: mr.head_pipeline.status } : undefined,
            }),
        );
        deps.notify(t("handoff.inserted"));
    };

    const handFixCi = (iid: number, info: ExpandInfo | null) => {
        const row = rowOf(iid) as MergeRequestRow | undefined;
        deps.insertPrompt(
            fixPipelinePrompt({
                target,
                mr: row ? { iid, title: row.title, source_branch: row.source_branch, target_branch: row.target_branch } : undefined,
                pipeline: { id: row?.head_pipeline?.id ?? 0, status: row?.head_pipeline?.status ?? "failed", ref: row?.source_branch },
                failedJobs: (info?.failedJobs ?? []).map((name) => ({ name, status: "failed" })),
            }),
        );
        deps.notify(t("handoff.inserted"));
    };

    const handReply = (iid: number, info: ExpandInfo | null) => {
        const row = rowOf(iid);
        deps.insertPrompt(replyPrompt({ target, item: { iid, title: row?.title ?? "" }, kind: activeKind, latest: latestBodies(info) }));
        deps.notify(t("handoff.inserted"));
    };

    const copyLink = (url: string | undefined) => {
        // 链接也过一遍域名改写：API 返回的可能是内网 IP。
        const fixed = rewriteWebUrl(url, publicHost(target.host, deps.store.getSettings().instances));
        if (!fixed) return;
        void navigator.clipboard?.writeText(fixed).then(
            () => deps.notify(t("common.copied")),
            () => deps.openExternal(fixed),
        );
    };

    return (
        <section className="flex flex-col gap-1.5" aria-label={t("items.title")}>
            <div className="flex items-center gap-1">
                {/* page 排布：状态分段内联；inline 排布空间不够，收进筛选弹层。 */}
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
                        <div role="dialog" aria-label={t("items.filters")} className="absolute right-0 z-40 mt-1 w-64 rounded-xl border border-border/60 bg-popover p-2 shadow-xl">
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
                        const isOpen = expanded === iid;
                        return (
                            <li key={`${activeKind}-${iid}`} className="rounded-lg border border-transparent has-[button:focus-visible]:border-border/40">
                                <button
                                    type="button"
                                    onClick={() => (page ? onOpen?.(iid) : toggleExpand(iid))}
                                    aria-expanded={page ? undefined : isOpen}
                                    className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left backdrop-blur-sm transition-colors ${
                                        isOpen ? "bg-accent/45" : "bg-card/20 hover:bg-accent/40"
                                    }`}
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
                                    {!page ? (
                                        <span aria-hidden="true" className={`mt-0.5 shrink-0 icon-[solar--alt-arrow-down-linear] size-3 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                    ) : null}
                                </button>

                                {/* 就地展开：正文 + 最新讨论 + 变更文件 + 动作。不弹模态、不跳走。 */}
                                {!page && isOpen ? (
                                    <div className="mb-1 ml-6 flex flex-col gap-1.5 rounded-lg border border-border/40 bg-muted/25 px-2 py-1.5 text-[11px]">
                                        {"source_branch" in item ? (
                                            <p className="m-0 flex flex-wrap items-center gap-1 text-muted-foreground">
                                                <span className="font-mono text-foreground">{item.source_branch}</span>
                                                <span aria-hidden="true">→</span>
                                                <span className="font-mono">{item.target_branch}</span>
                                                {expandedInfo?.detail ? (
                                                    <span className="ml-auto shrink-0">
                                                        {t("mr.approvalsCountShort", {
                                                            approved: expandedInfo.detail.approvals?.approved_by?.length ?? 0,
                                                            required: expandedInfo.detail.approvals?.approvals_required ?? 0,
                                                        })}
                                                    </span>
                                                ) : null}
                                            </p>
                                        ) : null}

                                        {!expandedInfo ? (
                                            <p className="m-0 text-muted-foreground">{t("mr.loading")}</p>
                                        ) : (
                                            <>
                                                {expandedInfo.description ? (
                                                    <p className="m-0 line-clamp-3 leading-relaxed text-foreground/85">{expandedInfo.description}</p>
                                                ) : null}
                                                {expandedInfo.failedJobs.length ? (
                                                    <p className="m-0 truncate text-destructive" title={expandedInfo.failedJobs.join(", ")}>
                                                        {t("mr.failedJobs", { jobs: expandedInfo.failedJobs.join(", ") })}
                                                    </p>
                                                ) : null}
                                                {expandedInfo.files.length ? (
                                                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-[10px] text-muted-foreground">
                                                        {expandedInfo.files.map((file) => (
                                                            <li key={file.path} className="flex items-center gap-1.5">
                                                                <span className="min-w-0 flex-1 truncate" title={file.path}>
                                                                    {file.path}
                                                                </span>
                                                                <span className="shrink-0 text-emerald-600 dark:text-emerald-400">+{file.additions}</span>
                                                                <span className="shrink-0 text-red-600 dark:text-red-400">−{file.deletions}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : null}
                                                {expandedInfo.notes.length ? (
                                                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                                        {expandedInfo.notes.map((note) => (
                                                            <li key={note.id} className="rounded bg-background/60 px-1.5 py-1">
                                                                <span className="text-[10px] text-muted-foreground">@{note.author?.username ?? "?"}</span>
                                                                <span className="ml-1 text-[11px] text-foreground/85">{(note.body ?? "").slice(0, 160)}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : null}
                                            </>
                                        )}

                                        {/* 动作：主路径都在宿主内。外跳只剩「复制链接」。 */}
                                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                            {activeKind === "mr" ? (
                                                <button type="button" onClick={() => handAnalyze(iid)} className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90">
                                                    {t("mr.action.review")}
                                                </button>
                                            ) : (
                                                <button type="button" onClick={() => handAnalyze(iid)} className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90">
                                                    {t("items.action.analyzeIssue")}
                                                </button>
                                            )}
                                            {activeKind === "mr" && (expandedInfo?.failedJobs.length || pipeline?.status === "failed") ? (
                                                <button
                                                    type="button"
                                                    onClick={() => handFixCi(iid, expandedInfo)}
                                                    className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                                                >
                                                    {t("mr.action.fixPipeline")}
                                                </button>
                                            ) : null}
                                            {expandedInfo?.notes.length ? (
                                                <button
                                                    type="button"
                                                    onClick={() => handReply(iid, expandedInfo)}
                                                    className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                                                >
                                                    {t("items.action.draftReply")}
                                                </button>
                                            ) : null}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    deps.store.openProject(`${target.host}:${target.path}`);
                                                    deps.openWorkbench();
                                                }}
                                                className="rounded-md px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                            >
                                                {t("items.deepDive")}
                                            </button>
                                            {item.web_url ? (
                                                <button
                                                    type="button"
                                                    onClick={() => copyLink(item.web_url)}
                                                    className="rounded-md px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                                >
                                                    {t("common.copyLink")}
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                // 侧栏里空态是一行字，不是 200px 的整块：撑满是「页面级空态」的尺寸。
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

/** 从 unified diff 里数出这一行是加还是减。 */
function countAdded(diff: string): number {
    return diff.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++")).length;
}

function countRemoved(diff: string): number {
    return diff.split("\n").filter((line) => line.startsWith("-") && !line.startsWith("---")).length;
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
