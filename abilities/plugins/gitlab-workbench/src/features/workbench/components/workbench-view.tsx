import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { label as itemLabel } from "../../../domain/handoff-prompts";
import type { InboxItem } from "../../../domain/inbox";
import type { RemoteTarget } from "../../../domain/instance";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import { projectKey } from "../../../domain/instance";
import { planWrite, runWrite, type WriteAction } from "../../../domain/write-actions";
import { EmptyState } from "../../../shared/components/empty-state";
import { DetailSkeleton, InboxSkeleton } from "../../../shared/components/column-skeletons";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useStoreState } from "../../../shared/state/use-store-state";
import { InboxList } from "./inbox-list";
import { ConnectPanel } from "./connect-panel";
import { ProjectFilesPanel } from "./project-files-panel";
import { ProjectPipelinesPanel } from "./project-pipelines-panel";
import { IssuesPanel } from "./issues-panel";
import { MergeRequestDetailPane, type PendingWrite } from "./merge-request-detail-pane";
import { SettingsDialog } from "./settings-dialog";
import { WriteConfirmDialog } from "./write-confirm-dialog";

type TabId = "inbox" | "project" | "issues" | "pipelines" | "files";

/** Cached data younger than this is used without hitting the network again. */
const FRESH_ON_OPEN_MS = 60_000;

