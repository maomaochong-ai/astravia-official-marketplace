import { Button } from "@astravia-org/ui";
import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { InboxItem } from "../../../domain/inbox";
import { type RemoteTarget, projectKey } from "../../../domain/instance";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import { type WriteAction, planWrite, runWrite } from "../../../domain/write-actions";
import { EmptyState } from "../../../shared/components/empty-state";
import { TabBar, type TabItem } from "../../../shared/components/tab-bar";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useStoreState } from "../../../shared/state/use-store-state";
import { ConnectPanel } from "./connect-panel";
import { LoginDialog } from "./login-dialog";
import { InboxList } from "./inbox-list";
import { IssuesPanel } from "./issues-panel";
import { ProjectFilesPanel } from "./project-files-panel";
import { ProjectPipelinesPanel } from "./project-pipelines-panel";
import { SettingsDialog } from "./settings-dialog";
import { WriteConfirmDialog } from "./write-confirm-dialog";

type TabId = "inbox" | "project" | "issues" | "pipelines" | "files";

/** Cached data younger than this is used without hitting the network again. */
const FRESH_ON_OPEN_MS = 60_000;
const PER_PAGE = 25;

const TABS: readonly TabId[] = ["inbox", "project", "issues", "pipelines", "files"];

/**
 * The GitLab page.
 *
 * One column, the way the rest of the app reads: title, a one-line description, pill tabs, then the
 * list. No permanent second pane — a detail that is not open should not reserve space, and a merge
 * request opens in the full-size overlay where a diff actually fits.
 */
