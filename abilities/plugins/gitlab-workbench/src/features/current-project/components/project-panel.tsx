import { useActivityTab, useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import { type MergeRequestRow, type ProjectFacts, fetchProject, listMergeRequests } from "../../../domain/merge-requests";
import { EmptyState } from "../../../shared/components/empty-state";
import { diagnoseRemotePrompt } from "../../../domain/connect-guide";
import { StatusPill } from "../../../shared/components/status-pill";
import { pipelineTone } from "../../../domain/gitlab-types";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useProjectProbe } from "../hooks/use-project-probe";

const POLL_MS = 60_000;

/**
 * The activity tab: the repository side of the project this conversation works in.
 *
 * It answers one question — "what is open here right now" — and hands anything deeper to the
 * workbench page, which has room for a diff and a pipeline.
 */
export function ProjectPanel({ deps }: { deps: WorkbenchDeps }) {
    const { t, locale } = useTranslation();
    const { cwd, active } = useActivityTab();
    const probe = useProjectProbe(deps.probes, cwd);
    const [project, setProject] = useState<ProjectFacts | null>(null);
    const [items, setItems] = useState<MergeRequestRow[]>([]);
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
            const [facts, page] = await Promise.all([
                fetchProject(deps.client, host, path),
                listMergeRequests(deps.client, host, path, { state: "opened", perPage: 10 }),
            ]);
            setProject(facts);
            setItems(page.items);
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
                    actions={
                        <button type="button" onClick={() => deps.store.requestSettings()} className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent">
                            {t("connect.openSettings")}
                        </button>
                    }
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
                            <button
                                type="button"
                                onClick={() => deps.store.requestSettings()}
                                className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent"
                            >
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

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1.5 border-b border-border/25 px-3 pt-2.5 pb-2">
                <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium" title={path ?? undefined}>
                    {path}
                </span>
                <button
                    type="button"
                    onClick={() => void load()}
                    disabled={loading}
                    aria-label={t("view.refresh")}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                    <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
                <button
                    type="button"
                    onClick={() => deps.openProject(target)}
                    aria-label={t("project.openInWorkbench")}
                    title={t("project.openInWorkbench")}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                    <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3.5" />
                </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
                {error ? (
                    <p className="m-0 mx-1 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                        {t("project.loadFailed", { message: error instanceof Error ? error.message : String(error) })}
                    </p>
                ) : null}

                {project ? (
                    <dl className="m-0 mb-1 grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-border/20">
                        {[
                            { label: t("project.stat.stars"), value: project.star_count ?? 0 },
                            { label: t("project.stat.forks"), value: project.forks_count ?? 0 },
                            { label: t("project.stat.issues"), value: project.open_issues_count ?? 0 },
                        ].map((stat) => (
                            <div key={stat.label} className="bg-background/60 px-2 py-1.5">
                                <dt className="truncate text-[10px] text-muted-foreground">{stat.label}</dt>
                                <dd className="m-0 text-sm font-semibold tabular-nums text-foreground">{stat.value}</dd>
                            </div>
                        ))}
                    </dl>
                ) : null}

                <h4 className="m-0 px-1 pt-2 pb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("project.openMergeRequests")}</h4>
                {items.length ? (
                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                        {items.map((mr) => (
                            <li key={mr.iid}>
                                <button
                                    type="button"
                                    onClick={() => target && deps.store.openPreview({ host: target.host, project: target.path, iid: mr.iid })}
                                    className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/50"
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[12px] font-medium text-foreground">{mr.title}</span>
                                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="shrink-0 tabular-nums">!{mr.iid}</span>
                                            {mr.head_pipeline ? <StatusPill tone={pipelineTone(mr.head_pipeline.status)} label={t(`pipeline.status.${mr.head_pipeline.status}`)} /> : null}
                                            {mr.author ? <span className="truncate">@{mr.author.username}</span> : null}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="m-0 px-1 text-[12px] text-muted-foreground">{loading ? t("project.loading") : t("project.noOpenMergeRequests")}</p>
                )}
                <span className="mt-2 block px-1 text-[10px] text-muted-foreground">{locale === "zh" ? "新标签页打开 GitLab 需要手动点击" : ""}</span>
            </div>
        </div>
    );
}
