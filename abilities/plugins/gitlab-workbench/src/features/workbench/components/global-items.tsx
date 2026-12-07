import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type GlobalKind, type GlobalRow, type GlobalState, listGlobal } from "../../../domain/global-items";
import { pipelineTone } from "../../../domain/gitlab-types";
import type { RemoteTarget } from "../../../domain/instance";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 跨项目列表：对应 GitHub 插件的「看板」。
 *
 * 用 GitLab 的实例级端点（不带 project 前缀的 `/merge_requests`、`/issues`），一次列出所有项目里
 * 与我相关的条目；按项目分组，点一条交给上层打开详情。
 */
export function GlobalItems({
    deps,
    hosts,
    scope,
    onOpen,
    refreshKey,
}: {
    deps: WorkbenchDeps;
    hosts: string[];
    scope: "assigned_to_me" | "created_by_me";
    onOpen: (host: string, project: string, kind: GlobalKind, iid: number) => void;
    refreshKey?: number;
}) {
    const { t, locale } = useTranslation();
    const [kind, setKind] = useState<GlobalKind>("mr");
    const [state, setState] = useState<GlobalState>("opened");
    const [query, setQuery] = useState("");
    const [items, setItems] = useState<GlobalRow[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);

    const load = useCallback(async () => {
        if (!hosts.length) {
            setItems([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const pages = await Promise.all(
                hosts.map((host) => listGlobal(deps.client, host, kind, { scope, state, search: query, perPage: 30 }).catch(() => null)),
            );
            const rows: GlobalRow[] = [];
            let sum = 0;
            let exact = true;
            for (const page of pages) {
                if (!page) continue;
                rows.push(...page.items);
                if (page.total === null) exact = false;
                else sum += page.total;
            }
            setItems(rows);
            setTotal(exact ? sum : null);
        } catch (reason) {
            setError(reason);
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [deps.client, hosts, kind, scope, state, query]);

    useEffect(() => {
        const timer = setTimeout(() => void load(), query ? 250 : 0);
        return () => clearTimeout(timer);
    }, [load, query, refreshKey]);

    // 按项目分组：一条流里混着十几个项目时，分组比排序更有用。
    const grouped = useMemo(() => {
        const map = new Map<string, GlobalRow[]>();
        for (const row of items) map.set(row.project, [...(map.get(row.project) ?? []), row]);
        return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
    }, [items]);

    const states = kind === "mr" ? (["opened", "merged", "closed"] as const) : (["opened", "closed"] as const);

    if (!hosts.length) {
        return <EmptyState title={t("global.noHost.title")}>{t("global.noHost.body")}</EmptyState>;
    }

    return (
        <section className="flex flex-col gap-2" aria-label={t("global.label")}>
            <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5">
                    {(["mr", "issue"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={kind === value}
                            onClick={() => {
                                setKind(value);
                                setState("opened");
                            }}
                            className={`h-6 rounded-md px-2 text-[11px] ${kind === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(value === "mr" ? "items.kind.mr" : "items.kind.issue")}
                        </button>
                    ))}
                </div>
                <div className="flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5">
                    {states.map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={state === value}
                            onClick={() => setState(value)}
                            className={`h-6 rounded-md px-2 text-[11px] ${state === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(`mr.state.${value}`)}
                        </button>
                    ))}
                </div>
                <span className="flex-1" />
                {total !== null ? <span className="text-[11px] tabular-nums text-muted-foreground">{total}</span> : null}
            </div>
            <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("items.searchHint")}
                aria-label={t("items.search")}
                className="h-7 rounded-md border border-border/40 bg-muted/40 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />

            {error ? (
                <p className="m-0 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
            ) : loading && !items.length ? (
                <InboxSkeleton rows={6} />
            ) : grouped.length ? (
                <div className="flex flex-col gap-3">
                    {grouped.map(([project, rows]) => (
                        <div key={project} className="flex flex-col gap-0.5">
                            <p className="m-0 flex items-center gap-1.5 px-1 text-[10.5px] font-medium text-muted-foreground">
                                <span aria-hidden="true" className="icon-[solar--folder-with-files-linear] size-3 shrink-0" />
                                <span className="truncate">{project}</span>
                                <span className="tabular-nums opacity-70">{rows.length}</span>
                            </p>
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {rows.map((row) => (
                                    <li key={`${project}!${row.iid}`}>
                                        <button
                                            type="button"
                                            onClick={() => onOpen(hosts[0]!, project, kind, row.iid)}
                                            className="flex w-full items-start gap-2 rounded-lg bg-card/25 px-2 py-1.5 text-left backdrop-blur-sm transition-colors hover:bg-accent/40"
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={`mt-0.5 size-3.5 shrink-0 ${kind === "mr" ? "icon-[solar--git-pull-request-linear] text-violet-500" : "icon-[solar--clipboard-list-linear] text-sky-500"}`}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[12px] text-foreground">{row.title}</span>
                                                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                                    <span className="shrink-0 tabular-nums">#{row.iid}</span>
                                                    {row.author ? <span className="truncate">· @{row.author}</span> : null}
                                                    {row.updated_at ? <span className="shrink-0">· {relativeTime(row.updated_at, locale)}</span> : null}
                                                </span>
                                            </span>
                                            {row.pipeline ? <StatusPill tone={pipelineTone(row.pipeline.status)} label={t(`pipeline.status.${row.pipeline.status}`)} /> : null}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            ) : (
                <p className="m-0 flex items-center gap-1.5 px-1 py-1 text-[11px] text-muted-foreground">
                    <span aria-hidden="true" className="icon-[solar--check-circle-linear] size-3.5 shrink-0 text-emerald-500" />
                    {t(scope === "assigned_to_me" ? "global.empty.assigned" : "global.empty.created")}
                </p>
            )}
        </section>
    );
}

/** 由 `host + project` 拼回 RemoteTarget，供后续接口调用。 */
export function targetOf(host: string, project: string): RemoteTarget {
    return { host, path: project };
}