export function WorkbenchView({ deps }: { deps: WorkbenchDeps }) {
    const { t, locale } = useTranslation();
    const state = useStoreState(deps.store);
    const [tab, setTab] = useState<TabId>("inbox");
    const [selected, setSelected] = useState<InboxItem | null>(null);
    const [project, setProject] = useState<RemoteTarget | null>(null);
    const [list, setList] = useState<MergeRequestRow[]>([]);
    const [listTotal, setListTotal] = useState<number | null>(null);
    const [stateFilter, setStateFilter] = useState<"opened" | "merged" | "closed">("opened");
    const [hasMore, setHasMore] = useState(false);
    const [listLoading, setListLoading] = useState(false);
    const [listError, setListError] = useState<unknown>(null);
    const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [loginHost, setLoginHost] = useState<string | null>(null);

    useEffect(() => {
        void deps.store.load().then(() => {
            const snapshot = deps.store.getState().snapshot;
            if (!snapshot || Date.now() - snapshot.fetchedAt > FRESH_ON_OPEN_MS) void deps.store.refresh();
        });
    }, [deps.store]);

    // The activity tab can hand the page a project, or an item to open.
    useEffect(() => {
        if (!state.focusProject) return;
        const [host, ...rest] = state.focusProject.split(":");
        setProject({ host, path: rest.join(":") });
        setTab("project");
        setSelected(null);
        deps.store.openProject(null);
    }, [state.focusProject, deps.store]);

    useEffect(() => {
        if (!state.focusItem) return;
        setSelected(state.focusItem);
        setProject({ host: state.focusItem.host, path: state.focusItem.project });
        setTab("project");
        deps.store.focus(null);
    }, [state.focusItem, deps.store]);

    // The activity tab cannot open a dialog itself; it asks the store instead.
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

    const loadProject = useCallback(
        async (page = 1) => {
            if (!project) return;
            setListLoading(true);
            setListError(null);
            try {
                const result = await listMergeRequests(deps.client, project.host, project.path, { state: stateFilter, perPage: PER_PAGE, page });
                setList((previous) => (page === 1 ? result.items : [...previous, ...result.items]));
                setListTotal(result.total);
                setHasMore(result.hasMore);
            } catch (error) {
                setListError(error);
            } finally {
                setListLoading(false);
            }
        },
        [deps.client, project, stateFilter],
    );

    useEffect(() => {
        void loadProject(1);
    }, [loadProject]);

    useEffect(() => {
        if (!state.snapshot || !selected) return;
        const fresh = state.snapshot.items.find((item) => item.key === selected.key);
        if (fresh && fresh !== selected) setSelected(fresh);
    }, [state.snapshot, selected]);

    // The host owns the page header: actions belong there, not in a second toolbar.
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
        const iid = selected?.iid ?? undefined;
        try {
            await runWrite(deps.client, planWrite(action, { host: project.host, project: project.path, iid }), { host: project.host, project: project.path });
            deps.notify(t("write.done"));
            setPendingWrite(null);
            await loadProject(1);
            await deps.store.refresh();
        } catch (error) {
            deps.notify(t("write.failed"), error);
        }
    };

    const openItem = (item: InboxItem) => {
        setSelected(item);
        setProject({ host: item.host, path: item.project });
        setTab("project");
        // 详情在浮层里读：面板不挤成两栏，用户也不会失去列表位置。
        if (item.iid !== null) deps.store.openPreview({ host: item.host, project: item.project, iid: item.iid });
    };

    const attention = state.snapshot?.items ?? [];
    const failures = state.snapshot?.failures ?? [];
    const needsSetup = state.connection.kind === "not-installed" || state.connection.kind === "not-authenticated" || state.connection.kind === "command-disabled";
    const projectLabel = project ? projectKey(project.host, project.path).split(":")[1] : null;
    const recent = state.settings.recentProjects.filter((key) => key !== (project ? `${project.host}:${project.path}` : ""));

    const content = useMemo(() => {
        if (needsSetup) {
            const kind = state.connection.kind;
            return (
                <ConnectPanel
                    need={kind === "command-disabled" ? "command-disabled" : kind === "not-authenticated" ? "not-authenticated" : kind === "not-installed" ? "not-installed" : "error"}
                    host={state.settings.instances[0]}
                    message={kind === "error" ? state.connection.message : undefined}
                    deps={deps}
                    onLogin={() => setLoginHost(state.settings.instances[0] ?? "")}
                    onRetry={() => {
                        // 用户刚让 AI 装好 glab：先丢掉「找不到可执行文件」的缓存，否则重试也没用。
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
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 px-1">
                        <p className="m-0 min-w-0 flex-1 text-[12px] text-muted-foreground">{t("project.pick.body")}</p>
                        <Button variant="secondary" size="sm" onClick={() => setTab("inbox")}>
                            {t("tab.inbox")}
                        </Button>
                    </div>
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
                                            <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-4 shrink-0 text-muted-foreground" />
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
        if (listError) {
            return (
                <EmptyState title={t("project.loadFailed.title")} actions={<Button variant="secondary" size="sm" onClick={() => void loadProject(1)}>{t("view.refresh")}</Button>}>
                    {listError instanceof Error ? listError.message : String(listError)}
                </EmptyState>
            );
        }
        if (listLoading && !list.length) return <InboxSkeleton rows={4} />;
        if (!list.length) return <EmptyState title={t("project.empty.title")}>{t("project.empty.body")}</EmptyState>;
        return (
            <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1">
                    <div role="group" aria-label={t("project.stateFilter")} className="flex items-center gap-0.5 rounded-full bg-muted/50 p-0.5">
                        {(["opened", "merged", "closed"] as const).map((value) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={stateFilter === value}
                                onClick={() => setStateFilter(value)}
                                className={`h-6 rounded-full px-2.5 text-[11px] transition-colors ${
                                    stateFilter === value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {t(`mr.state.${value}`)}
                            </button>
                        ))}
                    </div>
                    {listTotal !== null ? <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">{listTotal}</span> : null}
                </div>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {list.map((mr) => (
                        <li key={mr.iid}>
                            <button
                                type="button"
                                onClick={() => {
                                    setSelected(null);
                                    deps.store.openPreview({ host: project.host, project: project.path, iid: mr.iid });
                                }}
                                className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent/45"
                            >
                                <span aria-hidden="true" className="mt-0.5 icon-[solar--git-pull-request-linear] size-4 shrink-0 text-muted-foreground/70" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium text-foreground">{mr.title}</span>
                                    <span className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                                        <span className="tabular-nums">!{mr.iid}</span>
                                        <span className="truncate">{mr.source_branch}</span>
                                        {mr.updated_at ? <span className="shrink-0">· {relativeTime(mr.updated_at, locale)}</span> : null}
                                    </span>
                                </span>
                                {mr.author?.username ? <span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground">@{mr.author.username}</span> : null}
                            </button>
                        </li>
                    ))}
                </ul>
                {hasMore ? (
                    <Button variant="secondary" size="sm" className="self-start" onClick={() => void loadProject(Math.floor(list.length / PER_PAGE) + 1)} disabled={listLoading}>
                        {t("project.loadMore")}
                    </Button>
                ) : null}
            </div>
        );
    }, [
        needsSetup,
        state.connection,
        state.loaded,
        state.snapshot,
        tab,
        attention,
        selected,
        project,
        listError,
        listLoading,
        list,
        listTotal,
        hasMore,
        stateFilter,
        t,
        locale,
        deps,
        loadProject,
        recent,
    ]);

    const tabs: TabItem<TabId>[] = TABS.map((id) => ({
        id,
        label: t(`tab.${id}`),
        count: id === "inbox" && attention.length ? attention.length : undefined,
    }));
    // 没有项目时标签仍可点：点进去给「选一个项目」，而不是整排灰按钮让人以为坏了。
    const lockedTabs: TabId[] = [];

    return (
        <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
            <div className="mx-auto w-full max-w-3xl shrink-0 px-6 pt-6">
                <div className="flex min-w-0 items-start gap-2">
                    <div className="min-w-0 flex-1">
                        <h1 className="m-0 text-lg font-semibold tracking-tight">{t("view.title")}</h1>
                        {project ? (
                            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                <span aria-hidden="true" className="icon-[solar--gitlab-bold] size-3.5 shrink-0" />
                                <span className="min-w-0 truncate font-medium text-foreground" title={`${project.host}/${project.path}`}>
                                    {project.path}
                                </span>
                                <span className="shrink-0">· {project.host}</span>
                                {recent.length ? (
                                    <label className="ml-auto flex shrink-0 items-center">
                                        <span className="sr-only">{t("project.switch")}</span>
                                        <select
                                            value={`${project.host}:${project.path}`}
                                            onChange={(event) => {
                                                const [host, ...rest] = event.target.value.split(":");
                                                setProject({ host, path: rest.join(":") });
                                                setSelected(null);
                                            }}
                                            className="h-6 max-w-[12rem] rounded-md bg-muted/60 px-1.5 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <option value={`${project.host}:${project.path}`}>{project.path}</option>
                                            {recent
                                                .filter((key) => key !== `${project.host}:${project.path}`)
                                                .map((key) => {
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
                            </div>
                        ) : (
                            <p className="m-0 mt-1 truncate text-xs text-muted-foreground">{t("view.description")}</p>
                        )}
                    </div>
                    {failures.length ? (
                        <span className="mt-1 shrink-0 truncate text-[11px] text-amber-600 dark:text-amber-400">
                            {t("view.partialFailure", { count: failures.length })}
                        </span>
                    ) : null}
                </div>

                <div className="mt-4">
                    <TabBar tabs={tabs} active={tab} onChange={setTab} label={t("view.title")} disabledIds={lockedTabs} />
                </div>
            </div>

            <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-3xl px-3 pb-10">{content}</div>
            </div>

            {loginHost !== null ? (
                <LoginDialog
                    deps={deps}
                    host={loginHost || state.settings.instances[0]}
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
                    onClose={() => setSettingsOpen(false)}
                    onSave={(next) => deps.store.saveSettings(next)}
                    onCheck={async (host) => {
                        deps.client.forgetExecutable();
                        return deps.store.checkHost(host);
                    }}
                    deps={deps}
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

/** Which write the user is about to confirm; the dialog renders the exact request. */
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
