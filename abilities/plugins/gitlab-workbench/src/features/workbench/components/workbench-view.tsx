import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { itemFromInbox, type WorkItem } from "../../../domain/work-item";
import { type RemoteTarget, isHostLike, parseProjectKey } from "../../../domain/instance";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { GitLabMark } from "../../../shared/components/gitlab-mark";
import { TabBar, type TabItem } from "../../../shared/components/tab-bar";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { useStoreState } from "../../../shared/state/use-store-state";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useProjectProbe } from "../../current-project/hooks/use-project-probe";
import { BoardPanel } from "./board-panel";
import { DetailPane } from "./detail-pane";
import { InboxPanel } from "./inbox-panel";
import { LoginDialog } from "./login-dialog";
import { SettingsDialog } from "./settings-dialog";
import { SelectMenu } from "../../../shared/components/select-menu";
import { RepoToolbar } from "./repo-toolbar";
import { useRepoFilters } from "../hooks/use-repo-filters";
import { listLabels, type LabelRow } from "../../../domain/labels";
import { RepoPanel } from "./repo-panel";

type TabId = "inbox" | "board" | "repo";

/** 数据比这个时间新就不在打开时自动刷新。 */
const FRESH_ON_OPEN_MS = 60_000;

/**
 * GitLab 工作台页 —— 结构与 GitHub 插件一一对应：
 * 顶部标题 + 副标题、pill tab、居中的列表列（选中时变为左侧窄列）、右侧详情栏。
 */
