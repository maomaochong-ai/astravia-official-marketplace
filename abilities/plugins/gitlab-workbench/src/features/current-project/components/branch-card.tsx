import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { ReactNode } from "react";
import type { MergeRequestRow } from "../../../domain/merge-requests";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type BranchStatus, suggestForBranch, type BranchSuggestion } from "../../../domain/local-branch";
import { branchStepPrompt, fixPipelinePrompt, reviewPrompt } from "../../../domain/handoff-prompts";
import type { RemoteTarget } from "../../../domain/instance";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Tone = "emerald" | "amber" | "sky" | "violet" | "muted";

const TONE: Record<Tone, string> = {
    emerald: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    amber: "bg-amber-500/14 text-amber-700 dark:text-amber-400",
    sky: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
    violet: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
    muted: "bg-background/70 text-muted-foreground",
};

/** One headline state for the branch, most pressing first. */
function branchState(status: BranchStatus): { tone: Tone; icon: string; key: string; count?: number } {
    if (status.changed > 0) return { tone: "amber", icon: "icon-[solar--document-text-linear]", key: "branch.state.dirty", count: status.changed };
    if ((status.behind ?? 0) > 0) return { tone: "sky", icon: "icon-[solar--arrow-down-linear]", key: "branch.state.behind", count: status.behind ?? 0 };
    if (status.upstream === null) return { tone: "muted", icon: "icon-[solar--cloud-linear]", key: "branch.state.local" };
    if ((status.ahead ?? 0) > 0) return { tone: "violet", icon: "icon-[solar--arrow-up-linear]", key: "branch.state.ahead", count: status.ahead ?? 0 };
    return { tone: "emerald", icon: "icon-[solar--check-circle-linear]", key: "branch.state.synced" };
}

function Counter({ icon, label, value, active }: { icon: string; label: string; value: number | null; active: boolean }) {
    return (
        <div className={`flex flex-col items-start gap-0.5 rounded-xl px-2.5 py-2 backdrop-blur-sm ${active ? "bg-background/80" : "bg-background/50"}`}>
            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span aria-hidden="true" className={`${icon} size-3`} />
                {label}
            </span>
            <span className={`text-[15px] leading-tight font-semibold tabular-nums ${active ? "" : "text-muted-foreground/70"}`}>{value ?? "—"}</span>
        </div>
    );
}

/** The highlighted "do this next" block. */
function NextStep({ icon, title, body, action }: { icon: string; title: string; body: string; action?: ReactNode }) {
    return (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border/30 bg-background/60 p-3 backdrop-blur-sm">
            <div className="flex items-start gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                    <span aria-hidden="true" className={`${icon} size-3.5`} />
                </span>
                <div className="min-w-0">
                    <p className="m-0 text-[12px] font-medium">{title}</p>
                    <p className="m-0 mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{body}</p>
                </div>
            </div>
            {action ? <div className="flex flex-wrap gap-1.5 pl-[38px]">{action}</div> : null}
        </div>
    );
}

/**
 * The folder's working copy: branch, sync state, uncommitted work and the last commit — then either
 * its merge request or the most useful next step. Mirror of the GitHub plugin's branch card, with
 * GitLab's vocabulary (merge request, pipeline).
 */
