import { Button } from "@astravia-org/ui";
import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import type { RemoteTarget } from "../../../domain/instance";
import { type MergeRequestRow, listMergeRequests } from "../../../domain/merge-requests";
import { type CommitRow, type MemberRow, type MilestoneRow, accessLabel, fetchCommit, listCommits, listMembers, listMilestones, type CommitDetail } from "../../../domain/project-extras";
import { listBranches } from "../../../domain/repository";
import { webBase } from "../../../domain/web-links";
import { EmptyState } from "../../../shared/components/empty-state";
import { ChipGroup, RefSelect, SearchField } from "./list-toolbar";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { MergeRequestRow as MrRow } from "../../../shared/components/merge-request-row";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { FileDiffView } from "./file-diff-view";

const PER_PAGE = 25;
const stateTone = "flex items-center gap-0.5 rounded-full bg-muted/50 p-0.5";
const chip = (active: boolean) => `h-6 rounded-full px-2.5 text-[11px] transition-colors ${active ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`;

/** Merge requests of the open project, with the state filter and "load more". */
export function MergeRequestsPanel({ deps, project, onOpen }: { deps: WorkbenchDeps; project: RemoteTarget; onOpen: (mr: MergeRequestRow) => void }) {
    const { t, locale } = useTranslation();
    const [state, setState] = useState<"opened" | "merged" | "closed" | "all">("opened");
    const [search, setSearch] = useState("");
    const [items, setItems] = useState<MergeRequestRow[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);

    const load = useCallback(
        async (nextPage = 1) => {
            setLoading(true);
            setError(null);
            try {
                const result = await listMergeRequests(deps.client, project.host, project.path, { state, search, perPage: PER_PAGE, page: nextPage });
                setItems((previous) => (nextPage === 1 ? result.items : [...previous, ...result.items]));
                setTotal(result.total);
                setHasMore(result.hasMore);
                setPage(nextPage);
            } catch (reason) {
                setError(reason);
            } finally {
                setLoading(false);
            }
        },
        [deps.client, project.host, project.path, state, search],
    );

    useEffect(() => {
        void load(1);
    }, [load]);

    if (error) {
        return (
            <EmptyState title={t("project.loadFailed.title")} actions={<Button variant="secondary" size="sm" onClick={() => void load(1)}>{t("view.refresh")}</Button>}>
                {error instanceof Error ? error.message : String(error)}
            </EmptyState>
        );
    }

    return (
        <div className="flex flex-col gap-1 p-2">
            <div className="flex flex-wrap items-center gap-1 px-1">
                <div role="group" aria-label={t("project.stateFilter")} className={stateTone}>
                    {(["opened", "merged", "closed", "all"] as const).map((value) => (
                        <button key={value} type="button" aria-pressed={state === value} onClick={() => setState(value)} className={chip(state === value)}>
                            {t(`mr.state.${value}`)}
                        </button>
                    ))}
                </div>
                <SearchField value={search} onChange={setSearch} placeholder={t("filter.searchMr")} />
                {total !== null ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{total}</span> : null}
            </div>
            {loading && !items.length ? (
                <InboxSkeleton rows={5} />
            ) : items.length ? (
                <div className="flex flex-col gap-0.5">
                    {items.map((mr) => (
                        <MrRow key={mr.iid} mr={mr} hideProject onOpen={onOpen} />
                    ))}
                </div>
            ) : (
                <EmptyState title={t("project.empty.title")}>{t("project.empty.body")}</EmptyState>
            )}
            {hasMore ? (
                <Button variant="secondary" size="sm" className="self-start" onClick={() => void load(page + 1)} disabled={loading}>
                    {t("project.loadMore")}
                </Button>
            ) : null}
        </div>
    );
}

