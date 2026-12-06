import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import type { IssueRow } from "../../../domain/issues";
import { listIssues } from "../../../domain/issues";
import { EmptyState } from "../../../shared/components/empty-state";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { SearchField } from "./list-toolbar";

const PER_PAGE = 25;

/**
 * Issues of one project, defaulting to what is assigned to the user.
 *
 * "Assigned to me" is the view a workbench needs: the whole issue tracker belongs in GitLab, the
 * handful that are yours belongs here next to the merge requests.
 */
export function IssuesPanel({ deps, host, project }: { deps: WorkbenchDeps; host: string; project: string }) {
    const { t, locale } = useTranslation();
    const [scope, setScope] = useState<"assigned_to_me" | "all">("assigned_to_me");
    const [state, setState] = useState<"opened" | "closed" | "all">("opened");
    const [search, setSearch] = useState("");
    const [items, setItems] = useState<IssueRow[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);

    const load = useCallback(
        async (nextPage = 1) => {
            setLoading(true);
            setError(null);
            try {
                const result = await listIssues(deps.client, host, project, { scope, state, search, page: nextPage, perPage: PER_PAGE });
                setItems((previous) => (nextPage === 1 ? result.items : [...previous, ...result.items]));
                setTotal(result.total);
                setHasMore(result.hasMore);
                setPage(nextPage);
            } catch (reason) {
                setError(reason);
            } finally {
                setLoading(false);
            }
        },
        [deps.client, host, project, scope, state, search],
    );

    useEffect(() => {
        void load(1);
    }, [load]);

    const handOff = (issue: IssueRow) => {
        deps.insertPrompt(
            [
                `看一下 issue ${project}#${issue.iid} — "${issue.title}"。`,
                issue.web_url ? `链接：${issue.web_url}` : null,
                "",
                "先读代码与现有约定，说明问题出在哪、影响谁，再给一个最小修复方案；不要直接改远端。等我确认后再动手。",
            ]
                .filter((line): line is string => line !== null)
                .join("\n"),
        );
        deps.notify(t("handoff.inserted"));
    };

    return (
        <div className="flex min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-1 px-2.5 pb-1">
                <div role="group" aria-label={t("issues.scope")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                    {(["assigned_to_me", "all"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={scope === value}
                            onClick={() => setScope(value)}
                            className={`h-6 rounded-md px-2 text-[11px] ${scope === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(`issues.scope.${value}`)}
                        </button>
                    ))}
                </div>
                <div role="group" aria-label={t("issues.state")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                    {(["opened", "closed", "all"] as const).map((value) => (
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
                <span className="min-w-0 flex-1">
                    <SearchField value={search} onChange={setSearch} placeholder={t("filter.searchIssue")} />
                </span>
                {total !== null ? <span className="text-[11px] tabular-nums text-muted-foreground">{total}</span> : null}
            </div>

            {error ? (
                <EmptyState tone="warning" title={t("issues.loadFailed.title")} actions={<button type="button" onClick={() => void load(1)} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">{t("view.refresh")}</button>}>
                    {error instanceof Error ? error.message : String(error)}
                </EmptyState>
            ) : items.length ? (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {items.map((issue) => (
                        <li key={issue.iid}>
                            <div className="group flex items-start gap-2 rounded-lg px-2.5 py-2 hover:bg-accent/45">
                                <button type="button" onClick={() => handOff(issue)} className="min-w-0 flex-1 text-left">
                                    <span className="block truncate text-[13px] font-medium text-foreground">{issue.title}</span>
                                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                        <span className="shrink-0 tabular-nums">#{issue.iid}</span>
                                        {issue.assignees.length ? <span className="truncate">@{issue.assignees.map((who) => who.username).join(", ")}</span> : <span>{t("issues.unassigned")}</span>}
                                        {issue.updated_at ? <span className="shrink-0">· {relativeTime(issue.updated_at, locale)}</span> : null}
                                    </span>
                                    {issue.labels.length ? (
                                        <span className="mt-1 flex flex-wrap gap-1">
                                            {issue.labels.slice(0, 3).map((label) => (
                                                <span key={label} className="rounded-full bg-muted px-1.5 text-[10px] text-muted-foreground">
                                                    {label}
                                                </span>
                                            ))}
                                        </span>
                                    ) : null}
                                </button>
                                {issue.web_url ? (
                                    <button
                                        type="button"
                                        onClick={() => deps.openExternal(rewriteWebUrl(issue.web_url, publicHost(host, deps.store.getSettings().instances))!)}
                                        aria-label={t("common.openInGitlab")}
                                        className="mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
                                    >
                                        <span aria-hidden="true" className="icon-[solar--square-arrow-right-up-linear] size-3.5" />
                                    </button>
                                ) : null}
                            </div>
                        </li>
                    ))}
                    {hasMore ? (
                        <li className="px-3 pt-1">
                            <button type="button" onClick={() => void load(page + 1)} disabled={loading} className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent disabled:opacity-50">
                                {t("project.loadMore")}
                            </button>
                        </li>
                    ) : null}
                </ul>
            ) : (
                <EmptyState title={loading ? t("project.loading") : t(`issues.empty.${scope}`)}>{loading ? undefined : t("issues.empty.body")}</EmptyState>
            )}
        </div>
    );
}
