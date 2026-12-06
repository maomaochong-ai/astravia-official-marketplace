import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type IssueRow, listIssues } from "../../../domain/issues";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import type { RemoteTarget } from "../../../domain/instance";
import { pipelineTone } from "../../../domain/gitlab-types";
import { EmptyState } from "../../../shared/components/empty-state";
import { StatusPill } from "../../../shared/components/status-pill";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Kind = "mr" | "issue";
type State = "opened" | "closed" | "all";

const PER_PAGE = 15;

/**
 * 活动面板里的「这个仓库有什么待办」一栏。
 *
 * 合并请求与 Issue 共用一套筛选（类型 / 状态 / 只我相关 / 搜索），因为人在侧栏里想的是
 * 「有没有需要我动的东西」，而不是「先选类别再选过滤器」。条目点开进工作台详情。
 */
export function ProjectItems({ deps, target, active }: { deps: WorkbenchDeps; target: RemoteTarget; active: boolean }) {
    const { t, locale } = useTranslation();
    const [kind, setKind] = useState<Kind>("mr");
    const [state, setState] = useState<State>("opened");
    const [mine, setMine] = useState(false);
    const [query, setQuery] = useState("");
    const [items, setItems] = useState<Array<MergeRequestRow | IssueRow>>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            if (kind === "mr") {
                const page = await listMergeRequests(deps.client, target.host, target.path, {
                    state,
                    scope: mine ? "assigned_to_me" : "all",
                    search: query.trim() || undefined,
                    perPage: PER_PAGE,
                });
                setItems(page.items);
                setTotal(page.total);
            } else {
                const page = await listIssues(deps.client, target.host, target.path, {
                    state: state === "opened" ? "opened" : state,
                    scope: mine ? "assigned_to_me" : "all",
                    search: query.trim() || undefined,
                    perPage: PER_PAGE,
                });
                setItems(page.items);
                setTotal(page.total);
            }
        } catch (reason) {
            setError(reason);
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [deps.client, target.host, target.path, kind, state, mine, query]);

    // 搜索去抖；状态/类型切换立即生效。
    useEffect(() => {
        const timer = setTimeout(() => void load(), query ? 250 : 0);
        return () => clearTimeout(timer);
    }, [load, query]);

    // 面板变成前台时重取一次，避免看到十分钟前的结论。
    useEffect(() => {
        if (!active) return;
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, target.host, target.path]);

    const states = useMemo(() => (kind === "mr" ? (["opened", "closed", "all"] as const) : (["opened", "closed", "all"] as const)), [kind]);

    return (
        <section className="flex flex-col gap-1.5" aria-label={t("items.title")}>
            <div className="flex flex-wrap items-center gap-1 px-1">
                <div role="group" aria-label={t("items.kind")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                    {(["mr", "issue"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={kind === value}
                            onClick={() => setKind(value)}
                            className={`h-5 rounded-md px-1.5 text-[11px] ${kind === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(`items.kind.${value}`)}
                        </button>
                    ))}
                </div>
                <div role="group" aria-label={t("items.state")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                    {states.map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={state === value}
                            onClick={() => setState(value)}
                            className={`h-5 rounded-md px-1.5 text-[11px] ${state === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(`mr.state.${value}`)}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    aria-pressed={mine}
                    onClick={() => setMine((value) => !value)}
                    className={`h-5 shrink-0 rounded-md px-1.5 text-[11px] ${mine ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                    title={t("items.mineHint")}
                >
                    {t("items.mine")}
                </button>
                {total !== null ? <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">{total}</span> : null}
            </div>
            <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={kind === "mr" ? t("filter.searchMr") : t("filter.searchIssue")}
                aria-label={t("items.search")}
                className="mx-1 h-6 rounded-md bg-muted/60 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />

            {error ? (
                <p className="m-0 px-2 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
            ) : loading && !items.length ? (
                <InboxSkeleton rows={4} />
            ) : items.length ? (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {items.map((item) => {
                        const iid = item.iid;
                        const url = item.web_url;
                        const updated = item.updated_at;
                        return (
                            <li key={`${kind}-${iid}`}>
                                <button
                                    type="button"
                                    onClick={() => deps.store.openPreview({ host: target.host, project: target.path, iid })}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent/45"
                                >
                                    <span
                                        aria-hidden="true"
                                        className={`mt-0.5 size-3.5 shrink-0 ${kind === "mr" ? "icon-[solar--git-pull-request-linear] text-violet-500" : "icon-[solar--clipboard-list-linear] text-sky-500"}`}
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] text-foreground">{item.title}</span>
                                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="shrink-0 tabular-nums">!{iid}</span>
                                            {updated ? <span className="truncate">· {relativeTime(updated, locale)}</span> : null}
                                        </span>
                                    </span>
                                    {kind === "mr" && "head_pipeline" in item && item.head_pipeline ? (
                                        <StatusPill tone={pipelineTone(item.head_pipeline.status)} label={t(`pipeline.status.${item.head_pipeline.status}`)} />
                                    ) : null}
                                    {url ? <span aria-hidden="true" className="mt-0.5 icon-[solar--square-arrow-right-up-linear] size-3 shrink-0 text-muted-foreground/60" /> : null}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <EmptyState title={t(`items.empty.${kind}`)}>{t("items.empty.body")}</EmptyState>
            )}
        </section>
    );
}
