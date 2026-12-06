import { Button } from "@astravia-org/ui";
import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { InboxItem } from "../../../domain/inbox";
import { type RemoteTarget, projectKey } from "../../../domain/instance";
import { type MergeRequestRow, fetchMergeRequest, fetchMergeRequestDiffs, listMergeRequests } from "../../../domain/merge-requests";
import { type CommitRow, type MemberRow, type MilestoneRow, accessLabel, fetchCommit, listCommits, listMembers, listMilestones } from "../../../domain/project-extras";
import { type WriteAction, planWrite, runWrite } from "../../../domain/write-actions";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { MergeRequestRow as MrRow } from "../../../shared/components/merge-request-row";
import { SectionHeading } from "../../../shared/components/section-heading";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useStoreState } from "../../../shared/state/use-store-state";
import { ConnectPanel } from "./connect-panel";
import { FileDiffView } from "./file-diff-view";
import { InboxList } from "./inbox-list";
import { IssuesPanel } from "./issues-panel";
import { LoginDialog } from "./login-dialog";
import { MergeRequestDetailPane } from "./merge-request-detail-pane";
import {
    CommitDetailPane,
    CommitsPanel,
    MemberDetailPane,
    MembersPanel,
    MergeRequestsPanel,
    MilestoneDetailPane,
    MilestonesPanel,
} from "./project-tabs";
import { PipelinePanel } from "./pipeline-panel";
import { ProjectFilesPanel } from "./project-files-panel";
import { ProjectPipelinesPanel } from "./project-pipelines-panel";

import { SettingsDialog } from "./settings-dialog";
import { WriteConfirmDialog } from "./write-confirm-dialog";

type TabId = "inbox" | "mergeRequests" | "issues" | "pipelines" | "commits" | "files" | "members" | "milestones";

const FRESH_ON_OPEN_MS = 60_000;
const PER_PAGE = 25;
const TABS: readonly TabId[] = ["inbox", "mergeRequests", "issues", "pipelines", "commits", "files", "members", "milestones"];

type PendingWrite =
    | { kind: "comment"; body: string }
    | { kind: "approve" }
    | { kind: "unapprove" }
    | { kind: "merge" }
    | { kind: "close" }
    | { kind: "reopen" }
    | { kind: "retry-pipeline"; pipelineId: number }
    | { kind: "cancel-pipeline"; pipelineId: number }
    | { kind: "retry-job"; jobId: number }
    | { kind: "cancel-job"; jobId: number };

/**
 * The GitLab page, in the shape of a mail client: a list on the left, the open item on the right.
 *
 * Every tab answers one question about one project — what is waiting (inbox), what is open
 * (merge requests, issues), what ran (pipelines, commits), what is inside (files), who is on it
 * (members, milestones). Selecting a row never navigates away; the right pane is where the detail
 * and the actions live, so the list keeps its scroll position and the user keeps their place.
 */
