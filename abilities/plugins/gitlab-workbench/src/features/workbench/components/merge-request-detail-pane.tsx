import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useMemo, useState } from "react";
import type { GitlabMergeRequest } from "../../../domain/gitlab-types";
import { fetchMergeRequestDetail, fetchMergeRequestDiscussions, type MergeRequestDetail } from "../../../domain/merge-requests";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { EmptyState } from "../../../shared/components/empty-state";
import { StatusPill } from "../../../shared/components/status-pill";
import { pipelineTone } from "../../../domain/gitlab-types";
import { PipelinePanel, type PipelineWrite } from "./pipeline-panel";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { reviewPrompt, triagePrompt, fixPipelinePrompt, label as itemLabel } from "../../../domain/handoff-prompts";

/** Which write the user is about to confirm; the dialog renders the exact request. */
export type PendingWrite =
    | { kind: "comment"; body: string }
    | { kind: "approve" }
    | { kind: "unapprove" }
    | { kind: "merge" }
    | { kind: "close" }
    | { kind: "reopen" }
    | PipelineWrite;

/**
 * One merge request: what it changes, what the pipeline says, and the actions worth taking.
 *
 * The pipeline is loaded here rather than in the list because it costs two requests per branch; the
 * list only shows what GitLab already returns with the merge request.
 */
