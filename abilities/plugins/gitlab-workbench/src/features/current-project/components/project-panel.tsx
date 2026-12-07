import { useActivityTab, useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import type { InboxItem } from "../../../domain/inbox";
import type { MergeRequestRow } from "../../../domain/merge-requests";
import { itemFromInbox, itemFromIssue, itemFromMr, type WorkItem } from "../../../domain/work-item";
import { listIssues } from "../../../domain/issues";
import { listMergeRequests } from "../../../domain/merge-requests";
import { EmptyState } from "../../../shared/components/empty-state";
import { DetailSkeleton, InboxSkeleton } from "../../../shared/components/column-skeletons";
import { SectionHeading } from "../../../shared/components/section-heading";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useProjectProbe } from "../hooks/use-project-probe";
import { BranchCard } from "./branch-card";
import { ItemRow } from "../../workbench/components/item-row";
import { ItemPreviewDialog } from "./item-preview-dialog";
import { ProjectStatsCard } from "./project-stats-card";

const POLL_MS = 60_000;

/**
 * 活动面板 —— 结构与 GitHub 插件的 CurrentRepoPanel 一致：
 * 一行项目头（名字 / 刷新 / 展开到工作台）→ 统计卡 → 分支卡 → 分区标题 + 条目列表。
 */
export function ProjectPanel({ deps }: { deps: WorkbenchDeps }): ReactElement {
    const { t, locale } = useTranslation();
    const { cwd, active } = useActivityTab();
    const probe = useProjectProbe(deps.probes, cwd);
    const target = probe?.kind === "project" ? probe.target : null;
    const [rows, setRows] = useState<WorkItem[]>([]);
    const [mrForBranch, setMrForBranch] = useState<MergeRequestRow | null>(null);
    const [overview, setOverview] = useState<{ openIssues: number | null; openMrs: number | null; assigned: number | null; members: string[] } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [openItem, setOpenItem] = useState<WorkItem | null>(null);
    const [tick, setTick] = useState(0);

    useEffect(() => {
        if (active && cwd) deps.probes.recheck(cwd);
    }, [active, cwd, deps.probes]);

    const reload = useCallback(async () => {
        if (!target) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const [mrs, issues, mine, members] = await Promise.all([
                listMergeRequests(deps.client, target.host, target.path, { state: "opened", perPage: 10 }).catch(() => null),
                listIssues(deps.client, target.host, target.path, { state: "opened", perPage: 10, scope: "all" }).catch(() => null),
                listMergeRequests(deps.client, target.host, target.path, { state: "opened", perPage: 1, scope: "assigned_to_me" }).catch(() => null),
                deps.client
                    .api<Array<{ username?: string }>>(`projects/${await deps.client.projectRef(target.host, target.path)}/members/all`, { host: target.host, fields: { per_page: 20 } })
                    .catch(() => []),
            ]);
            const items: WorkItem[] = [
                ...(mrs?.items ?? []).map((row) => itemFromMr(target.host, target.path, row)),
                ...(issues?.items ?? []).map((row) => itemFromIssue(target.host, target.path, row)),
            ];
            setRows(items);
            setMrForBranch(mrs?.items[0] ?? null);
            setOverview({
                openMrs: mrs ? (mrs.total ?? mrs.items.length) : null,
                openIssues: issues ? (issues.total ?? issues.items.length) : null,
                assigned: mine ? (mine.total ?? mine.items.length) : null,
                members: (Array.isArray(members) ? members : []).map((member) => member.username ?? "").filter(Boolean),
            });
        } catch (reason) {
            setError(reason);
            setRows([]);
        } finally {
            setLoading(false);
        }
    }, [deps.client, target]);

    useEffect(() => {
        void reload();
    }, [reload, tick]);

    // 面板在前台时按 POLL_MS 重取一次，别让「3 分钟前」变成假数据。
    useEffect(() => {
        if (!active || !target) return;
        const timer = setInterval(() => void reload(), POLL_MS);
        return () => clearInterval(timer);
    }, [active, reload, target]);

    const grouped = useMemo(() => rows.slice(0, 12), [rows]);

    if (!cwd) {
        return (
            <EmptyState title={t("repo.noFolder.title")}>{t("repo.noFolder.body")}</EmptyState>
        );
    }
    if (probe === undefined) {
        return (
            <div className="flex flex-col gap-3 p-3">
                <DetailSkeleton />
                <InboxSkeleton rows={3} />
            </div>
        );
    }
    if (!target) {
        return (
            <EmptyState title={probe?.kind === "git-unavailable" ? t("repo.noGit.title") : t("repo.notRepo.title")}>
                {probe?.kind === "git-unavailable" ? t("repo.noGit.body") : t("repo.notRepo.body")}
            </EmptyState>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1 px-3 pt-3 pb-2">
                <span aria-hidden="true" className="icon-[solar--folder-with-files-linear] size-3.5 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium" title={`${target.host}:${target.path}`}>
                    {target.path}
                </span>
                <Button variant="ghost" size="icon-xs" aria-label={t("view.refresh")} onClick={() => setTick((value) => value + 1)} disabled={loading}>
                    <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                </Button>
                <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("project.openInWorkbench")}
                    title={t("project.openInWorkbench")}
                    onClick={() => {
                        deps.store.openProject(`${target.host}:${target.path}`);
                        deps.openWorkbench();
                    }}
                >
                    <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3.5" />
                </Button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
                {error && !overview ? (
                    <p className="m-0 px-2 py-2 text-[11px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
                ) : (
                    <>
                        {overview ? (
                            <div className="flex flex-col gap-2">
                                <ProjectStatsCard
                                    openMergeRequests={overview.openMrs}
                                    assignedToMe={overview.assigned}
                                    openIssues={overview.openIssues}
                                    members={overview.members}
                                    locale={locale}
                                />
                                <BranchCard deps={deps} target={target} mr={mrForBranch} cwd={cwd} />
                            </div>
                        ) : (
                            <DetailSkeleton />
                        )}
                        <SectionHeading title={t("repo.items")} count={rows.length} />
                        <div className="px-1">
                            {loading && !rows.length ? (
                                <InboxSkeleton rows={4} />
                            ) : grouped.length ? (
                                <div className="flex flex-col gap-0.5">
                                    {grouped.map((item) => (
                                        <ItemRow key={item.key} item={item} selected={openItem?.key === item.key} hideRepo onSelect={setOpenItem} />
                                    ))}
                                </div>
                            ) : (
                                <p className="m-0 px-2 py-1 text-[11px] text-muted-foreground">{t("items.empty.mr")}</p>
                            )}
                        </div>
                    </>
                )}
            </div>

            {openItem ? <ItemPreviewDialog deps={deps} item={openItem} onClose={() => setOpenItem(null)} /> : null}
        </div>
    );
}

/** 未使用的导入保护：InboxItem 只在类型层面参与，保留以便后续收件箱聚合。 */
export type { InboxItem };
export { itemFromInbox };
