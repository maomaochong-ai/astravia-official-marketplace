import { useTranslation } from "@astravia-org/plugin-sdk";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { useEffect, useState } from "react";
import type {
    DiscussionNote,
    FileDiff,
    MergeRequestDetail,
    MergeRequestRow,
} from "../../../domain/merge-requests";
import { fetchMergeRequestDetail, fetchMergeRequestDiscussions, fetchMergeRequestDiffs } from "../../../domain/merge-requests";
import { pipelineTone } from "../../../domain/gitlab-types";
import { fixPipelinePrompt, reviewPrompt, triagePrompt } from "../../../domain/handoff-prompts";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { FileDiffView } from "./file-diff-view";
import { PipelinePanel, type PipelineWrite } from "./pipeline-panel";

/** Which write the user is about to confirm; the dialog renders the exact request. */
export type PendingWrite =
    | { kind: "comment"; body: string }
    | { kind: "approve" }
    | { kind: "unapprove" }
    | { kind: "merge" }
    | { kind: "close" }
    | { kind: "reopen" }
    | { kind: "add-labels"; labels: string }
    | { kind: "remove-labels"; labels: string }
    | PipelineWrite;

interface DetailState {
    detail: MergeRequestDetail | null;
    files: FileDiff[];
    notes: DiscussionNote[];
    error: unknown;
    loading: boolean;
}

/**
 * One merge request: what it changes, what the pipeline says, and the actions worth taking.
 *
 * Detail, diffs and comments load together so the pane never shows a title with three empty
 * sections; the diff is rendered from GitLab's unified text rather than a file list, because the
 * line that broke is the useful part.
 */
/**
 * 上一次取到的详情，按 `host:project!iid` 存。
 *
 * 打开详情要发三次请求（详情 / diff / 讨论），每次都从骨架屏开始会让人以为点空了。先铺缓存，
 * 后台再刷新一次。
 */
