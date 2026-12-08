import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type { GlabClient } from "../../../domain/glab-client";
import type { ItemKind } from "../../../domain/item-filter";
import { listIssues } from "../../../domain/issues";
import { listLabels, type LabelRow } from "../../../domain/labels";
import type { RemoteTarget } from "../../../domain/instance";
import { listMergeRequests } from "../../../domain/merge-requests";
import { itemFromIssue, itemFromMr, type WorkItem } from "../../../domain/work-item";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { SelectMenu } from "../../../shared/components/select-menu";
import { ItemRow } from "./item-row";

type StateFilter = "opened" | "merged" | "closed" | "all";
type SortOption = "updated_desc" | "updated_asc" | "created_desc";

const PER_PAGE = 20;

/**
 * 单项目的条目浏览器。
 *
 * 与 GitHub 插件的 RepoBrowser 同一目标：搜索、状态、标签、排序都在同一行里，列表分页加载。
 * 数据源是该项目的 `/merge_requests`、`/issues`；`compact` 用于活动面板那种窄栏。
 */
export function RepoPanel({
    deps,
    target,
    selectedKey,
    onSelect,
    compact = false,
    refreshKey = 0,
}: {
    deps: { client: GlabClient };
    target: RemoteTarget;
    selectedKey: string | null;
    onSelect: (item: WorkItem) => void;
    compact?: boolean;
    /** 外层定时器递增：本组件跟着重取，不必再在筛选行里放一个刷新按钮。 */
    refreshKey?: number;
}): ReactElement {
    const { t } = useTranslation();
    const [kind, setKind] = useState<ItemKind>("mr");
    const [state, setState] = useState<StateFilter>("opened");
    const [label, setLabel] = useState("");
    const [sort, setSort] = useState<SortOption>("updated_desc");
    /** "" 不限 / "me" 分配给我 / "none" 没人负责。 */
    const [assignee, setAssignee] = useState<"" | "me" | "none">("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [labels, setLabels] = useState<LabelRow[]>([]);
    const [rows, setRows] = useState<WorkItem[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<unknown>(null);
    /** 已经拉到的页码：`hasMore` 为真但某页不足 PER_PAGE 时也能正确前进。 */
    const pageRef = useRef(1);

    useEffect(() => {
        let live = true;
        listLabels(deps.client, target.host, target.path)
            .then((list) => {
                if (live) setLabels(list);
            })
            .catch(() => {
                if (live) setLabels([]);
            });
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path]);

    const fetchPage = useCallback(
        async (nextPage: number, append: boolean) => {
            if (append) setLoadingMore(true);
            else setLoading(true);
            setError(null);
            try {
                const orderBy = sort.startsWith("created") ? ("created_at" as const) : ("updated_at" as const);
                const direction = sort.endsWith("asc") ? ("asc" as const) : ("desc" as const);
                const stateForIssue = state === "merged" ? "opened" : state;
                if (kind === "issue") {
                    const page = await listIssues(deps.client, target.host, target.path, {
                        state: stateForIssue,
                        search: query.trim() || undefined,
                        labels: label || undefined,
                        // 「分配给我」走后端 scope；「没人负责」用 GitLab 的 assignee_id=None。
                        scope: assignee === "me" ? "assigned_to_me" : "all",
                        assigneeId: assignee === "none" ? "None" : undefined,
                        orderBy,
                        sort: direction,
                        perPage: PER_PAGE,
                        page: nextPage,
                    });
                    const items = page.items.map((row) => itemFromIssue(target.host, target.path, row));
                    setRows((current) => (append ? [...current, ...items] : items));
                    setHasMore(page.hasMore);
                } else {
                    const page = await listMergeRequests(deps.client, target.host, target.path, {
                        state,
                        search: query.trim() || undefined,
                        labels: label || undefined,
                        scope: assignee === "me" ? "assigned_to_me" : "all",
                        assigneeId: assignee === "none" ? "None" : undefined,
                        orderBy,
                        sort: direction,
                        perPage: PER_PAGE,
                        page: nextPage,
                    });
                    const items = page.items.map((row) => itemFromMr(target.host, target.path, row));
                    setRows((current) => (append ? [...current, ...items] : items));
                    setHasMore(page.hasMore);
                }
                // 只在这一页真的落地后前进：失败时下一次「加载更多」要重试同一页。
                pageRef.current = nextPage;
            } catch (reason) {
                setError(reason);
                if (!append) setRows([]);
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        },
        [deps.client, target.host, target.path, kind, state, label, sort, query, assignee],
    );

    useEffect(() => {
        const timer = setTimeout(() => void fetchPage(1, false), query ? 250 : 0);
        return () => clearTimeout(timer);
    }, [fetchPage, query, refreshKey]);

    const stateOptions = (kind === "mr"
        ? ([
              ["opened", t("mr.state.opened")],
              ["merged", t("mr.state.merged")],
              ["closed", t("mr.state.closed")],
              ["all", t("mr.state.all")],
          ] as const)
        : ([
              ["opened", t("mr.state.opened")],
              ["closed", t("mr.state.closed")],
              ["all", t("mr.state.all")],
          ] as const)
    ).map(([value, labelText]) => ({ value, label: labelText }));

    const sortOptions = (
        [
            ["updated_desc", t("items.sort.updatedDesc")],
            ["updated_asc", t("items.sort.updatedAsc")],
            ["created_desc", t("items.sort.createdDesc")],
        ] as const
    ).map(([value, labelText]) => ({ value, label: labelText }));

    const labelOptions = [{ value: "", label: t("items.filter.anyLabel") }, ...labels.map((entry) => ({ value: entry.name, label: entry.name, dot: entry.color }))];

    // 服务端 search 只覆盖标题/描述；作者名在本地补上，避免「搜得到人、搜不到条目」。
    const needle = query.trim().toLowerCase();
    const visible = needle ? rows.filter((row) => row.title.toLowerCase().includes(needle) || (row.author ?? "").toLowerCase().includes(needle)) : rows;

    return (
        <div className={compact ? "flex flex-col gap-2" : "flex flex-col gap-2.5"}>
            {/* 搜索与筛选必须永远同一行：按钮绝对定位进输入框右侧，布局宽度再怎么变都拆不开。 */}
            <div className="relative px-1">
                <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("items.searchHint")}
                    aria-label={t("items.search")}
                    className="h-7 w-full min-w-0 rounded-md border border-border/40 bg-muted/40 pr-8 pl-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
                <div className="absolute top-1/2 right-2 -translate-y-1/2">
                    <button
                        type="button"
                        aria-label={t("items.filters")}
                        aria-expanded={filtersOpen}
                        title={t("items.filters")}
                        onClick={() => setFiltersOpen((value) => !value)}
                        className={`relative inline-flex size-5 items-center justify-center rounded hover:bg-accent ${filtersOpen ? "bg-accent text-foreground" : "text-muted-foreground"}`}
                    >
                        <span aria-hidden="true" className="icon-[solar--filter-linear] size-3.5" />
                    </button>
                    {filtersOpen ? (
                        <div role="dialog" aria-label={t("items.filters")} className="absolute top-full right-0 z-40 mt-1 flex w-64 flex-col gap-1 rounded-xl border border-border/60 bg-popover/95 p-2 shadow-xl backdrop-blur-xl">
                            <FilterRow label={t("items.filter.kind")}>
                                <SelectMenu
                                    label={t("items.filter.kind")}
                                    value={kind}
                                    options={[
                                        { value: "mr", label: t("items.kind.mr") },
                                        { value: "issue", label: t("items.kind.issue") },
                                    ]}
                                    onChange={(next) => {
                                        setKind(next as ItemKind);
                                        if (next === "issue" && state === "merged") setState("opened");
                                    }}
                                />
                            </FilterRow>
                            <FilterRow label={t("items.filter.state")}>
                                <SelectMenu label={t("items.filter.state")} value={state} options={stateOptions} onChange={(next) => setState(next as StateFilter)} />
                            </FilterRow>
                            <FilterRow label={t("items.filter.assignee")}>
                                <SelectMenu
                                    label={t("items.filter.assignee")}
                                    value={assignee}
                                    options={[
                                        { value: "", label: t("items.filter.anyone") },
                                        { value: "me", label: t("items.filter.assignedToMe") },
                                        { value: "none", label: t("items.filter.unassigned") },
                                    ]}
                                    onChange={(next) => setAssignee(next as "" | "me" | "none")}
                                />
                            </FilterRow>
                            <FilterRow label={t("items.filter.label")}>
                                <SelectMenu label={t("items.filter.label")} value={label} options={labelOptions} onChange={setLabel} />
                            </FilterRow>
                            <FilterRow label={t("items.filter.sort")}>
                                <SelectMenu label={t("items.filter.sort")} value={sort} options={sortOptions} onChange={(next) => setSort(next as SortOption)} />
                            </FilterRow>
                        </div>
                    ) : null}
                </div>
            </div>
            {error ? (
                <p className="m-0 px-2 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
            ) : loading && !rows.length ? (
                <InboxSkeleton rows={6} />
            ) : visible.length ? (
                <div className="flex flex-col gap-0.5">
                    {visible.map((item) => (
                        <ItemRow key={item.key} item={item} selected={selectedKey === item.key} hideRepo onSelect={onSelect} />
                    ))}
                    {hasMore ? (
                        <button
                            type="button"
                            onClick={() => void fetchPage(pageRef.current + 1, true)}
                            disabled={loadingMore}
                            className="mt-1 self-center rounded-full border border-border/50 px-3 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-60"
                        >
                            {loadingMore ? t("common.loading") : t("project.loadMore")}
                        </button>
                    ) : null}
                </div>
            ) : (
                <EmptyState title={t(kind === "mr" ? "items.empty.mr" : "items.empty.issue")}>{t("items.empty.body")}</EmptyState>
            )}
        </div>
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
