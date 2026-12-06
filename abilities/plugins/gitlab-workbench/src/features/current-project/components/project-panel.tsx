import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import { GlabError } from "../../../domain/glab-client";
import { pipelineTone } from "../../../domain/gitlab-types";
import { fetchIssueCounts } from "../../../domain/issues";
import { type MergeRequestRow, type ProjectFacts, fetchPipeline, fetchProject, listMergeRequests, listPipelines } from "../../../domain/merge-requests";
import { type BranchStatus, fetchBranchStatus } from "../../../domain/local-branch";
import { diagnoseRemotePrompt } from "../../../domain/connect-guide";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { ConnectPanel } from "../../workbench/components/connect-panel";
import { useProjectProbe } from "../hooks/use-project-probe";
import { BranchCard } from "./branch-card";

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
    branch: BranchStatus | null;
    branchMr: MergeRequestRow | null;
    pipeline: { id: number; status: string; ref?: string; web_url?: string } | null;
    items: MergeRequestRow[];
}

/**
 * The project tab: the GitLab side of the folder this conversation works in.
 *
 * Same shape as the GitHub plugin's panel — header, one card of numbers, one card for the branch
 * (with its merge request / next step), then the project's open merge requests. The branch card is
 * the important one: it answers "where am I, and what should I do here" without leaving the chat.
 */
export function ProjectPanel({ deps }: { deps: WorkbenchDeps }) {
    const { t, locale } = useTranslation();
    const { cwd, active } = useActivityTabSafe();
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
        if (!host || !path || !cwd) return;
        setLoading(true);
        setError(null);
        try {
            const [project, open, assigned, issues, branch] = await Promise.all([
                fetchProject(deps.client, host, path),
                listMergeRequests(deps.client, host, path, { state: "opened", perPage: 10 }),
                listMergeRequests(deps.client, host, path, { scope: "assigned_to_me", state: "opened", perPage: 1 }),
                fetchIssueCounts(deps.client, host, path),
                fetchBranchStatus(deps.client, cwd),
            ]);
            // 目前所在分支：它的合并请求与最新流水线，比默认分支更能说明「现在在干什么」。
            const ref = branch?.name ?? project.default_branch ?? "main";
            const [branchMrs, pipelines] = await Promise.all([
                listMergeRequests(deps.client, host, path, { state: "all", sourceBranch: ref, perPage: 1 }).catch(() => null),
                listPipelines(deps.client, host, path, ref, 1).catch(() => []),
            ]);
            const latest = pipelines[0] ?? null;
            const detail = latest ? await fetchPipeline(deps.client, host, path, latest.id).catch(() => null) : null;
            setOverview({
                project,
                openMergeRequests: open.total ?? open.items.length,
                assignedToMe: assigned.total ?? assigned.items.length,
                openIssues: issues.opened,
                branch,
                branchMr: branchMrs?.items[0] ?? null,
                pipeline: latest ? { id: latest.id, status: latest.status, ref: latest.ref ?? ref, web_url: latest.web_url } : (detail?.pipeline ?? null),
                items: open.items,
            });
        } catch (reason) {
            setError(reason);
        } finally {
            setLoading(false);
        }
    }, [deps.client, host, path, cwd]);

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

    const stats = [
        { key: "open", label: t("project.stat.openMrs"), value: overview?.openMergeRequests },
        { key: "mine", label: t("project.stat.mine"), value: overview?.assignedToMe },
        { key: "issues", label: t("project.stat.openIssues"), value: overview?.openIssues },
    ];

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1.5 border-b border-border/25 px-3 pt-2.5 pb-2">
                <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium" title={target.path}>
                    {target.path}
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

                {overview?.branch ? (
                    <div className="mt-2">
                        <BranchCard
                            deps={deps}
                            target={target}
                            status={overview.branch}
                            defaultBranch={overview.project?.default_branch ?? null}
                            mr={overview.branchMr}
                            pipeline={overview.pipeline}
                        />
                    </div>
                ) : null}

                <div className="mt-2 flex items-center gap-1.5 px-1 pt-1 pb-1.5">
                    <h4 className="m-0 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("project.openMergeRequests")}</h4>
                    <span className="flex-1" />
                    {overview?.pipeline ? <StatusPill tone={pipelineTone(overview.pipeline.status)} label={t(`pipeline.status.${overview.pipeline.status}`)} /> : null}
                </div>
                {overview?.items.length ? (
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {overview.items.map((mr) => (
                            <li key={mr.iid}>
                                <button
                                    type="button"
                                    onClick={() => deps.store.openPreview({ host: target.host, project: target.path, iid: mr.iid })}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/45"
                                >
                                    <span aria-hidden="true" className="mt-0.5 icon-[solar--git-pull-request-linear] size-3.5 shrink-0 text-muted-foreground/70" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] font-medium text-foreground">
                                            {mr.draft ? `${t("mr.draft")} ` : ""}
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

/** The host hook under a name that reads better inside this file. */
import { useActivityTab as useActivityTabSafe } from "@astravia-org/plugin-sdk";