const DETAIL_CACHE = new Map<string, { detail: MergeRequestDetail | null; files: FileDiff[]; notes: DiscussionNote[] }>();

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
    mr: MergeRequestRow;
    onWrite: (pending: PendingWrite) => void;
    onClose: () => void;
}) {
    const { t, locale } = useTranslation();
    const cacheKey = `${host}:${project}!${mr.iid}`;
    const [state, setState] = useState<DetailState>(() => {
        const cached = DETAIL_CACHE.get(cacheKey);
        return cached
            ? { detail: cached.detail, files: cached.files, notes: cached.notes, error: null, loading: false }
            : { detail: null, files: [], notes: [], error: null, loading: true };
    });

    useEffect(() => {
        let live = true;
        const cached = DETAIL_CACHE.get(cacheKey);
        // 有缓存就直接显示，后台再刷新；没有才回骨架屏。
        setState((current) => ({ ...current, error: null, loading: !cached }));
        void Promise.all([
            fetchMergeRequestDetail(deps.client, host, project, mr.iid),
            fetchMergeRequestDiffs(deps.client, host, project, mr.iid).catch(() => []),
            fetchMergeRequestDiscussions(deps.client, host, project, mr.iid).catch(() => []),
        ])
            .then(([detail, files, notes]) => {
                if (!live) return;
                DETAIL_CACHE.set(cacheKey, { detail, files, notes });
                setState({ detail, files, notes, error: null, loading: false });
            })
            .catch((error: unknown) => {
                if (live) setState({ detail: null, files: [], notes: [], error, loading: false });
            });
        return () => {
            live = false;
        };
    }, [deps.client, host, project, mr.iid, cacheKey]);

    const detail = state.detail;
    const pipelineStatus = mr.head_pipeline?.status ?? null;
    const approvals = detail?.approvals;
    const approved = approvals?.approved_by?.length ?? 0;
    const required = detail?.approvalRules ? (approvals?.approvals_required ?? 0) : null;
    const comments = state.notes.filter((note) => !note.system).slice(-20);

    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    return (
        <section className="flex h-full min-h-0 flex-col bg-background" aria-label={t("mr.detail")}>
            <header className="flex shrink-0 items-start gap-2 border-b border-border/50 px-4 py-3">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                            {project}!{mr.iid}
                        </span>
                        {pipelineStatus ? <StatusPill tone={pipelineTone(pipelineStatus)} label={t(`pipeline.status.${pipelineStatus}`)} /> : null}
                        <span className="text-[11px] text-muted-foreground">{t(`mr.state.${mr.state}`)}</span>
                        {detail?.has_conflicts ? <span className="text-[11px] text-amber-600 dark:text-amber-400">{t("mr.conflicts")}</span> : null}
                    </div>
                    <h3 className="m-0 mt-0.5 text-sm font-semibold text-foreground">{mr.title}</h3>
                    <p className="m-0 mt-0.5 truncate text-[11px] text-muted-foreground">
                        {mr.author?.username ? `@${mr.author.username} · ` : ""}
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

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6">
                {state.error ? (
                    <p className="m-0 mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                        {t("mr.loadFailed", { message: state.error instanceof Error ? state.error.message : String(state.error) })}
                    </p>
                ) : null}

                <div className="flex flex-col gap-2">
                    <Card title={t("mr.section.action")} icon="icon-[solar--magic-stick-3-linear]">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() =>
                                    hand(
                                        reviewPrompt({
                                            target: { host, path: project },
                                            mr,
                                            pipeline: mr.head_pipeline ? { id: mr.head_pipeline.id, status: mr.head_pipeline.status, ref: mr.source_branch, web_url: mr.head_pipeline.web_url } : undefined,
                                        }),
                                    )
                                }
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
                                            pipeline: {
                                                id: mr.head_pipeline?.id ?? 0,
                                                status: pipelineStatus ?? "unknown",
                                                ref: mr.source_branch,
                                                web_url: mr.head_pipeline?.web_url,
                                            },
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
                                onClick={() => hand(triagePrompt({ target: { host, path: project }, mr }))}
                                className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                            >
                                {t("mr.action.triage")}
                            </button>
                            {mr.web_url ? (
                                <button
                                    type="button"
                                    onClick={() => deps.openExternal(rewriteWebUrl(mr.web_url, publicHost(host, deps.store.getSettings().instances))!)}
                                    className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                >
                                    {t("common.openInGitlab")}
                                </button>
                            ) : null}
                        </div>
                    </Card>

                    <Card title={t("pipeline.title")} icon="icon-[solar--play-circle-linear]" hint={pipelineStatus ? t(`pipeline.status.${pipelineStatus}`) : undefined}>
                        <PipelinePanel client={deps.client} host={host} project={project} refName={mr.source_branch} onOpenExternal={deps.openExternal} onWrite={onWrite} />
                    </Card>

                    <Card title={t("mr.approvals")} icon="icon-[solar--check-circle-linear]" hint={required === null ? undefined : t("mr.approvalsCount", { approved, required })}>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <p className="m-0 mr-auto text-[12px] text-foreground">
                                {state.loading ? t("mr.loading") : required === null ? t("mr.approvalsUnknown", { approved }) : t("mr.approvalsCount", { approved, required })}
                            </p>
                            <button type="button" onClick={() => onWrite({ kind: "approve" })} className="rounded-md bg-muted px-2 py-1 text-[11px] text-foreground hover:bg-accent">
                                {t("mr.action.approve")}
                            </button>
                            <button type="button" onClick={() => onWrite({ kind: "unapprove" })} className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
                                {t("mr.action.unapprove")}
                            </button>
                        </div>
                    </Card>

                    <Card title={t("mr.changes")} icon="icon-[solar--document-text-linear]" hint={t("mr.fileCount", { count: state.files.length })}>
                        {state.files.length ? (
                            <div className="flex flex-col gap-1">
                                {state.files.map((file, index) => (
                                    <FileDiffView key={`${file.old_path}-${file.new_path}`} file={file} defaultOpen={index === 0 && state.files.length <= 3} />
                                ))}
                            </div>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{state.loading ? t("mr.loading") : t("mr.noChanges")}</p>
                        )}
                    </Card>

                    <Card title={t("mr.comments")} icon="icon-[solar--chat-round-dots-linear]" hint={comments.length ? String(comments.length) : undefined}>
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
                            <p className="m-0 text-[12px] text-muted-foreground">{state.loading ? t("mr.loading") : t("mr.noComments")}</p>
                        )}
                        <button
                            type="button"
                            onClick={() => onWrite({ kind: "comment", body: "" })}
                            className="mt-1.5 self-start rounded-md bg-muted px-2 py-1 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("mr.action.comment")}
                        </button>
                    </Card>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => onWrite({ kind: "add-labels", labels: (mr.labels ?? []).join(",") })}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            {t("dialog.addLabels")}
                        </button>
                        <button
                            type="button"
                            onClick={() => onWrite({ kind: mr.state === "opened" ? "close" : "reopen" })}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            {mr.state === "opened" ? t("mr.action.close") : t("mr.action.reopen")}
                        </button>
                        {mr.state === "opened" ? (
                            <button
                                type="button"
                                onClick={() => onWrite({ kind: "merge" })}
                                className="rounded-md border border-primary/40 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10"
                            >
                                {t("mr.action.merge")}
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>
        </section>
    );
}

/** 抽屉里的一块：小标题 + 内容，靠底色与间距分层，不靠边框堆叠。 */
function Card({ title, icon, hint, children }: { title: string; icon: string; hint?: string; children: React.ReactNode }) {
    return (
        <section aria-label={title} className="rounded-xl border border-border/40 bg-card/45 px-3 py-2.5 backdrop-blur-md">
            <h4 className="m-0 mb-1.5 flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                <span aria-hidden="true" className={`${icon} size-3 shrink-0`} />
                {title}
                {hint ? <span className="ml-auto text-[10.5px] font-normal tracking-normal normal-case">{hint}</span> : null}
            </h4>
            <div className="flex flex-col gap-1.5">{children}</div>
        </section>
    );
}