/** Commit history of the default branch. */
export function CommitsPanel({
    deps,
    project,
    onOpen,
    selectedId,
}: {
    deps: WorkbenchDeps;
    project: RemoteTarget;
    onOpen: (commit: CommitRow) => void;
    selectedId: string | null;
}) {
    const { t, locale } = useTranslation();
    const [items, setItems] = useState<CommitRow[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [branches, setBranches] = useState<string[]>([]);
    const [ref, setRef] = useState("");
    const [search, setSearch] = useState("");

    // 分支列表只取一次：切项目时才需要重取。
    useEffect(() => {
        let live = true;
        void listBranches(deps.client, project.host, project.path).then((list) => {
            if (!live) return;
            setBranches(list);
            // 默认落在默认分支上：分支接口不排序时 list[0] 可能是任意一条特性分支。
            const preferred = ["main", "master", "develop"].find((name) => list.includes(name)) ?? list[0] ?? "";
            setRef((current) => (current && list.includes(current) ? current : preferred));
        });
        return () => {
            live = false;
        };
    }, [deps.client, project.host, project.path]);

    useEffect(() => {
        let live = true;
        setLoading(true);
        void listCommits(deps.client, project.host, project.path, { page: 1, ref: ref || undefined })
            .then((result) => {
                if (!live) return;
                setItems(result.items);
                setHasMore(result.hasMore);
                setPage(1);
                setError(null);
            })
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, project.host, project.path, ref]);

    if (error) return <EmptyState title={t("commits.loadFailed")}>{error instanceof Error ? error.message : String(error)}</EmptyState>;

    const needle = search.trim().toLowerCase();
    const visible = needle
        ? items.filter((commit) => commit.title.toLowerCase().includes(needle) || commit.shortId.toLowerCase().includes(needle) || (commit.authorName ?? "").toLowerCase().includes(needle))
        : items;

    return (
        <div className="flex flex-col gap-0.5 p-2">
            <div className="flex flex-wrap items-center gap-1 px-0.5 pb-1">
                {branches.length > 1 ? <RefSelect value={ref} options={branches} onChange={setRef} /> : null}
                <SearchField value={search} onChange={setSearch} placeholder={t("filter.searchCommit")} />
            </div>
            {loading && !items.length ? <InboxSkeleton rows={6} /> : null}
            {!loading && !visible.length ? <EmptyState title={t("commits.empty")} /> : null}
            {visible.map((commit) => (
                <button
                    key={commit.id}
                    type="button"
                    onClick={() => onOpen(commit)}
                    aria-pressed={selectedId === commit.id}
                    className={`flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${selectedId === commit.id ? "bg-accent" : "hover:bg-accent/45"}`}
                >
                    <span aria-hidden="true" className="mt-0.5 icon-[solar--git-commit-linear] size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">{commit.title}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                            <span className="font-mono">{commit.shortId}</span>
                            {commit.authorName ? <span>· {commit.authorName}</span> : null}
                            {commit.authoredAt ? <span>· {relativeTime(commit.authoredAt, locale)}</span> : null}
                        </span>
                    </span>
                </button>
            ))}
            {hasMore ? (
                <Button
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    disabled={loading}
                    onClick={() =>
                        void listCommits(deps.client, project.host, project.path, { page: page + 1 }).then((result) => {
                            setItems((previous) => [...previous, ...result.items]);
                            setHasMore(result.hasMore);
                            setPage(result.page);
                        })
                    }
                >
                    {t("project.loadMore")}
                </Button>
            ) : null}
        </div>
    );
}

/** Project members with their access level. */
export function MembersPanel({
    deps,
    project,
    onOpen,
    selectedId,
}: {
    deps: WorkbenchDeps;
    project: RemoteTarget;
    onOpen: (member: MemberRow) => void;
    selectedId: number | null;
}) {
    const { t, locale } = useTranslation();
    const [items, setItems] = useState<MemberRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [query, setQuery] = useState("");

    useEffect(() => {
        let live = true;
        setLoading(true);
        void listMembers(deps.client, project.host, project.path, { query: query.trim() || undefined })
            .then((result) => {
                if (!live) return;
                setItems(result.items);
                setError(null);
            })
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, project.host, project.path, query]);

    if (error) return <EmptyState title={t("members.loadFailed")}>{error instanceof Error ? error.message : String(error)}</EmptyState>;
    return (
        <div className="flex flex-col gap-0.5 p-2">
            <div className="px-0.5 pb-1">
                <SearchField value={query} onChange={setQuery} placeholder={t("filter.searchMember")} />
            </div>
            {loading && !items.length ? <InboxSkeleton rows={5} /> : null}
            {!loading && !items.length ? <EmptyState title={t("members.empty")} /> : null}
            {items.map((member) => (
                <button
                    key={member.id}
                    type="button"
                    onClick={() => onOpen(member)}
                    aria-pressed={selectedId === member.id}
                    className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${selectedId === member.id ? "bg-accent" : "hover:bg-accent/45"}`}
                >
                    {member.avatarUrl ? (
                        <img src={member.avatarUrl} alt="" className="size-7 shrink-0 rounded-full bg-muted object-cover" />
                    ) : (
                        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
                            {(member.name ?? member.username).slice(0, 1).toUpperCase()}
                        </span>
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">{member.name ?? member.username}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">@{member.username} · {accessLabel(member.accessLevel, locale)}</span>
                    </span>
                </button>
            ))}
        </div>
    );
}

/** Milestones with their due dates. */
export function MilestonesPanel({
    deps,
    project,
    onOpen,
    selectedId,
}: {
    deps: WorkbenchDeps;
    project: RemoteTarget;
    onOpen: (milestone: MilestoneRow) => void;
    selectedId: number | null;
}) {
    const { t, locale } = useTranslation();
    const [items, setItems] = useState<MilestoneRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [state, setState] = useState<"active" | "closed" | "all">("active");
    const [search, setSearch] = useState("");

    useEffect(() => {
        let live = true;
        setLoading(true);
        void listMilestones(deps.client, project.host, project.path, { state })
            .then((result) => {
                if (!live) return;
                setItems(result.items);
                setError(null);
            })
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, project.host, project.path, state]);

    if (error) return <EmptyState title={t("milestones.loadFailed")}>{error instanceof Error ? error.message : String(error)}</EmptyState>;

    const needle = search.trim().toLowerCase();
    const visible = needle ? items.filter((milestone) => milestone.title.toLowerCase().includes(needle)) : items;

    return (
        <div className="flex flex-col gap-0.5 p-2">
            <div className="flex flex-wrap items-center gap-1 px-0.5 pb-1">
                <ChipGroup
                    label={t("milestones.state")}
                    values={["active", "closed", "all"] as const}
                    value={state}
                    onChange={setState}
                    format={(value) => t(`milestones.state.${value}`)}
                />
                <SearchField value={search} onChange={setSearch} placeholder={t("filter.searchMilestone")} />
            </div>
            {loading && !items.length ? <InboxSkeleton rows={4} /> : null}
            {!loading && !visible.length ? <EmptyState title={t("milestones.empty")}>{t("milestones.emptyBody")}</EmptyState> : null}
            {visible.map((milestone) => (
                <button
                    key={milestone.id}
                    type="button"
                    onClick={() => onOpen(milestone)}
                    aria-pressed={selectedId === milestone.id}
                    className={`flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${selectedId === milestone.id ? "bg-accent" : "hover:bg-accent/45"}`}
                >
                    <span aria-hidden="true" className="mt-0.5 icon-[solar--flag-linear] size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">{milestone.title}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                            {milestone.dueDate ? t("milestones.due", { date: new Date(milestone.dueDate).toLocaleDateString(locale === "zh" ? "zh-CN" : locale) }) : t("milestones.noDue")}
                        </span>
                    </span>
                </button>
            ))}
        </div>
    );
}

/** One commit: message, stats and the files it touched (same diff renderer as merge requests). */
export function CommitDetailPane({ deps, project, commit, onClose }: { deps: WorkbenchDeps; project: RemoteTarget; commit: CommitRow; onClose: () => void }) {
    const { t, locale } = useTranslation();
    const [detail, setDetail] = useState<CommitDetail | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let live = true;
        setDetail(null);
        setError(null);
        setLoading(true);
        void fetchCommit(deps.client, project.host, project.path, commit.id)
            .then((result) => live && setDetail(result))
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, project.host, project.path, commit.id]);

    return (
        <section className="flex h-full min-h-0 flex-col bg-background/65 backdrop-blur-xl" aria-label={t("commits.detail")}>
            <header className="flex shrink-0 items-start gap-2 border-b border-border/40 px-4 py-3">
                <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-mono text-muted-foreground">{commit.shortId}</span>
                    <h3 className="m-0 mt-0.5 text-sm font-semibold">{commit.title}</h3>
                    <p className="m-0 mt-0.5 truncate text-[11px] text-muted-foreground">
                        {commit.authorName ?? ""}
                        {commit.authoredAt ? ` · ${relativeTime(commit.authoredAt, locale)}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        <button
                            type="button"
                            onClick={() => deps.openExternal(`${webBase(project.host)}/${project.path}/-/commit/${commit.id}`)}
                            className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("common.openInGitlab")}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                deps.insertPrompt(`看一下提交 ${commit.shortId}（${project.path}）：说明它改了什么、有没有遗漏或风险，并指出需要复核的文件。`);
                                deps.notify(t("handoff.inserted"));
                            }}
                            className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("commits.askAi")}
                        </button>
                    </div>
                </span>
                <button type="button" onClick={onClose} aria-label={t("common.close")} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                    <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-1">
                {error ? <p className="m-0 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</p> : null}
                {/* 提交信息永远有：detail 没到就用列表行里的标题，别让人对着空白等。 */}
                <div className="mx-auto mb-2.5 w-full max-w-[86%] rounded-xl border border-border/40 bg-muted/25 px-3 py-2">
                    <p className="m-0 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("commits.message")}</p>
                    <pre className="m-0 mt-1 max-h-52 overflow-y-auto font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-foreground">
                        {detail?.message ?? commit.title}
                    </pre>
                </div>
                {!detail && loading ? <InboxSkeleton rows={3} /> : null}
                {detail ? (
                    <div className="flex flex-col gap-3">
                        {detail.stats ? (
                            <p className="m-0 flex items-center gap-2 text-[11px] text-muted-foreground">
                                <span className="tabular-nums text-emerald-600 dark:text-emerald-400">+{detail.stats.additions ?? 0}</span>
                                <span className="tabular-nums text-red-600 dark:text-red-400">−{detail.stats.deletions ?? 0}</span>
                                <span>· {t("mr.fileCount", { count: detail.files.length })}</span>
                            </p>
                        ) : null}
                        {!detail.files.length ? <p className="m-0 text-[12px] text-muted-foreground">{t("commits.noFiles")}</p> : null}
                        {detail.files.map((file, index) => (
                            <FileDiffView
                                key={`${file.oldPath}-${file.newPath}`}
                                file={{
                                    old_path: file.oldPath,
                                    new_path: file.newPath,
                                    new_file: file.newFile,
                                    deleted_file: file.deletedFile,
                                    renamed_file: file.renamedFile,
                                    diff: file.diff,
                                }}
                                defaultOpen={index === 0}
                            />
                        ))}
                    </div>
                ) : !error ? (
                    <InboxSkeleton rows={3} />
                ) : null}
            </div>
        </section>
    );
}

/** One member: role, and a hand-off that opens their merge requests. */
export function MemberDetailPane({ member, deps, project, locale, onClose }: { member: MemberRow; deps: WorkbenchDeps; project: RemoteTarget; locale: string; onClose: () => void }) {
    const { t } = useTranslation();
    return (
        <section className="flex h-full min-h-0 flex-col" aria-label={t("members.detail")}>
            <header className="flex items-start gap-2 border-b border-border/40 px-4 py-3">
                {member.avatarUrl ? (
                    <img src={member.avatarUrl} alt="" className="mt-0.5 size-9 shrink-0 rounded-full bg-muted object-cover" />
                ) : (
                    <span aria-hidden="true" className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-medium text-muted-foreground">
                        {(member.name ?? member.username).slice(0, 1).toUpperCase()}
                    </span>
                )}
                <span className="min-w-0 flex-1">
                    <h3 className="m-0 text-sm font-semibold">{member.name ?? member.username}</h3>
                    <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">@{member.username}</p>
                </span>
                <button type="button" onClick={onClose} aria-label={t("common.close")} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                    <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                </button>
            </header>
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
                <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
                    <dt className="text-muted-foreground">{t("members.field.role")}</dt>
                    <dd className="m-0 text-foreground">{accessLabel(member.accessLevel, locale)}</dd>
                    <dt className="text-muted-foreground">{t("members.field.state")}</dt>
                    <dd className="m-0 text-foreground">{member.state ?? "—"}</dd>
                    {member.email ? (
                        <>
                            <dt className="text-muted-foreground">{t("members.field.email")}</dt>
                            <dd className="m-0 truncate text-foreground">{member.email}</dd>
                        </>
                    ) : null}
                    {member.createdAt ? (
                        <>
                            <dt className="text-muted-foreground">{t("members.field.joined")}</dt>
                            <dd className="m-0 text-foreground">{new Date(member.createdAt).toLocaleDateString(locale === "zh" ? "zh-CN" : locale)}</dd>
                        </>
                    ) : null}
                    {member.expiresAt ? (
                        <>
                            <dt className="text-muted-foreground">{t("members.field.expires")}</dt>
                            <dd className="m-0 text-foreground">{new Date(member.expiresAt).toLocaleDateString(locale === "zh" ? "zh-CN" : locale)}</dd>
                        </>
                    ) : null}
                    {member.lastActivityOn ? (
                        <>
                            <dt className="text-muted-foreground">{t("members.field.lastActive")}</dt>
                            <dd className="m-0 text-foreground">{member.lastActivityOn}</dd>
                        </>
                    ) : null}
                </dl>
                <div className="flex flex-wrap gap-1.5">
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            deps.insertPrompt(`看一下 ${project.path} 里 @${member.username} 最近的开着的合并请求，说明各自卡在哪。`);
                            deps.notify(t("handoff.inserted"));
                        }}
                    >
                        {t("members.askAi")}
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => deps.openExternal(`${webBase(project.host)}/${project.path}/-/merge_requests?scope=all&author_username=${encodeURIComponent(member.username)}`)}
                    >
                        {t("members.openMrs")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => deps.openExternal(member.profileUrl)}>
                        {t("members.openProfile")}
                    </Button>
                </div>
            </div>
        </section>
    );
}

/** One milestone: dates, description, and the button that opens it in GitLab. */
export function MilestoneDetailPane({ milestone, deps, onClose }: { milestone: { title: string; body: string; url?: string; due?: string | null }; deps: WorkbenchDeps; onClose: () => void }) {
    const { t } = useTranslation();
    return (
        <section className="flex h-full min-h-0 flex-col" aria-label={t("milestones.detail")}>
            <header className="flex items-start gap-2 border-b border-border/40 px-4 py-3">
                <span className="min-w-0 flex-1">
                    <h3 className="m-0 text-sm font-semibold">{milestone.title}</h3>
                    <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">{milestone.due ?? t("milestones.noDue")}</p>
                </span>
                <button type="button" onClick={onClose} aria-label={t("common.close")} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                    <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[12px] leading-relaxed whitespace-pre-wrap text-foreground">
                {milestone.body || t("milestones.noBody")}
            </div>
            {milestone.url ? (
                <footer className="border-t border-border/40 px-4 py-2">
                    <Button size="sm" variant="ghost" onClick={() => deps.openExternal(milestone.url!)}>
                        {t("common.openInGitlab")}
                    </Button>
                </footer>
            ) : null}
        </section>
    );
}