export function WorkbenchView({ deps }: { deps: WorkbenchDeps }) {
    const { t, locale } = useTranslation();
    const state = useStoreState(deps.store);
    const [tab, setTab] = useState<TabId>("inbox");
    const [selected, setSelected] = useState<InboxItem | null>(null);
    const [project, setProject] = useState<RemoteTarget | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [loginHost, setLoginHost] = useState<string | null>(null);
    const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
    const [openMr, setOpenMr] = useState<MergeRequestRow | null>(null);
    const [openCommit, setOpenCommit] = useState<CommitRow | null>(null);
    const [openMember, setOpenMember] = useState<MemberRow | null>(null);
    const [openMilestone, setOpenMilestone] = useState<{ title: string; body: string; url?: string; due?: string | null } | null>(null);

    useEffect(() => {
        void deps.store.load().then(() => {
            const snapshot = deps.store.getState().snapshot;
            if (!snapshot || Date.now() - snapshot.fetchedAt > FRESH_ON_OPEN_MS) void deps.store.refresh();
        });
    }, [deps.store]);

    // Other surfaces can hand the page a project or an item.
    useEffect(() => {
        if (!state.focusProject) return;
        const [host, ...rest] = state.focusProject.split(":");
        setProject({ host, path: rest.join(":") });
        setTab("mergeRequests");
        deps.store.openProject(null);
    }, [state.focusProject, deps.store]);

    useEffect(() => {
        if (!state.focusItem) return;
        setSelected(state.focusItem);
        setProject({ host: state.focusItem.host, path: state.focusItem.project });
        setTab("mergeRequests");
        deps.store.focus(null);
    }, [state.focusItem, deps.store]);

    useEffect(() => {
        if (!state.settingsRequested) return;
        deps.store.clearSettingsRequest();
        setSettingsOpen(true);
    }, [state.settingsRequested, deps.store]);

    useEffect(() => {
        if (state.loginHost === null) return;
        const host = state.loginHost;
        deps.store.clearLoginRequest();
        setLoginHost(host);
    }, [state.loginHost, deps.store]);

    // Actions live in the host's page header, not in a second toolbar inside the page.
    useEffect(() => {
        deps.setHeader({
            right: (
                <div className="no-drag flex items-center gap-1">
                    {state.snapshot ? (
                        <span className="mr-1 text-[11px] text-muted-foreground">
                            {t("view.updated", { time: relativeTime(new Date(state.snapshot.fetchedAt).toISOString(), locale) })}
                        </span>
                    ) : null}
                    <button
                        type="button"
                        onClick={() => void deps.store.refresh()}
                        disabled={state.refreshing}
                        aria-label={t("view.refresh")}
                        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                    >
                        <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-4 ${state.refreshing ? "animate-spin" : ""}`} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        aria-label={t("settings.title")}
                        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                        <span aria-hidden="true" className="icon-[solar--settings-linear] size-4" />
                    </button>
                </div>
            ),
        });
    });
    useEffect(() => () => deps.setHeader(null), [deps]);

    const confirmWrite = async (action: WriteAction) => {
        if (!project) return;
        try {
            await runWrite(deps.client, planWrite(action, { host: project.host, project: project.path, iid: selected?.iid ?? undefined }), {
                host: project.host,
                project: project.path,
            });
            deps.notify(t("write.done"));
            setPendingWrite(null);
            await deps.store.refresh();
        } catch (error) {
            deps.notify(t("write.failed"), error);
        }
    };

    const openItem = (item: InboxItem) => {
        setSelected(item);
        setProject({ host: item.host, path: item.project });
        setTab("mergeRequests");
    };

    const attention = state.snapshot?.items ?? [];
    const failures = state.snapshot?.failures ?? [];
    const needsSetup =
        state.connection.kind === "not-installed" ||
        state.connection.kind === "not-authenticated" ||
        state.connection.kind === "token-invalid" ||
        state.connection.kind === "command-disabled";
    const projectLabel = project ? projectKey(project.host, project.path).split(":")[1] : null;
    const recent = state.settings.recentProjects.filter((key) => key !== (project ? `${project.host}:${project.path}` : ""));

    const listColumn = useMemo(() => {
        if (needsSetup) {
            const kind = state.connection.kind;
            return (
                <ConnectPanel
                    need={
                        kind === "command-disabled"
                            ? "command-disabled"
                            : kind === "token-invalid"
                              ? "token-invalid"
                              : kind === "not-authenticated"
                                ? "not-authenticated"
                                : kind === "not-installed"
                                  ? "not-installed"
                                  : "error"
                    }
                    host={state.settings.instances[0] ?? project?.host}
                    message={kind === "error" || kind === "token-invalid" || kind === "not-installed" ? state.connection.message : undefined}
                    deps={deps}
                    onLogin={() => setLoginHost(state.settings.instances[0] ?? project?.host ?? "")}
                    onRetry={() => {
                        deps.client.forgetExecutable();
                        void deps.store.refresh();
                    }}
                />
            );
        }
        if (tab === "inbox") {
            if (!state.loaded) return <InboxSkeleton />;
            if (!attention.length) {
                return (
                    <EmptyState
                        title={t("inbox.empty.title")}
                        actions={
                            <Button variant="secondary" size="sm" onClick={() => void deps.store.refresh()}>
                                {t("view.refresh")}
                            </Button>
                        }
                    >
                        {t("inbox.empty.body")}
                    </EmptyState>
                );
            }
            return (
                <InboxList
                    items={attention}
                    selectedKey={selected?.key ?? null}
                    onSelect={openItem}
                    onMarkHandled={(item: InboxItem) => {
                        void deps.store
                            .markHandled(item)
                            .then(({ failed }: { failed: number }) => {
                                if (failed) deps.notify(t("inbox.markFailed"));
                            })
                            .catch((error: unknown) => deps.notify(t("inbox.markFailed"), error));
                    }}
                />
            );
        }
        if (!project) {
            return (
                <div className="flex flex-col gap-2 p-1">
                    <p className="m-0 px-1 text-[12px] text-muted-foreground">{t("project.pick.body")}</p>
                    {recent.length ? (
                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {recent.map((key) => {
                                const [host, ...rest] = key.split(":");
                                const path = rest.join(":");
                                return (
                                    <li key={key}>
                                        <button
                                            type="button"
                                            onClick={() => setProject({ host, path })}
                                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-accent/45"
                                        >
                                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground">{path}</span>
                                            <span className="shrink-0 text-[10px] text-muted-foreground">{host}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : null}
                </div>
            );
        }
        if (tab === "issues") return <IssuesPanel deps={deps} host={project.host} project={project.path} />;
        if (tab === "pipelines") return <ProjectPipelinesPanel deps={deps} host={project.host} project={project.path} onWrite={(action) => setPendingWrite(action)} />;
        if (tab === "files") return <ProjectFilesPanel deps={deps} host={project.host} project={project.path} />;
        if (tab === "commits") return <CommitsPanel deps={deps} project={project} />;
        if (tab === "members") return <MembersPanel deps={deps} project={project} />;
        if (tab === "milestones") return <MilestonesPanel deps={deps} project={project} />;
        return <MergeRequestsPanel deps={deps} project={project} onOpen={setOpenMr} />;
    }, [needsSetup, state.connection, state.loaded, state.snapshot, tab, attention, selected, project, locale, t, deps, recent]);

    // The right pane: whatever the current tab has open.
    useEffect(() => {
        setOpenMr(null);
        setOpenCommit(null);
        setOpenMember(null);
        setOpenMilestone(null);
    }, [tab, project?.host, project?.path]);

    const detail = useMemo(() => {
        if (!project) return null;
        if (tab === "mergeRequests" && openMr) {
            return (
                <MergeRequestDetailPane
                    deps={deps}
                    host={project.host}
                    project={project.path}
                    mr={openMr}
                    onWrite={(pending) => setPendingWrite(pending)}
                    onClose={() => setOpenMr(null)}
                />
            );
        }
        if (tab === "commits" && openCommit) return <CommitDetailPane deps={deps} project={project} commit={openCommit} onClose={() => setOpenCommit(null)} />;
        if (tab === "members" && openMember) return <MemberDetailPane member={openMember} locale={locale} onClose={() => setOpenMember(null)} deps={deps} project={project} />;
        if (tab === "milestones" && openMilestone) return <MilestoneDetailPane milestone={openMilestone} deps={deps} onClose={() => setOpenMilestone(null)} />;
        return null;
    }, [tab, openMr, openCommit, openMember, openMilestone, project, deps, locale]);

    return (
        <div className="relative flex h-full min-h-0 flex-col bg-background text-foreground">
            <div className="mx-auto w-full max-w-6xl shrink-0 px-6 pt-6">
                <div className="flex min-w-0 items-baseline gap-2">
                    <h1 className="m-0 text-base font-semibold tracking-tight">{t("view.title")}</h1>
                    {projectLabel ? <span className="min-w-0 truncate text-[12px] text-muted-foreground">{projectLabel}</span> : null}
                    <span className="flex-1" />
                    {recent.length && project ? (
                        <label className="flex shrink-0 items-center gap-1">
                            <span className="sr-only">{t("project.switch")}</span>
                            <select
                                value={`${project.host}:${project.path}`}
                                onChange={(event) => {
                                    const [host, ...rest] = event.target.value.split(":");
                                    setProject({ host, path: rest.join(":") });
                                }}
                                className="h-6 max-w-[14rem] rounded-md bg-muted/60 px-1.5 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <option value={`${project.host}:${project.path}`}>{project.path}</option>
                                {recent.map((key) => {
                                    const [host, ...rest] = key.split(":");
                                    return (
                                        <option key={key} value={key}>
                                            {rest.join(":")} · {host}
                                        </option>
                                    );
                                })}
                            </select>
                        </label>
                    ) : null}
                    {failures.length ? <span className="shrink-0 truncate text-[11px] text-amber-600 dark:text-amber-400">{t("view.partialFailure", { count: failures.length })}</span> : null}
                </div>
                <p className="m-0 mt-1 text-[12px] leading-relaxed text-muted-foreground">{t("view.description")}</p>

                <div role="tablist" aria-label={t("view.title")} className="mt-3 flex flex-wrap gap-1">
                    {TABS.map((id) => (
                        <Button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={tab === id}
                            variant={tab === id ? "secondary" : "ghost"}
                            size="sm"
                            className="gap-1.5 rounded-full"
                            onClick={() => setTab(id)}
                        >
                            {t(`tab.${id}`)}
                            {id === "inbox" && attention.length ? (
                                <span className="rounded-full bg-background/60 px-1.5 text-[11px] leading-4 tabular-nums text-muted-foreground">{attention.length}</span>
                            ) : null}
                        </Button>
                    ))}
                </div>
            </div>

            <div className="mt-2 min-h-0 flex-1">
                <div className="mx-auto flex h-full w-full max-w-6xl gap-3 px-4 pb-6">
                    <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${detail ? "rounded-2xl border border-border/40 bg-muted/10" : ""}`}>{listColumn}</div>
                    {detail ? <aside className="min-h-0 w-[min(480px,46%)] shrink-0 overflow-hidden rounded-2xl border border-border/40 bg-background">{detail}</aside> : null}
                </div>
            </div>

            {loginHost !== null ? (
                <LoginDialog
                    deps={deps}
                    host={loginHost || project?.host || state.settings.instances[0]}
                    knownHosts={[...(project ? [project.host] : []), ...state.settings.instances]}
                    onClose={() => setLoginHost(null)}
                    onSuccess={() => {
                        deps.client.forgetExecutable();
                        void deps.store.refresh();
                    }}
                />
            ) : null}
            {settingsOpen ? (
                <SettingsDialog
                    settings={state.settings}
                    deps={deps}
                    onClose={() => setSettingsOpen(false)}
                    onSave={(next) => deps.store.saveSettings(next)}
                    onCheck={async (host) => {
                        deps.client.forgetExecutable();
                        return deps.store.checkHost(host);
                    }}
                />
            ) : null}
            {pendingWrite && project ? (
                <WriteConfirmDialog
                    action={pendingWrite}
                    request={{ host: project.host, project: project.path, iid: selected?.iid ?? undefined }}
                    onCancel={() => setPendingWrite(null)}
                    onConfirm={confirmWrite}
                />
            ) : null}
        </div>
    );
}