export function MergeRequestDetailPane({
    deps,
    host,
    project,
    mr,
    onWrite,
    onClose,
}: {
    deps: WorkbenchDeps;
    host: string;
    project: string;
    mr: GitlabMergeRequest;
    onWrite: (pending: PendingWrite) => void;
    onClose: () => void;
}) {
    const { t, locale } = useTranslation();
    const [detail, setDetail] = useState<MergeRequestDetail | null>(null);
    const [notes, setNotes] = useState<NonNullable<MergeRequestDetail["discussions"]>>([]);
    const [error, setError] = useState<unknown>(null);

    useEffect(() => {
        let live = true;
        setDetail(null);
        setNotes([]);
        setError(null);
        void Promise.all([
            fetchMergeRequestDetail(deps.client, host, project, mr.iid),
            fetchMergeRequestDiscussions(deps.client, host, project, mr.iid).catch(() => []),
        ])
            .then(([next, discussions]) => {
                if (!live) return;
                setDetail(next);
                setNotes(discussions);
            })
            .catch((reason: unknown) => {
                if (live) setError(reason);
            });
        return () => {
            live = false;
        };
    }, [deps.client, host, project, mr.iid]);

    const shown = detail ?? mr;
    const pipelineStatus = shown.head_pipeline?.status ?? null;
    const approvals = detail?.approvals;
    const approved = approvals?.approved_by?.length ?? 0;
    const required = detail?.approvalRules ? (approvals?.approvals_required ?? 0) : null;
    const comments = useMemo(
        () => notes.flatMap((discussion) => discussion.notes ?? []).filter((note) => !note.system).slice(-20),
        [notes],
    );

    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    return (
        <section className="flex h-full min-h-0 flex-col" aria-label={t("mr.detail")}>
            <header className="flex shrink-0 items-start gap-2 border-b border-border/50 px-4 py-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                            {project}!{mr.iid}
                        </span>
                        {pipelineStatus ? <StatusPill tone={pipelineTone(pipelineStatus)} label={t(`pipeline.status.${pipelineStatus}`)} /> : null}
                        <span className="text-[11px] text-muted-foreground">{t(`mr.state.${shown.state}`)}</span>
                    </div>
                    <h3 className="m-0 mt-0.5 text-sm font-semibold text-foreground">{mr.title}</h3>
                    <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">
                        {mr.author ? `@${mr.author.username} · ` : ""}
                        {mr.source_branch} → {mr.target_branch}
                        {mr.updated_at ? ` · ${relativeTime(mr.updated_at, locale)}` : ""}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("common.close")}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                    <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                {error ? (
                    <p className="m-0 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                        {t("mr.loadFailed", { message: error instanceof Error ? error.message : String(error) })}
                    </p>
                ) : null}

                <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => hand(reviewPrompt({ target: { host, path: project }, mr, pipeline: shown.head_pipeline ?? undefined }))}
                            className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            {t("mr.action.review")}
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                hand(
                                    fixPipelinePrompt({
                                        target: { host, path: project },
                                        mr,
                                        pipeline: { id: shown.head_pipeline?.id ?? 0, status: pipelineStatus ?? "unknown", ref: mr.source_branch, web_url: shown.head_pipeline?.web_url },
                                        failedJobs: [],
                                    }),
                                )
                            }
                            className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("mr.action.fixPipeline")}
                        </button>
                        <button
                            type="button"
                            onClick={() => hand(triagePrompt({ target: { host, path: project }, mr, pipeline: shown.head_pipeline ?? undefined }))}
                            className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("mr.action.triage")}
                        </button>
                        {mr.web_url ? (
                            <button
                                type="button"
                                onClick={() => deps.openExternal(mr.web_url!)}
                                className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                {t("common.openInGitlab")}
                            </button>
                        ) : null}
                    </div>

                    <section aria-label={t("pipeline.title")} className="flex flex-col gap-1.5">
                        <h4 className="m-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t("pipeline.title")}</h4>
                        <PipelinePanel
                            client={deps.client}
                            host={host}
                            project={project}
                            refName={mr.source_branch}
                            onOpenExternal={deps.openExternal}
                            onWrite={onWrite}
                        />
                    </section>

                    <section aria-label={t("mr.approvals")} className="flex flex-col gap-1">
                        <h4 className="m-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t("mr.approvals")}</h4>
                        <p className="m-0 text-[12px] text-foreground">
                            {required === null
                                ? t("mr.approvalsUnknown", { approved })
                                : t("mr.approvalsCount", { approved, required })}
                        </p>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={() => onWrite({ kind: "approve" })}
                                className="rounded-md bg-muted px-2 py-1 text-[11px] text-foreground hover:bg-accent"
                            >
                                {t("mr.action.approve")}
                            </button>
                            <button
                                type="button"
                                onClick={() => onWrite({ kind: "unapprove" })}
                                className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                {t("mr.action.unapprove")}
                            </button>
                        </div>
                    </section>

                    <section aria-label={t("mr.changes")} className="flex flex-col gap-1">
                        <h4 className="m-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t("mr.changes")}</h4>
                        {detail?.diffs?.length ? (
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[11px]">
                                {detail.diffs.slice(0, 30).map((diff) => (
                                    <li key={`${diff.old_path}-${diff.new_path}`} className="flex items-baseline gap-2">
                                        <span className="min-w-0 flex-1 truncate text-foreground">{diff.new_path}</span>
                                        <span className="shrink-0 tabular-nums text-emerald-600 dark:text-emerald-400">+{diff.additions ?? 0}</span>
                                        <span className="shrink-0 tabular-nums text-red-600 dark:text-red-400">−{diff.deletions ?? 0}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{t("mr.noChanges")}</p>
                        )}
                    </section>

                    <section aria-label={t("mr.comments")} className="flex flex-col gap-1">
                        <h4 className="m-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t("mr.comments")}</h4>
                        {comments.length ? (
                            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                {comments.map((note) => (
                                    <li key={note.id} className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                                        <p className="m-0 text-[11px] text-muted-foreground">
                                            @{note.author?.username ?? "?"}
                                            {note.created_at ? ` · ${relativeTime(note.created_at, locale)}` : ""}
                                        </p>
                                        <p className="m-0 mt-0.5 text-[12px] whitespace-pre-wrap text-foreground">{note.body ?? ""}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{t("mr.noComments")}</p>
                        )}
                        <button
                            type="button"
                            onClick={() => onWrite({ kind: "comment", body: "" })}
                            className="self-start rounded-md bg-muted px-2 py-1 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("mr.action.comment")}
                        </button>
                    </section>

                    <div className="flex gap-1.5 pt-1">
                        <button
                            type="button"
                            onClick={() => onWrite({ kind: shown.state === "opened" ? "close" : "reopen" })}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            {shown.state === "opened" ? t("mr.action.close") : t("mr.action.reopen")}
                        </button>
                        {shown.state === "opened" ? (
                            <button
                                type="button"
                                onClick={() => onWrite({ kind: "merge" })}
                                className="rounded-md border border-primary/40 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10"
                            >
                                {t("mr.action.merge")}
                            </button>
                        ) : null}
                        <span className="flex-1" />
                        <span className="self-center text-[11px] text-muted-foreground">{itemLabel({ host, path: project }, mr)}</span>
                    </div>
                </div>
            </div>
        </section>
    );
}

/** Placeholder while the detail request is in flight. */
export function MergeRequestDetailSkeleton() {
    const { t } = useTranslation();
    return (
        <div className="p-4">
            <EmptyState title={t("mr.loading")} />
        </div>
    );
}
