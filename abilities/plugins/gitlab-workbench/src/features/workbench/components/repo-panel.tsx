import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState, type ReactElement } from "react";
import type { ItemKind } from "../../../domain/item-filter";
import { listIssues } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import { listMergeRequests } from "../../../domain/merge-requests";
import { itemFromIssue, itemFromMr, type WorkItem } from "../../../domain/work-item";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { SelectMenu } from "../../../shared/components/select-menu";
import { ItemRow } from "./item-row";

/**
 * 仓库页：单个项目的条目。
 *
 * 与 GitHub 插件的 repo view 同一形态——上方是状态与类型筛选，下方是行列表。数据源是该项目的
 * `/merge_requests`、`/issues`。
 */
export function RepoPanel({
    deps,
    target,
    selectedKey,
    onSelect,
}: {
    deps: { client: import("../../../domain/glab-client").GlabClient };
    target: RemoteTarget;
    selectedKey: string | null;
    onSelect: (item: WorkItem) => void;
}): ReactElement {
    const { t } = useTranslation();
    const [kind, setKind] = useState<ItemKind>("mr");
    const [state, setState] = useState<"opened" | "merged" | "closed" | "all">("opened");
    const [query, setQuery] = useState("");
    const [rows, setRows] = useState<WorkItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            if (kind === "issue") {
                const page = await listIssues(deps.client, target.host, target.path, {
                    state: state === "merged" ? "opened" : state,
                    search: query.trim() || undefined,
                    perPage: 30,
                });
                setRows(page.items.map((row) => itemFromIssue(target.host, target.path, row)));
            } else {
                const page = await listMergeRequests(deps.client, target.host, target.path, { state, search: query.trim() || undefined, perPage: 30 });
                setRows(page.items.map((row) => itemFromMr(target.host, target.path, row)));
            }
        } catch (reason) {
            setError(reason);
            setRows([]);
        } finally {
            setLoading(false);
        }
    }, [deps.client, target.host, target.path, kind, state, query]);

    useEffect(() => {
        const timer = setTimeout(() => void load(), query ? 250 : 0);
        return () => clearTimeout(timer);
    }, [load, query]);

    return (
        <div className="flex flex-col gap-2">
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
                <div className="w-32">
                    <SelectMenu
                        label={t("items.filter.state")}
                        value={state}
                        options={(kind === "mr"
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
                        ).map(([value, label]) => ({ value, label }))}
                        onChange={(next) => setState(next as typeof state)}
                    />
                </div>
                <span className="flex-1" />
                <button type="button" onClick={() => void load()} className="rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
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
            ) : rows.length ? (
                <div className="flex flex-col gap-0.5">
                    {rows.map((item) => (
                        <ItemRow key={item.key} item={item} selected={selectedKey === item.key} hideRepo onSelect={onSelect} />
                    ))}
                </div>
            ) : (
                <EmptyState title={t(kind === "mr" ? "items.empty.mr" : "items.empty.issue")}>{t("items.empty.body")}</EmptyState>
            )}
        </div>
    );
}
