import { Button } from "@astravia-org/ui";
import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { InboxItem } from "../../../domain/inbox";
import { type IssueRow, listIssues } from "../../../domain/issues";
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
import { LoginDialog } from "./login-dialog";
import { MergeRequestDetailPane } from "./merge-request-detail-pane";
import {
    CommitDetailPane,
    CommitsPanel,
} from "./project-tabs";
import { PipelinePanel } from "./pipeline-panel";
import { ProjectFilesPanel } from "./project-files-panel";
import { ProjectItems } from "../../current-project/components/project-items";
import { IssueDetailPane } from "./issue-detail-pane";
import { GlobalItems } from "./global-items";
import { ItemDialog } from "../../current-project/components/item-dialog";
import { ProjectPicker } from "./project-picker";
import { ProjectPipelinesPanel } from "./project-pipelines-panel";

import { SettingsDialog } from "./settings-dialog";
import { WriteConfirmDialog } from "./write-confirm-dialog";

/**
 * 五个一级入口。
 *
 * 「提交」与「文件」合并成「代码」：看某次提交改了哪个文件本来就要来回跳。成员与里程碑在侧栏里
 * 没有可做的动作，删掉——用「在 GitLab 打开」覆盖。
 */
/**
 * 顶层入口对齐 GitHub 插件：收件箱 / 看板 / 仓库 / 我的。
 *
 * 原来把「合并请求 / Issue / 流水线 / 代码」放在顶层，那是「按对象类型浏览」；GitHub 的四个
 * 入口按「我在哪、要不要动手」分，本项目的对象浏览收进「仓库」。
 */
type TabId = "inbox" | "board" | "repo" | "mine";
type RepoTabId = "mergeRequests" | "issues" | "pipelines" | "code";

const FRESH_ON_OPEN_MS = 60_000;

