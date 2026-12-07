import { useActiveConversation, useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import { pipelineTone } from "../../../domain/gitlab-types";
import { listMergeRequests } from "../../../domain/merge-requests";
import { listIssues } from "../../../domain/issues";
import { listProjectPipelines } from "../../../domain/pipelinese";
import { GitLabMark } from "../../../shared/components/gitlab-mark";
import { StatusPill } from "../../../shared/components/status-pill";
import { useProjectProbe } from "../../current-project/hooks/use-project-probe";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 最新一轮回复下方的项目摘要。
 *
 * 只在当前对话目录属于 GitLab 项目时出现，一行说清「这个项目现在怎么样」：打开中的合并请求数、
 * 指派给我的数量、默认分支最新流水线状态。点一下进工作台。
 */
export function ProjectTurnCard({ deps }: { deps: WorkbenchDeps }) {
    const { t } = useTranslation();
    const { cwd } = useActiveConversation();
    const probe = useProjectProbe(deps.probes, cwd);
    const [summary, setSummary] = useState<{ open: number | null; assigned: number | null; issues: number | null; pipeline: string | null } | null>(null);

    const target = probe?.kind === "project" ? probe.target : null;
    const host = target?.host ?? null;
    const path = target?.path ?? null;

    useEffect(() => {
        if (!host || !path) {
            setSummary(null);
            return;
        }
        let live = true;
        void (async () => {
            try {
                const [mine, all, issues, pipelines] = await Promise.all([
                    listMergeRequests(deps.client, host, path, { scope: "assigned_to_me", state: "opened", perPage: 1 }),
                    listMergeRequests(deps.client, host, path, { state: "opened", perPage: 1 }),
                    listIssues(deps.client, host, path, { scope: "assigned_to_me", state: "opened", perPage: 1 }).catch(() => null),
                    // 走 projectRef：`projects/<path%2F…>` 在部分实例上是 404。
                    listProjectPipelines(deps.client, host, path, { perPage: 1 }).catch(() => null),
                ]);
                if (!live) return;
                setSummary({
                    open: all.total ?? all.items.length,
                    assigned: mine.total ?? mine.items.length,
                    issues: issues ? (issues.total ?? issues.items.length) : null,
                    pipeline: pipelines?.items[0]?.status ?? null,
                });
            } catch {
                if (live) setSummary(null);
            }
        })();
        return () => {
            live = false;
        };
    }, [deps.client, host, path]);

    if (!target || !summary) return null;

    const label = `${target.path}!`;
    return (
        <div className="my-1.5 flex max-w-full min-w-0 flex-col gap-1.5 rounded-xl border border-border/40 bg-muted/25 px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                <GitLabMark className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{target.path}</span>
                {summary.pipeline ? <StatusPill tone={pipelineTone(summary.pipeline)} label={t(`pipeline.status.${summary.pipeline}`)} /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
                <span className="tabular-nums">{t("conversation.projectCard.openMrs", { count: summary.open ?? 0 })}</span>
                {summary.assigned ? <span className="tabular-nums">{t("conversation.projectCard.mine", { count: summary.assigned })}</span> : null}
                {summary.issues !== null ? <span className="tabular-nums">{t("conversation.projectCard.issues", { count: summary.issues })}</span> : null}
                <span className="min-w-0 truncate font-mono text-[10px]">{label}</span>
            </div>
            {/* 两个真动作：进工作台；把项目交给 AI。之前整张卡只有一个「打开」的点击。 */}
            <div className="flex flex-wrap items-center gap-1.5">
                <button
                    type="button"
                    onClick={() => {
                        deps.store.openProject(`${target.host}:${target.path}`);
                        deps.openWorkbench();
                    }}
                    className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                >
                    {t("conversation.projectCard.open")}
                </button>
                <button
                    type="button"
                    onClick={() => {
                        deps.insertPrompt(
                            `看一下 ${target.path} 现在的状态（${t("conversation.projectCard.openMrs", { count: summary.open ?? 0 })}）：\n\n` +
                                "1. 先读代码与最近提交，说明这个项目当前在做什么；\n" +
                                "2. 列出需要我处理的事，按紧急程度排序；\n" +
                                "3. 指出最该先做的第一件事，以及为什么。\n\n" +
                                "先只读，不要改动工作区。",
                        );
                        deps.notify(t("handoff.inserted"));
                    }}
                    className="rounded-md px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                    {t("conversation.projectCard.review")}
                </button>
            </div>
        </div>
    );
}
