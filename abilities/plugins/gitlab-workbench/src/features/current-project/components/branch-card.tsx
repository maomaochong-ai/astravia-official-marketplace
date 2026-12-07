import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useState, type ReactElement } from "react";
import { type BranchStatus, fetchBranchStatus } from "../../../domain/local-branch";
import type { MergeRequestRow } from "../../../domain/merge-requests";
import type { RemoteTarget } from "../../../domain/instance";
import { fixPipelinePrompt, reviewPrompt } from "../../../domain/handoff-prompts";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 工作副本的状态 —— 与 GitHub 插件的 BranchCard 同一外形：
 * 分支名 + 远端、领先/落后/未提交三格、最近一次提交，然后是「这条分支的 MR」。
 */
export function BranchCard({ deps, target, mr, cwd }: { deps: WorkbenchDeps; target: RemoteTarget; mr: MergeRequestRow | null; cwd: string }): ReactElement {
    const { t, locale } = useTranslation();
    const [status, setStatus] = useState<BranchStatus | null>(null);

    useEffect(() => {
        let live = true;
        void fetchBranchStatus(deps.client, cwd).then((next) => {
            if (live) setStatus(next);
        });
        return () => {
            live = false;
        };
    }, [deps.client, cwd]);

    if (!status) {
        return <div className="h-24 animate-pulse rounded-2xl bg-muted/50" aria-hidden />;
    }

    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    return (
        <section aria-label={t("branch.label")} className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
            <header className="flex items-start gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background">
                    <span aria-hidden="true" className="icon-[solar--git-branch-linear] size-4" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="m-0 truncate font-mono text-[13px] font-semibold">{status.name || "—"}</p>
                    <p className="m-0 mt-0.5 truncate text-[11px] text-muted-foreground">
                        {status.upstream ? `· ${status.upstream}` : t("branch.noUpstream")}
                    </p>
                </div>
            </header>

            <div className="grid grid-cols-3 gap-1.5">
                {[
                    { icon: "icon-[solar--arrow-up-linear]", label: t("branch.ahead"), value: status.ahead, key: "ahead" },
                    { icon: "icon-[solar--arrow-down-linear]", label: t("branch.behind"), value: status.behind, key: "behind" },
                    { icon: "icon-[solar--document-text-linear]", label: t("branch.changed"), value: status.changed, key: "changed" },
                ].map((cell) => (
                    <div key={cell.key} className="flex flex-col items-start gap-0.5 rounded-xl bg-background/70 px-2.5 py-2">
                        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <span aria-hidden="true" className={`${cell.icon} size-3`} />
                            {cell.label}
                        </span>
                        <span className="text-[15px] leading-tight font-semibold tabular-nums">{cell.value ?? 0}</span>
                    </div>
                ))}
            </div>

            {status.lastCommit ? (
                <p className="m-0 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                    <span aria-hidden="true" className="icon-[solar--git-commit-linear] size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate" title={status.lastCommit.subject}>
                        {status.lastCommit.subject}
                    </span>
                    <span className="shrink-0">{relativeTime(status.lastCommit.at, locale)}</span>
                </p>
            ) : null}

            {mr ? (
                <div className="flex flex-col gap-1.5 rounded-xl bg-background/70 p-2.5">
                    <div className="flex items-start gap-2">
                        <span aria-hidden="true" className="mt-0.5 icon-[solar--git-pull-request-linear] size-4 shrink-0 text-violet-500" />
                        <span className="min-w-0 flex-1 text-[12px] leading-snug font-medium">
                            {mr.title} <span className="font-normal text-muted-foreground">!{mr.iid}</span>
                        </span>
                        {mr.head_pipeline ? <StatusPill tone={mr.head_pipeline.status === "failed" ? "failed" : "ok"} label={t(`pipeline.status.${mr.head_pipeline.status}`)} /> : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pl-6">
                        <Button size="sm" variant="secondary" onClick={() => hand(reviewPrompt({ target, mr, pipeline: mr.head_pipeline ? { id: mr.head_pipeline.id, status: mr.head_pipeline.status } : undefined }))}>
                            {t("branch.action.review")}
                        </Button>
                        {mr.head_pipeline?.status === "failed" ? (
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => hand(fixPipelinePrompt({ target, mr, pipeline: { id: mr.head_pipeline!.id, status: mr.head_pipeline!.status, ref: mr.source_branch }, failedJobs: [] }))}
                            >
                                {t("branch.action.fixPipeline")}
                            </Button>
                        ) : null}
                    </div>
                </div>
            ) : null}
        </section>
    );
}
