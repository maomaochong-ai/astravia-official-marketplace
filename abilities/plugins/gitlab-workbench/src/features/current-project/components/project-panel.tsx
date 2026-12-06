import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import { GlabError } from "../../../domain/glab-client";
import { pipelineTone } from "../../../domain/gitlab-types";
import { fetchIssueCounts } from "../../../domain/issues";
import { type MergeRequestRow, type ProjectFacts, fetchPipeline, fetchProject, listMergeRequests, listPipelines } from "../../../domain/merge-requests";
import { type BranchStatus, fetchBranchStatus } from "../../../domain/local-branch";
import { listProjectPipelines } from "../../../domain/pipelinese";
import { type CommitRow, listCommits } from "../../../domain/project-extras";
import { diagnoseRemotePrompt } from "../../../domain/connect-guide";
import { EmptyState } from "../../../shared/components/empty-state";
import { GitLabMark } from "../../../shared/components/gitlab-mark";
import { MergeRequestRow as MrRow } from "../../../shared/components/merge-request-row";
import { SectionHeading } from "../../../shared/components/section-heading";
import { publicHost, webBase } from "../../../domain/web-links";
import { ProjectPicker } from "../../workbench/components/project-picker";
import { ProjectStatsCard } from "./project-stats-card";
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
    /** 最近的提交（活动面板的「刚才有人动了什么」）。 */
    commits: CommitRow[];
    /** 最近的流水线（比单条状态更能说明当前是否健康）。 */
    pipelines: Array<{ id: number; status: string; ref?: string; web_url?: string }>;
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
    const linkInstances = deps.store.getSettings().instances;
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
    const unmatched = probe?.kind === "project" && !probe.matched;
    const host = target?.host ?? null;
    const path = target?.path ?? null;

    const load = useCallback(async () => {
        if (!host || !path || !cwd) return;
        setLoading(true);
        setError(null);
        try {
            // 分开等：一条读失败（老版本实例少某个端点）不该把整张卡的六个数一起清空。
            const [facts, openResult, assignedResult, issueCounts, branchResult] = await Promise.allSettled([
                fetchProject(deps.client, host, path),
                listMergeRequests(deps.client, host, path, { state: "opened", perPage: 10 }),
                listMergeRequests(deps.client, host, path, { scope: "assigned_to_me", state: "opened", perPage: 1 }),
                fetchIssueCounts(deps.client, host, path),
                fetchBranchStatus(deps.client, cwd),
            ]);
            if (facts.status === "rejected") {
                throw facts.reason instanceof Error ? facts.reason : new Error(String(facts.reason));
            }
            const project = facts.value;
            const open = openResult.status === "fulfilled" ? openResult.value : null;
            const assigned = assignedResult.status === "fulfilled" ? assignedResult.value : null;
            const issues = issueCounts.status === "fulfilled" ? issueCounts.value : null;
            const branch = branchResult.status === "fulfilled" ? branchResult.value : null;
            const partialFailure = [openResult, assignedResult, issueCounts].find((entry) => entry.status === "rejected");
            // 目前所在分支：它的合并请求与最新流水线，比默认分支更能说明「现在在干什么」。
            const ref = branch?.name ?? project.default_branch ?? "main";
            const [branchMrs, pipelines] = await Promise.all([
                listMergeRequests(deps.client, host, path, { state: "all", sourceBranch: ref, perPage: 1 }).catch(() => null),
                listPipelines(deps.client, host, path, ref, 1).catch(() => []),
            ]);
            const latest = pipelines[0] ?? null;
            const detail = latest ? await fetchPipeline(deps.client, host, path, latest.id).catch(() => null) : null;
            // 活动面板要「有用」而不是只报数字：把最近提交与最近流水线一起带出来。
            const [recentCommits, recentPipelines] = await Promise.all([
                listCommits(deps.client, host, path, { page: 1, perPage: 5, ref: branch?.name }).catch(() => null),
                listProjectPipelines(deps.client, host, path, { perPage: 4 }).catch(() => null),
            ]);
            setOverview({
                project,
                openMergeRequests: open ? (open.total ?? open.items.length) : null,
                assignedToMe: assigned ? (assigned.total ?? assigned.items.length) : null,
                openIssues: issues ? issues.opened : null,
                branch,
                branchMr: branchMrs?.items[0] ?? null,
                pipeline: latest ? { id: latest.id, status: latest.status, ref: latest.ref ?? ref, web_url: latest.web_url } : (detail?.pipeline ?? null),
                items: open?.items ?? [],
                commits: recentCommits?.items ?? [],
                pipelines: recentPipelines?.items ?? [],
            });
            // 只有部分读失败时说清楚是哪一类，而不是让六个数字一起变成“→”。
            setError(
                partialFailure && partialFailure.status === "rejected"
                    ? partialFailure.reason instanceof Error
                        ? partialFailure.reason
                        : new Error(String(partialFailure.reason))
                    : null,
            );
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
                <EmptyState title={t("project.noFolder.title")}>{t("project.noFolder.body")}</EmptyState>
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
                    onLogin={() => deps.login(target.host)}
                    onRetry={() => {
                        // 用户刚让 AI 装好 glab：应用进程的 PATH 是启动时的快照，先丢掉旧结论再重探。
                        deps.client.forgetExecutable();
                        void load();
                    }}
                />
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1 px-3 pt-3 pb-2">
                <GitLabMark className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                    <ProjectPicker
                        deps={deps}
                        project={target}
                        hosts={[target.host, ...deps.store.getSettings().instances]}
                        onPick={(next) => {
                            // 换仓库＝换这个活动面板盯着的项目：记进最近项目并让探测结果指向它。
                            void deps.store.saveSettings({
                                ...deps.store.getSettings(),
                                recentProjects: [`${next.host}:${next.path}`, ...deps.store.getSettings().recentProjects.filter((key) => key !== `${next.host}:${next.path}`)].slice(0, 12),
                            });
                            deps.openProject(next);
                        }}
                    />
                </span>
                <button
                    type="button"
                    onClick={() => void load()}
                    disabled={loading}
                    aria-label={t("view.refresh")}
                    title={t("view.refresh")}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                    <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
                <button
                    type="button"
                    onClick={() => deps.openProject(target)}
                    aria-label={t("project.openInWorkbench")}
                    title={t("project.openInWorkbench")}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                    <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3.5" />
                </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
                {unmatched ? (
                    <div className="mb-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
                        <p className="m-0">{t("project.unmatched.body", { host: target.host })}</p>
                        <button
                            type="button"
                            onClick={() => {
                                const settings = deps.store.getSettings();
                                const bare = (value: string) => value.toLowerCase().replace(/^https?:\/\//, "");
                                const next = settings.instances.some((entry) => bare(entry) === target.host) ? settings.instances : [target.host, ...settings.instances];
                                void deps.store.saveSettings({ ...settings, instances: next }).then(() => {
                                    if (cwd) deps.probes.retry(cwd);
                                    deps.login(target.host);
                                });
                            }}
                            className="mt-1.5 rounded-md bg-amber-500/20 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-500/30 dark:text-amber-300"
                        >
                            {t("project.unmatched.add", { host: target.host })}
                        </button>
                    </div>
                ) : null}
                {error ? (
                    <p className="m-0 mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                        {t("project.loadFailed", { message: error instanceof Error ? error.message : String(error) })}
                    </p>
                ) : null}

                <ProjectStatsCard
                    project={overview?.project ?? null}
                    baseUrl={`${webBase(publicHost(target.host, deps.store.getSettings().instances))}/${target.path}`}
                    openMergeRequests={overview?.openMergeRequests ?? null}
                    assignedToMe={overview?.assignedToMe ?? null}
                    openIssues={overview?.openIssues ?? null}
                    onOpen={deps.openExternal}
                    locale={locale}
                />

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

                {/* 没有打开的合并请求时整块不渲染：一句「没有」占掉半屏没有信息量。 */}
                {/* 快捷入口：常用的四个页面，省掉「先去打开工作台再切 tab」。 */}
                {overview ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1 px-1">
                        {(
                            [
                                ["mergeRequests", "icon-[solar--git-pull-request-linear]", `/-/merge_requests`],
                                ["issues", "icon-[solar--clipboard-list-linear]", `/-/issues`],
                                ["pipelines", "icon-[solar--play-circle-linear]", `/-/pipelines`],
                                ["files", "icon-[solar--folder-with-files-linear]", `/-/tree/${encodeURIComponent(overview.branch?.name ?? overview.project?.default_branch ?? "main")}`],
                            ] as const
                        ).map(([key, icon, suffix]) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => deps.openExternal(`${webBase(publicHost(target.host, linkInstances))}/${target.path}${suffix}`)}
                                className="inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                            >
                                <span aria-hidden="true" className={`${icon} size-3 shrink-0 text-muted-foreground`} />
                                {t(`tab.${key}`)}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() => deps.openProject(target)}
                            className="ml-auto inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                        >
                            <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3 shrink-0 text-muted-foreground" />
                            {t("project.openInWorkbench")}
                        </button>
                    </div>
                ) : null}

                {overview?.commits.length ? (
                    <>
                        <SectionHeading title={t("project.recentCommits")} count={overview.commits.length} />
                        <div className="flex flex-col gap-0.5">
                            {overview.commits.map((commit) => (
                                <button
                                    key={commit.id}
                                    type="button"
                                    onClick={() => deps.openExternal(`${webBase(publicHost(target.host, linkInstances))}/${target.path}/-/commit/${commit.id}`)}
                                    className="flex items-start gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-accent/45"
                                >
                                    <span aria-hidden="true" className="mt-0.5 icon-[solar--git-commit-linear] size-3.5 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] text-foreground">{commit.title}</span>
                                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="font-mono">{commit.shortId}</span>
                                            {commit.authorName ? <span className="truncate">· {commit.authorName}</span> : null}
                                            {commit.authoredAt ? <span className="shrink-0">· {relativeTime(commit.authoredAt, locale)}</span> : null}
                                        </span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </>
                ) : null}

                {overview?.pipelines.length ? (
                    <>
                        <SectionHeading title={t("project.recentPipelines")} count={overview.pipelines.length} />
                        <div className="flex flex-col gap-0.5">
                            {overview.pipelines.map((row) => (
                                <button
                                    key={row.id}
                                    type="button"
                                    onClick={() => deps.openExternal(`${webBase(publicHost(target.host, linkInstances))}/${target.path}/-/pipelines/${row.id}`)}
                                    className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-accent/45"
                                >
                                    <StatusPill tone={pipelineTone(row.status)} label={t(`pipeline.status.${row.status}`)} />
                                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">#{row.id}</span>
                                    {row.ref ? <span className="min-w-0 shrink-0 truncate text-[10px] text-muted-foreground">{row.ref}</span> : null}
                                </button>
                            ))}
                        </div>
                    </>
                ) : null}

                {overview?.items.length ? (
                    <>
                        <SectionHeading
                            title={t("project.openMergeRequests")}
                            count={overview.openMergeRequests ?? undefined}
                            action={overview.pipeline ? <StatusPill tone={pipelineTone(overview.pipeline.status)} label={t(`pipeline.status.${overview.pipeline.status}`)} /> : undefined}
                        />
                        <div className="flex flex-col gap-0.5">
                            {overview.items.map((mr) => (
                                <MrRow
                                    key={mr.iid}
                                    mr={mr}
                                    hideProject
                                    onOpen={(row) => deps.store.openPreview({ host: target.host, project: target.path, iid: row.iid })}
                                />
                            ))}
                        </div>
                    </>
                ) : loading && !overview ? (
                    <p className="m-0 px-2 py-1 text-[12px] text-muted-foreground">{t("project.loading")}</p>
                ) : null}
            </div>
        </div>
    );
}

/** The host hook under a name that reads better inside this file. */
import { useActivityTab as useActivityTabSafe } from "@astravia-org/plugin-sdk";