export function WorkbenchView({ deps }: { deps: WorkbenchDeps }): ReactElement {
    const { t, locale } = useTranslation();
    const { store } = deps;
    const state = useStoreState(store);
    const probe = useProjectProbe(deps.probes, null);
    const [tab, setTab] = useState<TabId>("inbox");
    const [selected, setSelected] = useState<WorkItem | null>(null);

    // 切换 tab 必须丢掉上一条选中：否则「仓库」页右侧仍挂着看板里点开的条目，看起来就像两个页面串了。
    const changeTab = (next: TabId) => {
        setTab(next);
        setSelected(null);
    };
    const [settingsOpen, setSettingsOpen] = useState(false);
    /** 用户在仓库页手动选的仓库：优先于探测与最近项目。 */
    const [repoPick, setRepoPick] = useState<RemoteTarget | null>(null);
    const repoFilters = useRepoFilters();
    const [repoLabels, setRepoLabels] = useState<LabelRow[]>([]);
    const [, setTick] = useState(0);

    useEffect(() => {
        void store.load().then(() => {
            const snapshot = store.getState().snapshot;
            if (!snapshot || Date.now() - snapshot.fetchedAt > FRESH_ON_OPEN_MS) void store.refresh();
        });
        // 「3 分钟前更新」要保持诚实。
        const timer = setInterval(() => setTick((value) => value + 1), 30_000);
        return () => clearInterval(timer);
    }, [store]);

    const snapshot = state.snapshot;
    const hosts = useMemo(() => {
        const list = [...state.settings.instances, ...(state.connection.kind === "ready" ? state.connection.hosts : [])].filter((host) => Boolean(host) && isHostLike(host));
        return [...new Set(list)];
    }, [state.settings.instances, state.connection]);

    const hostAllowed = (host: string): boolean => hosts.length === 0 || hosts.includes(host);
    const hostRank = (host: string): number => {
        const index = hosts.indexOf(host);
        return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    const attention = useMemo(
        () => (snapshot ? snapshot.items.map((row) => itemFromInbox(row)).filter((row): row is WorkItem => row !== null && hostAllowed(row.host)) : []),
        [snapshot, hosts],
    );

    /** 仓库页看的项目：当前克隆 → 最近打开。旧实例的地址不再展示。 */
    const target = useMemo(() => {
        if (repoPick && hostAllowed(repoPick.host)) return repoPick;
        if (probe?.kind === "project" && hostAllowed(probe.target.host)) return probe.target;
        const recent = state.settings.recentProjects
            .map((key) => parseProjectKey(key))
            .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry && hostAllowed(entry.host)))
            .sort((a, b) => hostRank(a.host) - hostRank(b.host));
        return recent[0] ?? null;
    }, [probe, state.settings.recentProjects, repoPick, hosts]);

    /** 仓库切换候选：最近打开＋已映射的本地克隆；同一项目路径在域名 / IP:端口 下只显示一次。 */
    const repoOptions = useMemo(() => {
        const keys = [...state.settings.recentProjects, ...Object.keys(state.settings.projectPaths)];
        const entries = keys
            .map((key) => ({ key, target: parseProjectKey(key) }))
            .filter((entry): entry is { key: string; target: NonNullable<ReturnType<typeof parseProjectKey>> } => Boolean(entry.target && hostAllowed(entry.target.host)))
            .sort((a, b) => hostRank(a.target.host) - hostRank(b.target.host));
        const seenPaths = new Set<string>();
        const seenValues = new Set<string>();
        const list: Array<{ value: string; label: string }> = [];
        for (const { target } of entries) {
            const value = `${target.host}:${target.path}`;
            const pathKey = target.path.toLowerCase();
            if (seenValues.has(value) || seenPaths.has(pathKey)) continue;
            seenValues.add(value);
            seenPaths.add(pathKey);
            list.push({ value, label: `${target.path} · ${target.host}` });
        }
        return list;
    }, [state.settings.recentProjects, state.settings.projectPaths, hosts]);

    // 切换登录实例后，手工选过的旧实例仓库与选中的旧条目不能继续挂在界面上。
    useEffect(() => {
        if (repoPick && !hostAllowed(repoPick.host)) setRepoPick(null);
        if (selected && !hostAllowed(selected.host)) setSelected(null);
    }, [repoPick, selected, hosts]);

    useEffect(() => {
        if (!target) {
            setRepoLabels([]);
            return;
        }
        let live = true;
        void listLabels(deps.client, target.host, target.path)
            .then((rows) => live && setRepoLabels(rows))
            .catch(() => live && setRepoLabels([]));
        return () => {
            live = false;
        };
    }, [deps.client, target?.host, target?.path]);

    // 活动栏 / 对话卡片无法直接弹窗，只能往 store 写请求；工作台页负责接住并消费一次。
    useEffect(() => {
        if (state.settingsRequested) {
            setSettingsOpen(true);
            store.clearSettingsRequest();
        }
    }, [state.settingsRequested, store]);

    useEffect(() => {
        if (!state.focusProject) return;
        const focus = parseProjectKey(state.focusProject);
        if (focus) {
            setRepoPick(focus);
            setTab("repo");
            setSelected(null);
        }
        store.openProject(null);
    }, [state.focusProject, store]);

    useEffect(() => {
        if (!state.focusItem) return;
        const item = itemFromInbox(state.focusItem);
        if (item) {
            setTab("inbox");
            setSelected(item);
        }
        store.focus(null);
    }, [state.focusItem, store]);

    useEffect(() => {
        deps.setHeader({
            right: (
                <div className="no-drag flex items-center gap-1">
                    {snapshot ? <span className="mr-1 text-[11px] text-muted-foreground">{t("view.updated", { time: relativeTime(new Date(snapshot.fetchedAt).toISOString(), locale) })}</span> : null}
                    <Button variant="ghost" size="icon-sm" aria-label={t("view.refresh")} title={t("view.refresh")} onClick={() => void store.refresh()} disabled={state.refreshing}>
                        <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-4 ${state.refreshing ? "animate-spin" : ""}`} />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t("settings.title")} title={t("settings.title")} onClick={() => setSettingsOpen(true)}>
                        <span aria-hidden="true" className="icon-[solar--settings-linear] size-4" />
                    </Button>
                </div>
            ),
        });
        // 只在页头真正依赖的状态变化时同步。没有依赖数组时每次渲染都写入新对象，
        // 会驱动宿主页头跟着重渲染，整页看起来一直在闪。
    }, [deps, snapshot, state.refreshing, store, t, locale]);
    useEffect(() => () => deps.setHeader(null), [deps]);

    const needsConnect =
        state.connection.kind === "not-installed" || state.connection.kind === "not-authenticated" || state.connection.kind === "token-invalid" || state.connection.kind === "command-disabled";
    const connectionError = state.connection.kind === "error" ? state.connection.message : null;
    const failures = (snapshot?.failures ?? []).filter((failure) => hostAllowed(failure.host));
    const failureText = connectionError ?? failures.map((failure) => `${failure.host}: ${failure.message}`).join("\n");

    const tabs: TabItem<TabId>[] = [
        { id: "inbox", label: t("tab.inbox"), count: attention.length },
        { id: "board", label: t("tab.board") },
        { id: "repo", label: t("tab.repo") },
    ];

    let body: ReactElement;
    if (needsConnect) {
        // 三步引导不再铺满整页（下面会显得空荡），收成一行提示 + 两个动作；
        // 完整的安装/登录引导在设置里。等连上之后这里自然会消失。
        const kind = state.connection.kind;
        body = (
            <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-muted/50">
                    <GitLabMark className="size-5" />
                </span>
                <div>
                    <h2 className="m-0 text-[15px] font-semibold">
                        {kind === "not-authenticated"
                            ? t("connect.not-authenticated.title", { host: state.settings.instances[0] ?? "" })
                            : kind === "token-invalid"
                              ? t("connect.token-invalid.title", { host: state.settings.instances[0] ?? "" })
                              : t("connect.not-installed.title", { host: state.settings.instances[0] ?? "" })}
                    </h2>
                    <p className="m-0 mt-1 text-[11.5px] text-muted-foreground">{t("connect.compact.body")}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <Button variant="primary" size="sm" onClick={() => setSettingsOpen(true)}>
                        {t("settings.title")}
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                            deps.client.forgetExecutable();
                            void deps.store.refresh();
                        }}
                    >
                        {t("connect.retry")}
                    </Button>
                </div>
            </div>
        );
    } else if (connectionError && (!snapshot || snapshot.items.length === 0)) {
        // 连接失败且没有可展示的旧数据：必须把真实原因摆出来，不能停在骨架屏或空收件箱上。
        body = (
            <div role="alert" className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                    <span className="icon-[solar--danger-triangle-linear] size-5" />
                </span>
                <div className="max-w-xl">
                    <h2 className="m-0 text-[15px] font-semibold">{t("view.connectionError.title")}</h2>
                    <p className="m-0 mt-1 text-[11.5px] text-muted-foreground">{t("view.connectionError.body")}</p>
                    <p className="m-0 mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-left text-[11px] break-words whitespace-pre-line text-destructive">{connectionError}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <Button variant="primary" size="sm" onClick={() => void store.refresh()} disabled={state.refreshing}>
                        {t("connect.retry")}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setSettingsOpen(true)}>
                        {t("settings.title")}
                    </Button>
                </div>
            </div>
        );
    } else if (!snapshot) {
        body = (
            <div className="mx-auto w-full max-w-3xl px-6 pt-8">
                <div className="mb-5 flex flex-col gap-2" aria-hidden>
                    <div className="h-5 w-40 animate-pulse rounded-full bg-muted" />
                    <div className="h-3 w-56 animate-pulse rounded-full bg-muted/70" />
                </div>
                <InboxSkeleton rows={7} />
            </div>
        );
    } else {
        body = (
            <div className="flex min-h-0 flex-1 gap-3 px-3 pt-1 pb-3 md:gap-4 md:px-4 md:pb-4">
                <div className={`glw-surface flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${selected ? "max-w-[27rem]" : "mx-auto max-w-3xl"}`}>
                    <div className="glw-panel-head flex items-center gap-3 px-5 pt-4 pb-2.5">
                        <div className="min-w-0 flex-1">
                            <h1 className="m-0 text-[19px] leading-tight font-semibold tracking-[-0.02em]">{t("view.title")}</h1>
                            <p className="m-0 mt-1 truncate text-[11.5px] leading-4 text-muted-foreground">
                                {target ? `${target.path} · ` : ""}
                                {t("view.subtitle")}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 px-5 pb-1.5">
                        <TabBar tabs={tabs} active={tab} onChange={changeTab} label={t("view.title")} />
                        {tab === "repo" && target ? (
                            <div className="min-w-0 flex-1">
                                <RepoToolbar filters={repoFilters} labels={repoLabels} />
                            </div>
                        ) : null}
                    </div>
                    {/* 仓库页要给「这是哪个仓库、怎么换」——没有它，看板和仓库的区别就只剩筛选条件。 */}
                    {tab === "repo" && target ? (
                        <div className="flex flex-wrap items-center gap-1.5 px-5 pb-2.5">
                            <span className="text-[11px] text-muted-foreground">{t("repo.current")}</span>
                            <div className="w-64">
                                <SelectMenu
                                    label={t("repo.switch")}
                                    value={`${target.host}:${target.path}`}
                                    options={repoOptions}
                                    onChange={(next) => {
                                        const parsed = parseProjectKey(next);
                                        if (parsed) setRepoPick(parsed);
                                        setSelected(null);
                                    }}
                                />
                            </div>
                        </div>
                    ) : null}
                    {failureText ? (
                        <div role="alert" className="mx-4 mb-2.5 flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2.5 text-[11.5px] leading-5 text-destructive">
                            <span aria-hidden="true" className="icon-[solar--danger-triangle-linear] mt-0.5 size-3.5 shrink-0" />
                            <div className="min-w-0 flex-1">
                                <p className="m-0 font-medium">
                                    {connectionError
                                        ? t("view.connectionError.inline")
                                        : t("view.partialFailure", { count: failures.length })}
                                </p>
                                <p className="m-0 mt-0.5 break-words whitespace-pre-line text-destructive/85">{failureText}</p>
                            </div>
                            <Button variant="secondary" size="sm" onClick={() => void store.refresh()} disabled={state.refreshing}>
                                {t("view.refresh")}
                            </Button>
                        </div>
                    ) : null}
                    <div className="glw-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-6">
                        {tab === "inbox" ? (
                            <InboxPanel
                                items={attention}
                                selectedKey={selected?.key ?? null}
                                onSelect={setSelected}
                                onPreview={(item) => store.openPreview({ host: item.host, project: item.repo, iid: item.number, kind: item.kind })}
                                onOpen={(item) => item.url && deps.openExternal(item.url)}
                            />
                        ) : tab === "board" ? (
                            <BoardPanel
                                client={deps.client}
                                hosts={hosts}
                                selectedKey={selected?.key ?? null}
                                onSelect={setSelected}
                                onPreview={(item) => store.openPreview({ host: item.host, project: item.repo, iid: item.number, kind: item.kind })}
                                onOpen={(item) => item.url && deps.openExternal(item.url)}
                            />
                        ) : target ? (
                            <RepoPanel
                                deps={deps}
                                target={target}
                                selectedKey={selected?.key ?? null}
                                onSelect={setSelected}
                                filters={repoFilters}
                                hideToolbar
                                onPreview={(item) => store.openPreview({ host: item.host, project: item.repo, iid: item.number, kind: item.kind })}
                                onOpen={(item) => item.url && deps.openExternal(item.url)}
                            />
                        ) : (
                            <EmptyState title={t("project.pick.title")}>{t("project.pick.body")}</EmptyState>
                        )}
                    </div>
                </div>
                {selected ? (
                    <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                        <DetailPane deps={deps} item={selected} onClose={() => setSelected(null)} />
                    </div>
                ) : null}
            </div>
        );
    }

    return (
        <div className="glw-root relative flex h-full min-h-0 flex-col bg-background text-foreground">
            {body}
            {settingsOpen ? <SettingsDialog deps={deps} onClose={() => setSettingsOpen(false)} /> : null}
            {state.loginHost !== null ? (
                <LoginDialog
                    deps={deps}
                    host={state.loginHost}
                    onClose={() => store.clearLoginRequest()}
                    onSuccess={() => {
                        store.clearLoginRequest();
                        void deps.store.refresh();
                    }}
                />
            ) : null}
        </div>
    );
}
