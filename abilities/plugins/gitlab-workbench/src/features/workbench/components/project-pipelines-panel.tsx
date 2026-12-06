import { useTranslation } from "@astravia-org/plugin-sdk";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { useCallback, useEffect, useState } from "react";
import { type ProjectPipeline, listProjectPipelines } from "../../../domain/pipelinese";
import { pipelineTone } from "../../../domain/gitlab-types";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { PipelinePanel } from "./pipeline-panel";
import type { PipelineWrite } from "./pipeline-panel";

/**
 * Every pipeline of the project, newest first, with the selected one expanded into stages and jobs.
 *
 * A failed pipeline is only actionable once you can see which stage stopped it, so the list and the
 * detail are the same surface instead of two screens.
 */
export function ProjectPipelinesPanel({
    deps,
    host,
    project,
    onWrite,
}: {
    deps: WorkbenchDeps;
    host: string;
    project: string;
    onWrite: (action: PipelineWrite) => void;
}) {
    const { t, locale } = useTranslation();
    const [items, setItems] = useState<ProjectPipeline[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [openId, setOpenId] = useState<number | null>(null);
    const [status, setStatus] = useState<"all" | "failed" | "success" | "running">("all");

    const load = useCallback(
        async (nextPage = 1) => {
            setLoading(true);
            setError(null);
            try {
                const result = await listProjectPipelines(deps.client, host, project, {
                    page: nextPage,
                    perPage: 25,
                    status: status === "all" ? undefined : status === "running" ? "running" : status,
                });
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
        [deps.client, host, project, status],
    );

    useEffect(() => {
        void load(1);
    }, [load]);

    if (error) {
        return (
            <div className="p-3">
                <EmptyState tone="warning" title={t("pipelines.loadFailed.title")} actions={<button type="button" onClick={() => void load(1)} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">{t("view.refresh")}</button>}>
                    {error instanceof Error ? error.message : String(error)}
                </EmptyState>
            </div>
        );
    }

    return (
        <div className="flex min-h-0 flex-col gap-1 px-1 pt-1">
            <div className="flex flex-wrap items-center gap-1 px-1.5">
                <div role="group" aria-label={t("pipelines.status")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                    {(["all", "running", "failed", "success"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={status === value}
                            onClick={() => setStatus(value)}
                            className={`h-6 rounded-md px-2 text-[11px] ${status === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {t(`pipelines.filter.${value}`)}
                        </button>
                    ))}
                </div>
                <span className="flex-1" />
                {total !== null ? <span className="text-[11px] tabular-nums text-muted-foreground">{total}</span> : null}
            </div>

            {loading && !items.length ? <InboxSkeleton rows={4} /> : null}
            {!loading && !items.length ? <EmptyState title={t("pipelines.empty.title")}>{t("pipelines.empty.body")}</EmptyState> : null}

            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {items.map((pipeline) => (
                    <li key={pipeline.id}>
                        <button
                            type="button"
                            onClick={() => setOpenId(openId === pipeline.id ? null : pipeline.id)}
                            aria-expanded={openId === pipeline.id}
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent/45"
                        >
                            <StatusPill tone={pipelineTone(pipeline.status)} label={t(`pipeline.status.${pipeline.status}`)} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] text-foreground">
                                    #{pipeline.id} · {pipeline.ref ?? "—"}
                                </span>
                                <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                                    {pipeline.source ?? ""}
                                    {pipeline.created_at ? ` · ${relativeTime(pipeline.created_at, locale)}` : ""}
                                </span>
                            </span>
                            {pipeline.web_url ? (
                                <span
                                    role="link"
                                    tabIndex={-1}
                                    aria-label={t("common.openInGitlab")}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        deps.openExternal(rewriteWebUrl(pipeline.web_url, publicHost(host, deps.store.getSettings().instances))!);
                                    }}
                                    className="mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
                                >
                                    <span aria-hidden="true" className="icon-[solar--square-arrow-right-up-linear] size-3.5" />
                                </span>
                            ) : null}
                        </button>
                        {openId === pipeline.id ? (
                            <div className="mb-1 rounded-lg bg-muted/30 px-2.5 py-2">
                                <PipelinePanel
                                    client={deps.client}
                                    host={host}
                                    project={project}
                                    refName={pipeline.ref ?? "HEAD"}
                                    onOpenExternal={deps.openExternal}
                                    onWrite={onWrite}
                                />
                            </div>
                        ) : null}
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
        </div>
    );
}
