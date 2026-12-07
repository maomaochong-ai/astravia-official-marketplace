import { Button } from "@astravia-org/ui";
import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InboxItem } from "../../../domain/inbox";
import { type RemoteTarget, isHostLike, parseProjectKey, projectKey } from "../../../domain/instance";
import { type MergeRequestRow, fetchMergeRequest, fetchMergeRequestDiffs, listMergeRequests } from "../../../domain/merge-requests";
import { listProjects } from "../../../domain/projects";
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
import { ProjectPicker } from "./project-picker";
import { ProjectPipelinesPanel } from "./project-pipelines-panel";

import { SettingsDialog } from "./settings-dialog";
import { WriteConfirmDialog } from "./write-confirm-dialog";

type TabId = "inbox" | "mergeRequests" | "issues" | "pipelines" | "commits" | "files" | "members" | "milestones";

const FRESH_ON_OPEN_MS = 60_000;
const DETAIL_WIDTH_KEY = "gitlab-workbench.detailWidth";
/** 列表/详情容器的左内边距（`px-4`）；拖拽宽度要把它减掉，否则右栏总比指针位置宽一截。 */
const SPLIT_PADDING = 16;
const DETAIL_WIDTH_DEFAULT = 440;
const DETAIL_WIDTH_MIN = 320;
const DETAIL_WIDTH_MAX = 760;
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
    /** 写操作的目标 iid：从 inbox 来的是 selected，从列表点开的是 openMr。 */
    const [pendingIid, setPendingIid] = useState<number | null>(null);
    const [openMr, setOpenMr] = useState<MergeRequestRow | null>(null);
    const [openCommit, setOpenCommit] = useState<CommitRow | null>(null);
    const [openMember, setOpenMember] = useState<MemberRow | null>(null);
    const [openMilestone, setOpenMilestone] = useState<{ title: string; body: string; url?: string; due?: string | null } | null>(null);
    const [openMilestoneId, setOpenMilestoneId] = useState<number | null>(null);
    // 右栏宽度可拖：固定百分比在宽屏上浪费、在窄屏上挤跑列表。
    const [detailWidth, setDetailWidth] = useState<number>(() => {
        try {
            const raw = window.localStorage.getItem(DETAIL_WIDTH_KEY);
            const parsed = raw ? Number(raw) : Number.NaN;
            return Number.isFinite(parsed) ? Math.min(DETAIL_WIDTH_MAX, Math.max(DETAIL_WIDTH_MIN, parsed)) : DETAIL_WIDTH_DEFAULT;
        } catch {
            return 440;
        }
    });
    const containerRef = useRef<HTMLDivElement | null>(null);

    const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const move = (moveEvent: PointerEvent) => {
            const next = Math.min(DETAIL_WIDTH_MAX, Math.max(DETAIL_WIDTH_MIN, rect.right - SPLIT_PADDING - moveEvent.clientX));
            setDetailWidth(next);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        pointerCleanup.current = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
    }, []);

    // 宽度变化后落盘（拖拽结束时也会写一次，这里覆盖键盘/程序改动）。
    useEffect(() => {
        try {
            window.localStorage.setItem(DETAIL_WIDTH_KEY, String(Math.round(detailWidth)));
        } catch {
            // 无痕窗口等场景下 localStorage 不可用：仅本次会话生效。
        }
    }, [detailWidth]);

    /** 双击分割线回到默认宽度。 */
    const resetResize = () => setDetailWidth(DETAIL_WIDTH_DEFAULT);

    // 拖到一半切走页面时，别把 window 上的监听留在那里。
    const pointerCleanup = useRef<(() => void) | null>(null);
    useEffect(() => () => pointerCleanup.current?.(), []);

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

    const requestWrite = (action: WriteAction, iid: number | null) => {
        setPendingIid(iid);
        setPendingWrite(action);
    };

    const confirmWrite = async (action: WriteAction) => {
        if (!project) return;
        try {
            await runWrite(deps.client, planWrite(action, { host: project.host, project: project.path, iid: pendingIid ?? undefined }), {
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
    /**
     * 能连的实例：不要求 connection 已是 ready（从别的项目切回来它可能是 unknown），
     * 只要有实例就给出选择器。用 useMemo 保证引用稳定——选择器会把这份列表并进请求循环。
     */
    const pickerHosts = useMemo(() => {
        const connected =
            state.connection.kind === "ready" || state.connection.kind === "not-authenticated" || state.connection.kind === "token-invalid"
                ? state.connection.hosts
                : [];
        return [...new Set([...(project ? [project.host] : []), ...connected, ...state.settings.instances].filter((entry) => Boolean(entry) && isHostLike(entry)))];
    }, [project?.host, state.connection, state.settings.instances]);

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
            // 没有项目时不再只列「最近」：头部的仓库选择器才是入口，这里只说清楚下一步。
            return (
                <div className="p-1">
                    <EmptyState title={t("project.pick.title")}>{t("project.pick.body")}</EmptyState>
                </div>
            );
        }
        if (tab === "issues") return <IssuesPanel deps={deps} host={project.host} project={project.path} />;
        if (tab === "pipelines") return <ProjectPipelinesPanel deps={deps} host={project.host} project={project.path} onWrite={(action) => setPendingWrite(action)} />;
        if (tab === "files") return <ProjectFilesPanel deps={deps} host={project.host} project={project.path} />;
        if (tab === "commits") return <CommitsPanel deps={deps} project={project} onOpen={setOpenCommit} selectedId={openCommit?.id ?? null} />;
        if (tab === "members") return <MembersPanel deps={deps} project={project} onOpen={setOpenMember} selectedId={openMember?.id ?? null} />;
        if (tab === "milestones")
            return (
                <MilestonesPanel
                    deps={deps}
                    project={project}
                    onOpen={(milestone) => {
                        setOpenMilestoneId(milestone.id);
                        setOpenMilestone({ title: milestone.title, body: milestone.description ?? "", url: milestone.webUrl, due: milestone.dueDate });
                    }}
                    selectedId={openMilestoneId}
                />
            );
        return <MergeRequestsPanel deps={deps} project={project} onOpen={setOpenMr} />;
    }, [needsSetup, state.connection, state.loaded, state.snapshot, tab, attention, selected, project, locale, t, deps, openCommit, openMember, openMilestoneId]);

    /**
     * 选中的地址读不到就换一个已配置的实例。
     *
     * 克隆里的 remote 常是内网 IP:端口，而登录的是域名——点进去只看到 404。这里实际解析一次
     * 项目 id，失败就按已配置实例依次尝试，能读到的那台才是应该用的地址。
     */
    useEffect(() => {
        if (!project) return;
        let live = true;
        const candidates = [project.host, ...state.settings.instances.map((entry) => entry.trim().toLowerCase()).filter(Boolean)];
        void (async () => {
            for (const host of new Set(candidates)) {
                const resolved = await deps.client.projectRef(host, project.path).catch(() => null);
                if (!live) return;
                if (resolved && /^\d+$/.test(resolved)) {
                    if (host !== project.host) setProject({ host, path: project.path });
                    return;
                }
            }
        })();
        return () => {
            live = false;
        };
    }, [project, state.settings.instances, deps.client]);

    /**
     * Pick a project without the user having to.
     *
     * The workbench used to start empty unless a folder had been opened before, which reads as
     * "it cannot see my repositories". Prefer the most recent project, otherwise the first project
     * the account can see on the connected instance.
     */
    useEffect(() => {
        if (project || state.connection.kind !== "ready") return;
        // 最近项目可能是旧版本写坏的键：解析不出来就跳过，别把它当成一个叫「https」的实例。
        const recent = state.settings.recentProjects.map((key) => parseProjectKey(key)).find((entry): entry is RemoteTarget => entry !== null);
        if (recent) {
            setProject(recent);
            return;
        }
        const host = state.connection.hosts[0];
        if (!host) return;
        let live = true;
        void listProjects(deps.client, host, { perPage: 1 })
            .then((page) => {
                const first = page.items[0];
                if (live && first) setProject({ host, path: first.path });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [project, state.connection, state.settings.recentProjects, deps.client]);

    // The right pane: whatever the current tab has open.
    useEffect(() => {
        setOpenMr(null);
        setOpenCommit(null);
        setOpenMember(null);
        setOpenMilestone(null);
        setSelected(null);
        setOpenMilestoneId(null);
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
                    onWrite={(pending) => requestWrite(pending, openMr.iid)}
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
                    {pickerHosts.length ? (
                        <ProjectPicker
                            deps={deps}
                            project={project}
                            hosts={pickerHosts}
                            onPick={(target) => {
                                setProject(target);
                                setSelected(null);
                            }}
                        />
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
                <div ref={containerRef} className="mx-auto flex h-full w-full max-w-6xl gap-3 px-6 pb-6">
                    <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${detail ? "rounded-2xl border border-border/40 bg-muted/10" : ""}`}>{listColumn}</div>
                    {detail ? (
                        <>
                            <div
                                role="separator"
                                aria-orientation="vertical"
                                aria-label={t("view.resize")}
                                aria-valuenow={Math.round(detailWidth)}
                                aria-valuemin={DETAIL_WIDTH_MIN}
                                aria-valuemax={DETAIL_WIDTH_MAX}
                                tabIndex={0}
                                onPointerDown={startResize}
                                onDoubleClick={resetResize}
                                onKeyDown={(event) => {
                                    if (event.key === "ArrowLeft") setDetailWidth((width) => Math.min(DETAIL_WIDTH_MAX, width + 24));
                                    if (event.key === "ArrowRight") setDetailWidth((width) => Math.max(DETAIL_WIDTH_MIN, width - 24));
                                }}
                                title={t("view.resizeHint")}
                                className="group flex w-2 shrink-0 cursor-col-resize items-center justify-center rounded-full hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
                            >
                                <span aria-hidden="true" className="h-8 w-0.5 rounded-full bg-border group-hover:bg-muted-foreground/40" />
                            </div>
                            <aside style={{ width: detailWidth }} className="min-h-0 shrink-0 overflow-hidden rounded-2xl border border-border/40 bg-background">
                                {detail}
                            </aside>
                        </>
                    ) : null}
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
                    request={{ host: project.host, project: project.path, iid: pendingIid ?? undefined }}
                    onCancel={() => setPendingWrite(null)}
                    onConfirm={confirmWrite}
                />
            ) : null}
        </div>
    );
}