/**
 * The workbench page: an inbox of everything waiting on the user, and one project's merge requests.
 *
 * Two panes, list on the left and detail on the right. The page never blocks on a request it does
 * not need: the inbox comes from the store, the project list and the detail load on demand.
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
    const [activeMr, setActiveMr] = useState<MergeRequestRow | null>(null);
    const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const openSettings = () => setSettingsOpen(true);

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

    const loadProject = useCallback(async (page = 1) => {
        if (!project) return;
        setListLoading(true);
        setListError(null);
        try {
            const result = await listMergeRequests(deps.client, project.host, project.path, { state: stateFilter, perPage: 25, page });
            // Page 2 appends; a refresh always replaces, so the list never shows the same row twice.
            setList((previous) => (page === 1 ? result.items : [...previous, ...result.items]));
            setListTotal(result.total);
            setHasMore(result.hasMore);
        } catch (error) {
            setListError(error);
        } finally {
            setListLoading(false);
        }
    }, [deps.client, project, stateFilter]);

    useEffect(() => {
        void loadProject(1);
    }, [loadProject]);

    // Follow refreshed data for the open item.
    useEffect(() => {
        if (!state.snapshot || !selected) return;
        const fresh = state.snapshot.items.find((item) => item.key === selected.key);
        if (fresh && fresh !== selected) setSelected(fresh);
    }, [state.snapshot, selected]);

    const confirmWrite = async (action: WriteAction) => {
        if (!project) return;
        const iid = activeMr?.iid ?? selected?.iid ?? undefined;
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
        setActiveMr(null);
    };

    // The host owns the page header: put the actions there, the way the rest of the app does,
    // instead of drawing a second toolbar inside the page.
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

    const attention = state.snapshot?.items ?? [];
    const failures = state.snapshot?.failures ?? [];
    const needsSetup = state.connection.kind === "not-installed" || state.connection.kind === "not-authenticated" || state.connection.kind === "command-disabled";
    const listKey = project ? projectKey(project.host, project.path) : null;

    const body = useMemo(() => {
        if (needsSetup) {
            const kind = state.connection.kind;
            return (
                <ConnectPanel
                    need={kind === "command-disabled" ? "command-disabled" : kind === "not-authenticated" ? "not-authenticated" : kind === "not-installed" ? "not-installed" : "error"}
                    host={state.settings.instances[0]}
                    message={kind === "error" ? state.connection.message : undefined}
                    deps={deps}
                    onOpenSettings={openSettings}
                    onRetry={() => void deps.store.refresh()}
                />
            );
        }
        if (tab === "inbox") {
            if (!state.loaded) return <InboxSkeleton />;
            if (!attention.length) {
                return (
                    <EmptyState title={t("inbox.empty.title")} action={<button type="button" onClick={() => void deps.store.refresh()} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">{t("view.refresh")}</button>}>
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
            return <EmptyState title={t("project.pick.title")}>{t("project.pick.body")}</EmptyState>;
        }
        if (listError) {
            return (
                <EmptyState title={t("project.loadFailed.title")} action={<button type="button" onClick={() => void loadProject(1)} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">{t("view.refresh")}</button>}>
                    {listError instanceof Error ? listError.message : String(listError)}
                </EmptyState>
            );
        }
        if (listLoading && !list.length) return <EmptyState title={t("project.loading")} />;
        if (!list.length) return <EmptyState title={t("project.empty.title")}>{t("project.empty.body")}</EmptyState>;
        return (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                <li className="flex items-center gap-1 px-2.5 pb-1">
                    <div role="group" aria-label={t("project.stateFilter")} className="flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
                        {(["opened", "merged", "closed"] as const).map((state) => (
                            <button
                                key={state}
                                type="button"
                                aria-pressed={stateFilter === state}
                                onClick={() => setStateFilter(state)}
                                className={`h-6 rounded-md px-2 text-[11px] ${
                                    stateFilter === state ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {t(`mr.state.${state}`)}
                            </button>
                        ))}
                    </div>
                    {listTotal !== null ? <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">{listTotal}</span> : null}
                </li>
                {list.map((mr) => (
                    <li key={mr.iid}>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveMr(mr);
                                deps.store.openPreview({ host: project.host, project: project.path, iid: mr.iid });
                            }}
                            aria-current={activeMr?.iid === mr.iid ? "true" : undefined}
                            className={`flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left ${activeMr?.iid === mr.iid ? "bg-accent" : "hover:bg-accent/50"}`}
                        >
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-medium text-foreground">{mr.title}</span>
                                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                                    !{mr.iid} · {mr.source_branch}
                                    {mr.updated_at ? ` · ${relativeTime(mr.updated_at, locale)}` : ""}
                                </span>
                            </span>
                        </button>
                    </li>
                ))}
                {hasMore ? (
                    <li className="px-3 pt-1">
                        <button
                            type="button"
                            onClick={() => void loadProject(Math.floor(list.length / 25) + 1)}
                            disabled={listLoading}
                            className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent disabled:opacity-50"
                        >
                            {t("project.loadMore")}
                        </button>
                    </li>
                ) : null}
            </ul>
        );
    }, [
        needsSetup,
        state.connection,
        state.loaded,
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
        activeMr,
        t,
        locale,
        deps.store,
        deps,
        loadProject,
        openSettings,
    ]);

    return (
        <div className="relative flex h-full min-h-0 flex-col bg-background text-foreground">
            <div className="mx-auto w-full max-w-5xl shrink-0 px-6 pt-4">
                <div className="flex min-w-0 items-baseline gap-2">
                    <h1 className="m-0 text-[15px] font-semibold">{t("view.title")}</h1>
                    {listKey ? <span className="truncate text-[11px] text-muted-foreground">{listKey.split(":")[1]}</span> : null}
                    <span className="flex-1" />
                    {failures.length ? <span className="truncate text-[11px] text-amber-600 dark:text-amber-400">{t("view.partialFailure", { count: failures.length })}</span> : null}
                </div>
                <p className="m-0 mt-1 text-[12px] leading-relaxed text-muted-foreground">{t("view.description")}</p>
            </div>

            <div role="tablist" aria-label={t("view.title")} className="mx-auto mt-2 flex w-full max-w-5xl shrink-0 items-center gap-0.5 border-b border-border/30 px-6">
                {(["inbox", "project", "issues", "pipelines", "files"] as const).map((id) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={tab === id}
                        disabled={id !== "inbox" && !project}
                        onClick={() => setTab(id)}
                        className={`-mb-px h-7 rounded-t-md border-b-2 px-2.5 text-[12px] font-medium transition-colors disabled:opacity-40 ${
                            tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        {t(`tab.${id}`)}
                        {id === "inbox" && attention.length ? <span className="ml-1 tabular-nums opacity-70">{attention.length}</span> : null}

                    </button>
                ))}
            </div>

            <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 px-6">
                <div className="flex min-h-0 w-full max-w-sm min-w-0 flex-col overflow-y-auto pt-1 pb-8">{body}</div>
                <div className="min-h-0 min-w-0 flex-1 border-l border-border/25 bg-muted/10">
                    {tab === "project" && activeMr && project ? (
                        <MergeRequestDetailPane
                            deps={deps}
                            host={project.host}
                            project={project.path}
                            mr={activeMr}
                            onWrite={(pending) => setPendingWrite(pending)}
                            onClose={() => setActiveMr(null)}
                        />
                    ) : tab === "issues" && project ? (
                <div className="h-full overflow-y-auto">
                    <IssuesPanel deps={deps} host={project.host} project={project.path} />
                </div>
            ) : tab === "pipelines" && project ? (
                <div className="h-full overflow-y-auto">
                    <ProjectPipelinesPanel deps={deps} host={project.host} project={project.path} onWrite={(action) => setPendingWrite(action)} />
                </div>
            ) : tab === "files" && project ? (
                <div className="h-full overflow-y-auto">
                    <ProjectFilesPanel deps={deps} host={project.host} project={project.path} />
                </div>
            ) : selected ? (
                        <div className="p-4 text-[12px] text-muted-foreground">
                            {t("view.selectedHint", { item: itemLabel({ host: selected.host, path: selected.project }, { iid: selected.iid ?? 0 } ) })}
                        </div>
                    ) : (
                        <DetailSkeleton />
                    )}
                </div>
            </div>

            {settingsOpen ? (
                <SettingsDialog
                    settings={state.settings}
                    onClose={() => setSettingsOpen(false)}
                    onSave={(next) => deps.store.saveSettings(next)}
                    onCheck={async (host) => {
                        const signedIn = await deps.client.isAuthenticated(host).catch(() => false);
                        if (!signedIn) return { ok: false, detail: t("settings.checkNotLoggedIn") };
                        const access = await deps.client.verifyAccess(host);
                        if (access.error) return { ok: false, detail: access.error.message };
                        return { ok: true, detail: t("settings.checkProjects", { count: access.projects }) };
                    }}
                />
            ) : null}
            {pendingWrite && project ? (
                <WriteConfirmDialog
                    action={pendingWrite.kind === "comment" ? { kind: "comment", body: "" } : pendingWrite}
                    request={{ host: project.host, project: project.path, iid: activeMr?.iid ?? selected?.iid ?? undefined }}
                    onCancel={() => setPendingWrite(null)}
                    onConfirm={confirmWrite}
                />
            ) : null}
        </div>
    );
}
