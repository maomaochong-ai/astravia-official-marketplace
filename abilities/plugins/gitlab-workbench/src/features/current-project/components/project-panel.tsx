import { useActivityTab, useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import { GlabError } from "../../../domain/glab-client";
import { pipelineTone } from "../../../domain/gitlab-types";
import { fetchIssueCounts } from "../../../domain/issues";
import { type MergeRequestRow, fetchPipeline, fetchProject, listMergeRequests, listPipelines, type PipelineJob, type ProjectFacts } from "../../../domain/merge-requests";
import { diagnoseRemotePrompt } from "../../../domain/connect-guide";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { ConnectPanel } from "../../workbench/components/connect-panel";
import { useProjectProbe } from "../hooks/use-project-probe";

const POLL_MS = 60_000;

type Need = "not-installed" | "not-authenticated" | "command-disabled";

function needOf(error: unknown): Need | null {
    if (!(error instanceof GlabError)) return null;
    if (error.code === "not-installed" || error.code === "not-authenticated" || error.code === "command-disabled") return error.code;
    return null;
}

interface Overview {
    project: ProjectFacts | null;
    openMergeRequests: number | null;
    assignedToMe: number | null;
    openIssues: number | null;
    pipeline: { id: number; status: string; ref?: string; web_url?: string; updatedAt?: string } | null;
    failedJobs: PipelineJob[];
    items: MergeRequestRow[];
}

/**
 * 活动栏：当前对话目录所属 GitLab 项目的一屏概览。
 *
 * 布局与 GitHub 那份插件一致——头部一行（项目路径 + 刷新 + 在工作台打开），下面是一张统计卡、
 * 一张流水线卡，再往下是打开中的合并请求列表。连不上 GitLab 时不再抛原始错误，而是换成
 * 可以点的连接引导（让 AI 装/登录、复制命令、重试）。
 */
export function ProjectPanel({ deps }: { deps: WorkbenchDeps }) {
    const { t, locale } = useTranslation();
    const { cwd, active } = useActivityTab();
    const probe = useProjectProbe(deps.probes, cwd);
    const [overview, setOverview] = useState<Overview | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (active && cwd) deps.probes.recheck(cwd);
    }, [active, cwd, deps.probes]);

    useEffect(() => {
        if (!cwd) return;
        const onFocus = () => deps.probes.recheck(cwd);
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [cwd, deps.probes]);

    const target = probe?.kind === "project" ? probe.target : null;
    const host = target?.host ?? null;
    const path = target?.path ?? null;

    const load = useCallback(async () => {
        if (!host || !path) return;
        setLoading(true);
        setError(null);
        try {
            const [project, open, assigned, issues] = await Promise.all([
                fetchProject(deps.client, host, path),
                listMergeRequests(deps.client, host, path, { state: "opened", perPage: 10 }),
                listMergeRequests(deps.client, host, path, { scope: "assigned_to_me", state: "opened", perPage: 1 }),
                fetchIssueCounts(deps.client, host, path),
            ]);
            // 默认分支的最新流水线：一条就够说明「这个项目现在是绿的还是红的」。
            const branch = project.default_branch ?? "main";
            const pipelines = await listPipelines(deps.client, host, path, branch, 1).catch(() => []);
            const latest = pipelines[0];
            const detail = latest ? await fetchPipeline(deps.client, host, path, latest.id).catch(() => null) : null;
            setOverview({
                project,
                openMergeRequests: open.total ?? open.items.length,
                assignedToMe: assigned.total ?? assigned.items.length,
                openIssues: issues.opened,
                pipeline: latest
                    ? { id: latest.id, status: latest.status, ref: latest.ref ?? branch, web_url: latest.web_url, updatedAt: undefined }
                    : null,
                failedJobs: (detail?.jobs ?? []).filter((job) => job.status === "failed").slice(0, 3),
                items: open.items,
            });
        } catch (reason) {
            setError(reason);
        } finally {
            setLoading(false);
        }
    }, [deps.client, host, path]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(() => {
        if (!active || !host) return;
        const timer = setInterval(() => void load(), POLL_MS);
        return () => clearInterval(timer);
    }, [active, host, load]);

    if (probe === undefined && cwd) {
        return <div className="p-2"><InboxSkeleton rows={3} /></div>;
    }
    if (!cwd) {
        return (
            <div className="p-3">
                <EmptyState
                    title={t("project.noFolder.title")}
                    actions={<button type="button" onClick={() => deps.store.requestSettings()} className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent">{t("connect.openSettings")}</button>}
                >
                    {t("project.noFolder.body")}
                </EmptyState>
            </div>
        );
    }
    if (!target && probe?.kind === "git-unavailable") {
        return (
            <div className="p-3">
                <EmptyState
                    tone="warning"
                    title={t("project.noGit.title")}
                    actions={
                        <>
                            <button type="button" onClick={() => deps.probes.retry(cwd)} className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90">
                                {t("project.noGit.retry")}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    deps.insertPrompt(diagnoseRemotePrompt(cwd));
                                    deps.notify(t("handoff.inserted"));
                                }}
                                className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent"
                            >
                                {t("project.askAi")}
                            </button>
                        </>
                    }
                >
                    {t("project.noGit.body")}
                </EmptyState>
            </div>
        );
    }
    if (!target) {
        return (
            <div className="p-3">
                <EmptyState
                    title={t("project.notProject.title")}
                    actions={
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    deps.insertPrompt(diagnoseRemotePrompt(cwd));
                                    deps.notify(t("handoff.inserted"));
                                }}
                                className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90"
                            >
                                {t("project.askAi")}
                            </button>
                            <button type="button" onClick={() => deps.store.requestSettings()} className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent">
                                {t("connect.openSettings")}
                            </button>
                        </>
                    }
                >
                    {t("project.notProject.body")}
                </EmptyState>
            </div>
        );
    }

    // 连不上 GitLab（没装 CLI / 没登录 / 命令被禁）时给可点的引导，而不是原始错误。
    const need = needOf(error);
    if (need) {
        return (
            <div className="p-2">
                <ConnectPanel
                    need={need}
                    host={target.host}
                    deps={deps}
                    onOpenSettings={() => deps.store.requestSettings()}
                    onRetry={() => {
                        // 用户刚让 AI 装好 glab：应用进程的 PATH 是启动时的快照，先丢掉旧结论再重探。
                        deps.client.forgetExecutable();
                        void load();
                    }}
                />
            </div>
        );
    }

    const pipeline = overview?.pipeline ?? null;
    const stats = [
        { key: "open", label: t("project.stat.openMrs"), value: overview?.openMergeRequests },
        { key: "mine", label: t("project.stat.mine"), value: overview?.assignedToMe },
        { key: "issues", label: t("project.stat.openIssues"), value: overview?.openIssues },
    ];

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1.5 border-b border-border/25 px-3 pt-2.5 pb-2">
                <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium" title={path ?? undefined}>
                    {path}
                </span>
                <span className="shrink-0 text-[10px] text-muted-foreground">{target.host}</span>
                <button
                    type="button"
                    onClick={() => void load()}
                    disabled={loading}
                    aria-label={t("view.refresh")}
                    title={t("view.refresh")}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                    <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
                <button
                    type="button"
                    onClick={() => deps.openProject(target)}
                    aria-label={t("project.openInWorkbench")}
                    title={t("project.openInWorkbench")}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                    <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3.5" />
                </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
                {error ? (
                    <p className="m-0 mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                        {t("project.loadFailed", { message: error instanceof Error ? error.message : String(error) })}
                    </p>
                ) : null}

                {/* 统计卡：与 GitHub 插件同一张卡片的写法（六格里取三格最有用的） */}
                <section aria-label={t("project.stats")} className="flex flex-col gap-2.5 rounded-2xl bg-muted/50 p-3">
                    {overview?.project?.description ? (
                        <p className="m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{overview.project.description}</p>
                    ) : null}
                    <div className="grid grid-cols-3 gap-1.5">
                        {stats.map((stat) => (
                            <div key={stat.key} className="flex flex-col items-start gap-0.5 rounded-xl bg-background/70 px-2.5 py-2">
                                <span className="text-[10px] text-muted-foreground">{stat.label}</span>
                                <span className="text-[15px] leading-tight font-semibold tabular-nums">{stat.value ?? (loading ? "…" : "—")}</span>
                            </div>
                        ))}
                    </div>
                </section>

                {/* 流水线卡：默认分支最新一条，失败时列出前几个失败 job */}
                <section aria-label={t("pipeline.title")} className="mt-2 flex flex-col gap-1.5 rounded-2xl bg-muted/50 p-3">
                    <div className="flex items-center gap-2">
                        <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("pipeline.latest")}</span>
                        <span className="flex-1" />
                        {pipeline?.web_url ? (
                            <button
                                type="button"
                                onClick={() => deps.openExternal(pipeline.web_url!)}
                                className="rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                {t("common.openInGitlab")}
                            </button>
                        ) : null}
                    </div>
                    {pipeline ? (
                        <>
                            <div className="flex flex-wrap items-center gap-2">
                                <StatusPill tone={pipelineTone(pipeline.status)} label={t(`pipeline.status.${pipeline.status}`)} />
                                <span className="truncate text-[11px] text-muted-foreground">
                                    #{pipeline.id} · {pipeline.ref}
                                    {pipeline.updatedAt ? ` · ${relativeTime(pipeline.updatedAt, locale)}` : ""}
                                </span>
                            </div>
                            {overview?.failedJobs.length ? (
                                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                    {overview.failedJobs.map((job) => (
                                        <li key={job.id} className="flex items-center gap-1.5 text-[11px]">
                                            <StatusPill tone="failed" label={job.name} />
                                            {job.failure_reason ? <span className="truncate text-muted-foreground">{job.failure_reason}</span> : null}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </>
                    ) : (
                        <p className="m-0 text-[11px] text-muted-foreground">{loading ? t("project.loading") : t("pipeline.none")}</p>
                    )}
                </section>

                <h4 className="m-0 px-1 pt-3 pb-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("project.openMergeRequests")}</h4>
                {overview?.items.length ? (
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {overview.items.map((mr) => (
                            <li key={mr.iid}>
                                <button
                                    type="button"
                                    onClick={() => deps.store.openPreview({ host: target.host, project: target.path, iid: mr.iid })}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/45"
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] font-medium text-foreground">
                                            {mr.draft ? t("mr.draft") + " " : ""}
                                            {mr.title}
                                        </span>
                                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="shrink-0 tabular-nums">!{mr.iid}</span>
                                            {mr.head_pipeline ? <StatusPill tone={pipelineTone(mr.head_pipeline.status)} label={t(`pipeline.status.${mr.head_pipeline.status}`)} /> : null}
                                            {mr.author?.username ? <span className="truncate">@{mr.author.username}</span> : null}
                                            {mr.updated_at ? <span className="shrink-0">· {relativeTime(mr.updated_at, locale)}</span> : null}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="m-0 px-1 text-[12px] text-muted-foreground">{loading ? t("project.loading") : t("project.noOpenMergeRequests")}</p>
                )}
            </div>
        </div>
    );
}
