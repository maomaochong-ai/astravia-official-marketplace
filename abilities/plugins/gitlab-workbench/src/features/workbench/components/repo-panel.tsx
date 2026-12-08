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
}: {
    deps: { client: GlabClient };
    target: RemoteTarget;
    selectedKey: string | null;
    onSelect: (item: WorkItem) => void;
    compact?: boolean;
}): ReactElement {
    const { t } = useTranslation();
    const [kind, setKind] = useState<ItemKind>("mr");
    const [state, setState] = useState<StateFilter>("opened");
    const [label, setLabel] = useState("");
    const [sort, setSort] = useState<SortOption>("updated_desc");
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
        [deps.client, target.host, target.path, kind, state, label, sort, query],
    );

    useEffect(() => {
        const timer = setTimeout(() => void fetchPage(1, false), query ? 250 : 0);
        return () => clearTimeout(timer);
    }, [fetchPage, query]);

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
            <div className="flex flex-wrap items-center gap-1.5 px-1">
                <div className="flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5">
                    {(["mr", "issue"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={kind === value}
                            onClick={() => {
                                setKind(value);
                                setState(value === "issue" && state === "merged" ? "opened" : state);
                            }}
                            className={`h-6 rounded-md px-2 text-[11px] ${kind === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(value === "mr" ? "items.kind.mr" : "items.kind.issue")}
                        </button>
                    ))}
                </div>
                <div className="w-28">
                    <SelectMenu label={t("items.filter.state")} value={state} options={stateOptions} onChange={(next) => setState(next as StateFilter)} />
                </div>
                <div className="w-32">
                    <SelectMenu label={t("items.filter.label")} value={label} options={labelOptions} onChange={setLabel} />
                </div>
                <div className="w-32">
                    <SelectMenu label={t("items.filter.sort")} value={sort} options={sortOptions} onChange={(next) => setSort(next as SortOption)} />
                </div>
                <span className="flex-1" />
                <button type="button" onClick={() => void fetchPage(1, false)} className="rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
                    {t("view.refresh")}
                </button>
            </div>
            <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("items.searchHint")}
                aria-label={t("items.search")}
                className="mx-1 h-7 rounded-md border border-border/40 bg-muted/40 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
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