const PER_PAGE = 25;
const TABS: readonly TabId[] = ["inbox", "board", "repo", "mine"];
const REPO_TABS: readonly RepoTabId[] = ["mergeRequests", "issues", "pipelines", "code"];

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
    | { kind: "cancel-job"; jobId: number }
    | { kind: "add-labels"; labels: string }
    | { kind: "remove-labels"; labels: string };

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
    const [repoTab, setRepoTab] = useState<RepoTabId>("mergeRequests");
    const [selected, setSelected] = useState<InboxItem | null>(null);
    const [project, setProject] = useState<RemoteTarget | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [loginHost, setLoginHost] = useState<string | null>(null);
    const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
    /** 写操作的目标 iid：从 inbox 来的是 selected，从列表点开的是 openMr。 */
    const [pendingIid, setPendingIid] = useState<number | null>(null);
    const [openMr, setOpenMr] = useState<MergeRequestRow | null>(null);
    const [openCommit, setOpenCommit] = useState<CommitRow | null>(null);
    const [openIssue, setOpenIssue] = useState<IssueRow | null>(null);
    /** 「代码」tab 内部再分文件与历史：两者看的是同一份仓库。 */
    const [codeMode, setCodeMode] = useState<"files" | "commits">("files");
    /** 看板/我的 点刷新时递增，让 GlobalItems 重新取数。 */
    const [refreshTick, setRefreshTick] = useState(0);
    /** 从列表点开的条目：用弹窗读，不再跳走。 */
    const [itemDialog, setItemDialog] = useState<{ host: string; project: string; kind: "mr" | "issue"; iid: number } | null>(null);
    /** 关掉抽屉：四种详情各自的清空动作统一收在一处，Esc 与点遮罩都走它。 */
    const closeDetail = useCallback(() => {
        setOpenMr(null);
        setOpenIssue(null);
        setOpenCommit(null);
    }, []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeDetail();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [closeDetail]);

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
        // 用户选的第 4 条：先落收件箱（跨项目、按紧急度）；没有待办才看本项目的 MR。
        if ((deps.store.getState().snapshot?.items?.length ?? 0) > 0) {
            setTab("inbox");
        } else {
            setTab("repo");
            setRepoTab("mergeRequests");
        }
        deps.store.openProject(null);
    }, [state.focusProject, deps.store]);

    useEffect(() => {
        if (!state.focusItem) return;
        setSelected(state.focusItem);
        setProject({ host: state.focusItem.host, path: state.focusItem.project });
        setTab("repo");
            setRepoTab("mergeRequests");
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
        setTab("repo");
            setRepoTab("mergeRequests");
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

    /** 侧栏点开 Issue：列表只交回 iid，这里取回整行（标题/作者/标签）交给详情抽屉。 */
    const openIssueByIid = useCallback(
        async (iid: number) => {
            if (!project) return;
            try {
                const page = await listIssues(deps.client, project.host, project.path, { state: "all", perPage: 100 });
                const hit = page.items.find((row: IssueRow) => row.iid === iid);
                if (hit) setOpenIssue(hit);
            } catch (error) {
                deps.notify(t("mr.loadFailed", { message: error instanceof Error ? error.message : String(error) }));
            }
        },
        [deps.client, deps.notify, project, t],
    );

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
        if (tab === "board" || tab === "mine") {
            return (
                <GlobalItems
                    deps={deps}
                    hosts={pickerHosts}
                    scope={tab === "mine" ? "created_by_me" : "assigned_to_me"}
                    refreshKey={refreshTick}
                    onOpen={(host, project, kind, iid) => setItemDialog({ host, project, kind, iid })}
                />
            );
        }
        if (tab === "repo" && repoTab === "issues") {
            // 与活动面板同一份实现：`layout="page"` 表示「空间够、状态分段内联、点开交给抽屉」。
            return (
                <ProjectItems
                    deps={deps}
                    target={{ host: project.host, path: project.path }}
                    active
                    layout="page"
                    kind="issue"
                    onOpen={(_kind, iid) => void openIssueByIid(iid)}
                />
            );
        }
        if (tab === "repo" && repoTab === "pipelines") return <ProjectPipelinesPanel deps={deps} host={project.host} project={project.path} onWrite={(action) => setPendingWrite(action)} />;
        if (tab === "repo" && repoTab === "code") {
            return (
                <div className="flex flex-col gap-2">
                    <div role="tablist" aria-label={t("tab.code")} className="flex items-center gap-0.5 self-start rounded-lg bg-muted/50 p-0.5">
                        {(["files", "commits"] as const).map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                role="tab"
                                aria-selected={codeMode === mode}
                                onClick={() => setCodeMode(mode)}
                                className={`h-6 rounded-md px-2 text-[11px] ${codeMode === mode ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                            >
                                {t(mode === "files" ? "code.files" : "code.history")}
                            </button>
                        ))}
                    </div>
                    {codeMode === "files" ? (
                        <ProjectFilesPanel deps={deps} host={project.host} project={project.path} />
                    ) : (
                        <CommitsPanel deps={deps} project={project} onOpen={setOpenCommit} selectedId={openCommit?.id ?? null} />
                    )}
                </div>
            );
        }
        return (
            <ProjectItems
                deps={deps}
                target={{ host: project.host, path: project.path }}
                active
                layout="page"
                kind="mr"
                onOpen={(_kind, iid) => setItemDialog({ host: project.host, project: project.path, kind: "mr", iid })}
            />
        );
    }, [needsSetup, state.connection, state.loaded, state.snapshot, tab, repoTab, attention, selected, project, locale, t, deps, openCommit, codeMode, pickerHosts, refreshTick]);

    const repoTabsBar = (
        <div role="tablist" aria-label={t("tab.repo")} className="flex items-center gap-0.5 self-start rounded-lg bg-muted/50 p-0.5">
            {REPO_TABS.map((id) => (
                <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={repoTab === id}
                    onClick={() => setRepoTab(id)}
                    className={`h-6 rounded-md px-2 text-[11px] ${repoTab === id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                >
                    {t(`repoTab.${id}`)}
                </button>
            ))}
        </div>
    );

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
        setSelected(null);
    }, [tab, project?.host, project?.path]);

    const detail = useMemo(() => {
        if (!project) return null;
        if (tab === "repo" && openMr) {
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
        if (tab === "repo" && openIssue) {
            return <IssueDetailPane deps={deps} target={{ host: project.host, path: project.path }} issue={openIssue} onClose={() => setOpenIssue(null)} />;
        }
        if (tab === "repo" && openCommit) return <CommitDetailPane deps={deps} project={project} commit={openCommit} onClose={() => setOpenCommit(null)} />;
        return null;
    }, [tab, openMr, openIssue, openCommit, project, deps]);

    return (
        <div className="relative flex h-full min-h-0 flex-col bg-background text-foreground">
            <div className="mx-auto w-full max-w-4xl shrink-0 px-8 pt-7">
                <div className="flex min-w-0 items-start gap-3">
                    <div className="min-w-0 flex-1">
                        <h1 className="m-0 text-[22px] leading-tight font-semibold tracking-tight">{t("view.title")}</h1>
                        <p className="m-0 mt-1 truncate text-[12px] text-muted-foreground">
                            {projectLabel ? `${projectLabel} · ` : ""}
                            {t("view.description")}
                        </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        <button
                            type="button"
                            onClick={deps.openActivityTab}
                            title={t("view.backToPanel")}
                            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <span aria-hidden="true" className="icon-[solar--sidebar-minimalistic-linear] size-3.5" />
                            {t("view.backToPanel")}
                        </button>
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
                    </div>
                </div>
                {failures.length ? <p className="m-0 mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">{t("view.partialFailure", { count: failures.length })}</p> : null}

                {/* 分段控件：宿主的分区切换就是这个形态，比一排胶囊更容易看出「当前在哪」 */}
                <div role="tablist" aria-label={t("view.title")} className="mt-4 flex w-full gap-0.5 overflow-x-auto rounded-lg bg-muted/60 p-0.5">
                    {TABS.map((id) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={tab === id}
                            onClick={() => setTab(id)}
                            className={`flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] transition-colors ${
                                tab === id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {t(`tab.${id}`)}
                            {id === "inbox" && attention.length ? <span className="text-[10px] tabular-nums text-muted-foreground">{attention.length}</span> : null}
                        </button>
                    ))}
                </div>
            </div>

            <div className="mt-3 min-h-0 flex-1">
                <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-2 px-6 pb-10">
                    {tab === "repo" && project ? <div className="shrink-0">{repoTabsBar}</div> : null}
                    <div className="min-h-0 flex-1 overflow-y-auto">{listColumn}</div>
                </div>
            </div>

            {/* 详情：覆盖式抽屉。常驻分栏会把可用宽度永久切一半，而大部分时间只看列表。 */}
            {detail ? (
                <div className="absolute inset-0 z-40 flex justify-end bg-black/35" role="presentation" onMouseDown={() => closeDetail()}>
                    <aside
                        role="dialog"
                        aria-modal="true"
                        aria-label={t("view.detail")}
                        onMouseDown={(event) => event.stopPropagation()}
                        /* 占满整块面板：deep work 要宽度，半遮的残条既不是分栏也不是全屏。 */
                        className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background"
                    >
                        {/* 返回列表比一条 20px 的残条更清楚自己在哪。 */}
                        <div className="flex shrink-0 items-center gap-1 border-b border-border/40 px-2 py-1">
                            <button
                                type="button"
                                onClick={closeDetail}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                <span aria-hidden="true" className="icon-[solar--alt-arrow-left-linear] size-3" />
                                {t("view.backToList")}
                            </button>
                            <span className="flex-1" />
                            <span className="text-[10.5px] text-muted-foreground">{t("view.escHint")}</span>
                        </div>
                        <div className="min-h-0 flex-1">{detail}</div>
                    </aside>
                </div>
            ) : null}

            {itemDialog ? (
                <ItemDialog
                    deps={deps}
                    target={{ host: itemDialog.host, path: itemDialog.project }}
                    kind={itemDialog.kind}
                    iid={itemDialog.iid}
                    onClose={() => setItemDialog(null)}
                />
            ) : null}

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