export function BranchCard({
    deps,
    target,
    status,
    defaultBranch,
    mr,
    pipeline,
}: {
    deps: WorkbenchDeps;
    target: RemoteTarget;
    status: BranchStatus;
    defaultBranch: string | null;
    mr: MergeRequestRow | null;
    pipeline: { id: number; status: string; web_url?: string } | null;
}) {
    const { t, locale } = useTranslation();
    const onDefault = defaultBranch !== null && status.name === defaultBranch;
    const state = branchState(status);
    const insert = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    return (
        <section aria-label={t("branch.label")} className="flex flex-col gap-2.5 rounded-xl border border-border/40 bg-card/45 p-3 backdrop-blur-md">
            <header className="flex items-start gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background/60 text-foreground backdrop-blur-sm">
                    <span aria-hidden="true" className="icon-[solar--git-branch-linear] size-4" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="m-0 truncate font-mono text-[13px] font-semibold" title={status.name}>
                        {status.name}
                    </p>
                    <p className="m-0 mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                        {onDefault ? t("branch.default") : t("branch.into", { base: defaultBranch ?? "—" })}
                        {status.upstream ? <span className="truncate font-mono">· {status.upstream}</span> : null}
                    </p>
                </div>
                <span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${TONE[state.tone]}`}>
                    <span aria-hidden="true" className={`${state.icon} size-3`} />
                    {t(state.key, { count: state.count ?? 0 })}
                </span>
            </header>

            {/* 三格都空时只留一行：三块「0」占 ~80px 说「什么都没发生」。 */}
            {(status.ahead ?? 0) > 0 || (status.behind ?? 0) > 0 || status.changed > 0 ? (
                <div className="grid grid-cols-3 gap-1.5">
                    <Counter icon="icon-[solar--arrow-up-linear]" label={t("branch.ahead")} value={status.ahead} active={(status.ahead ?? 0) > 0} />
                    <Counter icon="icon-[solar--arrow-down-linear]" label={t("branch.behind")} value={status.behind} active={(status.behind ?? 0) > 0} />
                    <Counter icon="icon-[solar--document-text-linear]" label={t("branch.changed")} value={status.changed} active={status.changed > 0} />
                </div>
            ) : null}

            {status.lastCommit ? (
                <p className="m-0 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span aria-hidden="true" className="icon-[solar--branching-paths-up-linear] size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-foreground/80" title={status.lastCommit.subject}>
                        {status.lastCommit.subject}
                    </span>
                    <span className="shrink-0">{relativeTime(status.lastCommit.at, locale)}</span>
                </p>
            ) : null}

            {mr ? (
                <MergeRequestBlock deps={deps} target={target} mr={mr} pipeline={pipeline} status={status} onInsert={insert} />
            ) : (
                <SuggestionBlock
                    suggestion={suggestForBranch(status, defaultBranch)}
                    status={status}
                    onInsert={(step) =>
                        insert(
                            branchStepPrompt({
                                step,
                                target,
                                branch: status.name,
                                defaultBranch,
                                changed: status.changed,
                                ahead: status.ahead ?? 0,
                                behind: status.behind ?? 0,
                            }),
                        )
                    }
                />
            )}
        </section>
    );
}

function SuggestionBlock({ suggestion, status, onInsert }: { suggestion: BranchSuggestion; status: BranchStatus; onInsert: (step: Exclude<BranchSuggestion, "clean">) => void }) {
    const { t } = useTranslation();
    // 「干净」是最常见的状态，用一行说明即可，不必撑成一块卡片。
    if (suggestion === "clean") {
        return (
            <p className="m-0 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span aria-hidden="true" className="icon-[solar--check-circle-linear] size-3.5 shrink-0 text-emerald-500" />
                {t("branch.next.clean.title", { changed: status.changed, behind: status.behind ?? 0, ahead: status.ahead ?? 0 })}
            </p>
        );
    }
    const icon: Record<BranchSuggestion, string> = {
        "commit-and-mr": "icon-[solar--git-pull-request-linear]",
        pull: "icon-[solar--download-linear]",
        "push-and-mr": "icon-[solar--cloud-upload-linear]",
        "create-mr": "icon-[solar--git-pull-request-linear]",
        clean: "icon-[solar--check-circle-linear]",
    };
    const params = { changed: status.changed, behind: status.behind ?? 0, ahead: status.ahead ?? 0 };
    return (
        <NextStep
            icon={icon[suggestion]}
            title={t(`branch.next.${suggestion}.title`, params)}
            body={t(`branch.next.${suggestion}.body`, params)}
            action={
                <Button size="sm" variant="primary" onClick={() => onInsert(suggestion)}>
                    <span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] size-3.5" />
                    {t(`branch.next.${suggestion}.action`)}
                </Button>
            }
        />
    );
}

function MergeRequestBlock({
    deps,
    target,
    mr,
    pipeline,
    status,
    onInsert,
}: {
    deps: WorkbenchDeps;
    target: RemoteTarget;
    mr: MergeRequestRow;
    pipeline: { id: number; status: string; web_url?: string } | null;
    status: BranchStatus;
    onInsert: (prompt: string) => void;
}) {
    const { t } = useTranslation();
    const failed = pipeline?.status === "failed";
    return (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border/30 bg-background/60 p-3 backdrop-blur-sm">
            <button
                type="button"
                className="flex items-start gap-2 rounded-lg text-left transition-opacity hover:opacity-80"
                onClick={() => deps.store.openPreview({ host: target.host, project: target.path, iid: mr.iid })}
            >
                <span aria-hidden="true" className="mt-0.5 icon-[solar--git-pull-request-linear] size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-[12px] leading-snug font-medium">
                    {mr.title} <span className="font-normal text-muted-foreground">!{mr.iid}</span>
                </span>
                {pipeline ? <StatusPill tone={pipelineTone(pipeline.status)} label={t(`pipeline.status.${pipeline.status}`)} /> : null}
            </button>
            <div className="flex flex-wrap items-center gap-1.5 pl-6">
                <span className="text-[11px] text-muted-foreground">
                    {mr.source_branch} → {mr.target_branch}
                </span>
                {mr.labels?.length ? <span className="truncate text-[11px] text-muted-foreground">· {mr.labels.slice(0, 2).join(", ")}</span> : null}
            </div>
            <div className="flex flex-wrap gap-1.5 pl-6">
                <Button size="sm" variant="secondary" onClick={() => onInsert(reviewPrompt({ target, mr, pipeline: pipeline ?? undefined }))}>
                    {t("branch.action.review")}
                </Button>
                {failed ? (
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onInsert(fixPipelinePrompt({ target, mr, pipeline: { id: pipeline.id, status: pipeline.status, ref: status.name, web_url: pipeline.web_url }, failedJobs: [] }))}
                    >
                        {t("branch.action.fixPipeline")}
                    </Button>
                ) : null}
                {mr.web_url ? (
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                            const url = rewriteWebUrl(mr.web_url, publicHost(target.host, deps.store.getSettings().instances));
                            if (url) void navigator.clipboard?.writeText(url).then(
                                () => deps.notify(t("common.copied")),
                                () => deps.openExternal(url),
                            );
                        }}
                    >
                        {t("common.copyLink")}
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
