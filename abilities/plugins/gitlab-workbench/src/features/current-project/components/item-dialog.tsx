import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useMemo, useState } from "react";
import { fetchIssue } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import { type DiscussionNote, type FileDiff, type MergeRequestDetail, type MergeRequestRow, fetchMergeRequestDetail, fetchMergeRequestDiscussions, fetchMergeRequestDiffs } from "../../../domain/merge-requests";
import { fetchPipeline } from "../../../domain/merge-requests";
import { fixPipelinePrompt, issuePrompt, replyPrompt, reviewPrompt, triagePrompt } from "../../../domain/handoff-prompts";
import { pipelineTone } from "../../../domain/gitlab-types";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import { type WriteAction, planWrite, runWrite } from "../../../domain/write-actions";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Tab = "overview" | "changes" | "discussion" | "pipeline";

/**
 * 一条 MR / Issue 的详情弹窗。
 *
 * 比 GitLab 网页多出来的部分：不离开宿主就能读完「说明 / 变更 / 讨论 / 流水线」，并且每个场景都
 * 有一条对应的 AI 动作（评审、修 CI、判断阻塞、起草回复、分析 Issue）——这才是在对话框旁边
 * 打开它的理由。
 */
export function ItemDialog({
    deps,
    target,
    kind,
    iid,
    onClose,
}: {
    deps: WorkbenchDeps;
    target: RemoteTarget;
    kind: "mr" | "issue";
    iid: number;
    onClose: () => void;
}) {
    const { t, locale } = useTranslation();
    const [tab, setTab] = useState<Tab>("overview");
    const [mr, setMr] = useState<MergeRequestRow | null>(null);
    const [detail, setDetail] = useState<MergeRequestDetail | null>(null);
    const [issue, setIssue] = useState<{ description?: string | null; notes: Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string }> } | null>(null);
    const [files, setFiles] = useState<FileDiff[]>([]);
    const [notes, setNotes] = useState<DiscussionNote[]>([]);
    const [jobs, setJobs] = useState<Array<{ id: number; name: string; status: string }>>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [refreshTick, setRefreshTick] = useState(0);
    /** 需要输入内容的写操作（评论正文 / 标签）。 */
    const [draft, setDraft] = useState<{ kind: "comment" | "add-labels"; value: string } | null>(null);
    const [sending, setSending] = useState(false);

    useEffect(() => {
        let live = true;
        setLoading(true);
        setError(null);
        const work =
            kind === "issue"
                ? fetchIssue(deps.client, target.host, target.path, iid).then((next) => {
                      if (!live) return;
                      setIssue({ description: next.description, notes: next.notes });
                  })
                : (async () => {
                      // 先解析出项目 id：老实例不认 `%2F` 路径式 id。
                      const project = await deps.client.projectRef(target.host, target.path);
                      return Promise.all([
                          deps.client.api<Record<string, unknown>>(`projects/${project}/merge_requests/${iid}`, { host: target.host }),
                          fetchMergeRequestDetail(deps.client, target.host, target.path, iid),
                          fetchMergeRequestDiffs(deps.client, target.host, target.path, iid).catch(() => []),
                          fetchMergeRequestDiscussions(deps.client, target.host, target.path, iid).catch(() => []),
                      ]);
                  })().then(async ([raw, next, diffs, discussion]) => {
                      if (!live) return;
                      setMr(raw as unknown as MergeRequestRow);
                      setDetail(next);
                      setFiles(diffs);
                      setNotes(discussion.filter((note) => !note.system));
                      const pipelineId = (raw as { head_pipeline?: { id?: number } }).head_pipeline?.id;
                      if (pipelineId) {
                          const snapshot = await fetchPipeline(deps.client, target.host, target.path, pipelineId).catch(() => null);
                          if (live) setJobs((snapshot?.jobs ?? []).map((job) => ({ id: job.id, name: job.name, status: job.status })));
                      }
                  });

        void work
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path, kind, iid, refreshTick]);

    const failedJobs = useMemo(() => jobs.filter((job) => job.status === "failed").map((job) => job.name), [jobs]);
    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };
    /** 一条动作直接跑；`comment` / `add-labels` 先弹输入。 */
    const run = async (action: WriteAction) => {
        setSending(true);
        try {
            const request = { host: target.host, project: target.path, iid, scope: kind };
            await runWrite(deps.client, planWrite(action, request), request);
            deps.notify(t("dialog.sent"));
            setRefreshTick((tick) => tick + 1);
        } catch (reason) {
            deps.notify(reason instanceof Error ? reason.message : String(reason), reason);
        } finally {
            setSending(false);
            setDraft(null);
        }
    };

    const copyLink = (url: string | undefined) => {
        const fixed = rewriteWebUrl(url, publicHost(target.host, deps.store.getSettings().instances));
        if (!fixed) return;
        void navigator.clipboard?.writeText(fixed).then(() => deps.notify(t("common.copied")), () => deps.openExternal(fixed));
    };

    const title = kind === "issue" ? (issue ? undefined : t("mr.loading")) : (mr?.title ?? t("mr.loading"));
    const state = kind === "issue" ? "opened" : (mr?.state ?? "opened");

    const tabs: Array<{ id: Tab; label: string; badge?: number }> = [
        { id: "overview", label: t("dialog.tab.overview") },
        ...(kind === "mr"
            ? ([
                  { id: "changes" as Tab, label: t("dialog.tab.changes"), badge: files.length },
                  { id: "discussion" as Tab, label: t("dialog.tab.discussion"), badge: notes.length },
                  { id: "pipeline" as Tab, label: t("dialog.tab.pipeline"), badge: failedJobs.length || undefined },
              ] satisfies Array<{ id: Tab; label: string; badge?: number }>)
            : ([{ id: "discussion" as Tab, label: t("dialog.tab.discussion"), badge: issue?.notes.length }] satisfies Array<{ id: Tab; label: string; badge?: number }>)),
    ];

    return (
        <PluginDialog
            title={kind === "issue" ? `${target.path}#${iid}` : `${target.path}!${iid}`}
            onClose={onClose}
            wide
            footer={
                <div className="flex w-full flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => {
                            deps.store.openProject(`${target.host}:${target.path}`);
                            deps.openWorkbench();
                            onClose();
                        }}
                        className="rounded-md bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground hover:bg-primary/90"
                    >
                        {t("items.deepDive")}
                    </button>
                    <button
                        type="button"
                        onClick={() => copyLink(kind === "mr" ? mr?.web_url : undefined)}
                        className="rounded-md bg-muted px-2.5 py-1 text-[11.5px] text-foreground hover:bg-accent"
                    >
                        {t("common.copyLink")}
                    </button>
                    <button
                        type="button"
                        onClick={() => setRefreshTick((tick) => tick + 1)}
                        className="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        {t("view.refresh")}
                    </button>
                    <span className="flex-1" />
                    <button
                        type="button"
                        disabled={sending}
                        onClick={() => setDraft({ kind: "comment", value: "" })}
                        className="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                    >
                        {t("mr.action.comment")}
                    </button>
                    <button
                        type="button"
                        disabled={sending}
                        onClick={() => setDraft({ kind: "add-labels", value: (kind === "mr" ? (mr?.labels ?? []) : []).join(",") })}
                        className="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                    >
                        {t("dialog.addLabels")}
                    </button>
                    <button
                        type="button"
                        disabled={sending}
                        onClick={() => void run({ kind: state === "opened" ? "close" : "reopen" })}
                        className="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                    >
                        {state === "opened" ? t("mr.action.close") : t("mr.action.reopen")}
                    </button>
                    <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("common.close")}
                    </button>
                </div>
            }
        >
            <div className="flex min-h-0 flex-col gap-2">
                <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                        <p className="m-0 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="tabular-nums">{target.path}{kind === "issue" ? "#" : "!"}{iid}</span>
                            <span>{t(`mr.state.${state === "merged" ? "merged" : state === "closed" ? "closed" : "opened"}`)}</span>
                            {kind === "mr" && mr?.author?.username ? <span>@{mr.author.username}</span> : null}
                            {kind === "mr" && mr?.updated_at ? <span>{relativeTime(mr.updated_at, locale)}</span> : null}
                            {kind === "mr" && mr?.head_pipeline ? <StatusPill tone={pipelineTone(mr.head_pipeline.status)} label={t(`pipeline.status.${mr.head_pipeline.status}`)} /> : null}
                        </p>
                        <h3 className="m-0 mt-1 text-sm leading-snug font-semibold text-foreground">{kind === "issue" ? (issue ? t("issues.detail") : t("mr.loading")) : title}</h3>
                        {kind === "mr" && mr ? (
                            <p className="m-0 mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                <span>{mr.source_branch}</span>
                                <span aria-hidden="true">→</span>
                                <span>{mr.target_branch}</span>
                                {detail?.has_conflicts ? <span className="text-amber-600 dark:text-amber-400">{t("mr.conflicts")}</span> : null}
                            </p>
                        ) : null}
                    </div>
                </div>

                {/* AI 动作：按场景给，不用去网页里找。 */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {kind === "mr" ? (
                        <>
                            <button
                                type="button"
                                onClick={() => hand(reviewPrompt({ target, mr: { iid, title: mr?.title ?? "", source_branch: mr?.source_branch ?? "?", target_branch: mr?.target_branch ?? "?" }, pipeline: mr?.head_pipeline ? { id: mr.head_pipeline.id, status: mr.head_pipeline.status } : undefined }))}
                                className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                            >
                                {t("mr.action.review")}
                            </button>
                            <button
                                type="button"
                                onClick={() => hand(triagePrompt({ target, mr: { iid, title: mr?.title ?? "", source_branch: mr?.source_branch ?? "?", target_branch: mr?.target_branch ?? "?", head_pipeline: mr?.head_pipeline ?? null } }))}
                                className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                            >
                                {t("mr.action.triage")}
                            </button>
                            {failedJobs.length || mr?.head_pipeline?.status === "failed" ? (
                                <button
                                    type="button"
                                    onClick={() =>
                                        hand(
                                            fixPipelinePrompt({
                                                target,
                                                mr: { iid, title: mr?.title ?? "", source_branch: mr?.source_branch ?? "?", target_branch: mr?.target_branch ?? "?" },
                                                pipeline: { id: mr?.head_pipeline?.id ?? 0, status: mr?.head_pipeline?.status ?? "failed", ref: mr?.source_branch },
                                                failedJobs: failedJobs.map((name) => ({ name, status: "failed" })),
                                            }),
                                        )
                                    }
                                    className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-destructive hover:bg-accent"
                                >
                                    {t("mr.action.fixPipeline")}
                                </button>
                            ) : null}
                            {notes.length ? (
                                <button
                                    type="button"
                                    onClick={() => hand(replyPrompt({ target, item: { iid, title: mr?.title ?? "" }, kind: "mr", latest: notes.slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`) }))}
                                    className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                                >
                                    {t("items.action.draftReply")}
                                </button>
                            ) : null}
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={() => hand(issuePrompt({ target, issue: { iid, title: issue ? t("issues.detail") : "" }, description: issue?.description }))}
                                className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                            >
                                {t("items.action.analyzeIssue")}
                            </button>
                            {issue?.notes.length ? (
                                <button
                                    type="button"
                                    onClick={() => hand(replyPrompt({ target, item: { iid, title: t("issues.detail") }, kind: "issue", latest: issue.notes.slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`) }))}
                                    className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                                >
                                    {t("items.action.draftReply")}
                                </button>
                            ) : null}
                        </>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            deps.store.openProject(`${target.host}:${target.path}`);
                            deps.openWorkbench();
                            onClose();
                        }}
                        className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        {t("items.deepDive")}
                    </button>
                    <button
                        type="button"
                        onClick={() => copyLink(kind === "mr" ? mr?.web_url : undefined)}
                        className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        {t("common.copyLink")}
                    </button>
                </div>

                <div role="tablist" aria-label={t("dialog.tabs")} className="flex items-center gap-2 border-b border-border/40">
                    {tabs.map((entry) => (
                        <button
                            key={entry.id}
                            type="button"
                            role="tab"
                            aria-selected={tab === entry.id}
                            onClick={() => setTab(entry.id)}
                            className={`relative h-7 px-1 text-[11.5px] ${tab === entry.id ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                        >
                            {entry.label}
                            {entry.badge ? <span className="ml-1 text-[10px] text-muted-foreground">{entry.badge}</span> : null}
                            {tab === entry.id ? <span className="absolute inset-x-0 -bottom-px h-0.5 rounded bg-primary" /> : null}
                        </button>
                    ))}
                </div>

                <div className="min-h-0 max-h-[52vh] overflow-y-auto">
                    {error ? <p className="m-0 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</p> : null}
                    {loading ? <p className="m-0 text-[12px] text-muted-foreground">{t("mr.loading")}</p> : null}

                    {!loading && tab === "overview" ? (
                        <div className="flex flex-col gap-2">
                            <p className="m-0 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">
                                {(kind === "issue" ? issue?.description : detail?.description) || t("dialog.noDescription")}
                            </p>
                            {kind === "mr" && detail ? (
                                <p className="m-0 text-[11px] text-muted-foreground">
                                    {t("mr.approvalsCountShort", {
                                        approved: detail.approvals?.approved_by?.length ?? 0,
                                        required: detail.approvals?.approvals_required ?? 0,
                                    })}
                                    {detail.user_notes_count !== undefined ? ` · ${t("dialog.noteCount", { count: detail.user_notes_count })}` : ""}
                                </p>
                            ) : null}
                        </div>
                    ) : null}

                    {!loading && tab === "changes" ? (
                        files.length ? (
                            <div className="flex flex-col gap-2">
                                {files.map((file) => (
                                    <div key={`${file.old_path}-${file.new_path}`} className="rounded-lg border border-border/40 bg-card/40">
                                        <p className="m-0 flex items-center gap-1.5 border-b border-border/40 px-2 py-1 font-mono text-[10.5px] text-muted-foreground">
                                            <span className="min-w-0 flex-1 truncate" title={file.new_path}>{file.new_path}</span>
                                            <span className="shrink-0 text-emerald-600 dark:text-emerald-400">+{count(file.diff, "+")}</span>
                                            <span className="shrink-0 text-red-600 dark:text-red-400">−{count(file.diff, "-")}</span>
                                        </p>
                                        <pre className="m-0 max-h-40 overflow-auto px-2 py-1 font-mono text-[10.5px] leading-relaxed text-foreground/80">{file.diff.slice(0, 4000)}</pre>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{t("mr.noChanges")}</p>
                        )
                    ) : null}

                    {!loading && tab === "discussion" ? (
                        (kind === "issue" ? (issue?.notes ?? []) : notes).length ? (
                            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                {(kind === "issue" ? (issue?.notes ?? []) : notes).map((note) => (
                                    <li key={note.id} className="rounded-lg border border-border/40 bg-card/40 px-2 py-1.5">
                                        <p className="m-0 text-[10px] text-muted-foreground">
                                            @{note.author?.username ?? "?"}
                                            {note.created_at ? ` · ${relativeTime(note.created_at, locale)}` : ""}
                                        </p>
                                        <p className="m-0 mt-0.5 text-[12px] whitespace-pre-wrap text-foreground/85">{note.body ?? ""}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{t("mr.noComments")}</p>
                        )
                    ) : null}

                    {!loading && tab === "pipeline" ? (
                        jobs.length ? (
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {jobs.map((job) => (
                                    <li key={job.id} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[11.5px]">
                                        <span className={`size-2 shrink-0 rounded-full ${job.status === "failed" ? "bg-red-500" : job.status === "success" ? "bg-emerald-500" : "bg-amber-500"}`} />
                                        <span className="min-w-0 flex-1 truncate text-foreground/85">{job.name}</span>
                                        <span className="shrink-0 text-[10px] text-muted-foreground">{t(`pipeline.status.${job.status}`) || job.status}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{t("dialog.noPipeline")}</p>
                        )
                    ) : null}
                </div>
            </div>
            {draft ? (
                <PluginDialog
                    title={draft.kind === "comment" ? t("mr.action.comment") : t("dialog.addLabels")}
                    onClose={() => setDraft(null)}
                    footer={
                        <>
                            <button type="button" onClick={() => setDraft(null)} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent">
                                {t("common.cancel")}
                            </button>
                            <button
                                type="button"
                                disabled={sending || (draft.kind === "comment" ? !draft.value.trim() : !draft.value.trim())}
                                onClick={() =>
                                    void run(
                                        draft.kind === "comment"
                                            ? { kind: "comment", body: draft.value.trim() }
                                            : { kind: "add-labels", labels: draft.value.trim() },
                                    )
                                }
                                className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                                {t("dialog.send")}
                            </button>
                        </>
                    }
                >
                    {draft.kind === "comment" ? (
                        <textarea
                            value={draft.value}
                            onChange={(event) => setDraft({ kind: "comment", value: event.target.value })}
                            rows={5}
                            placeholder={t("dialog.commentPlaceholder")}
                            className="w-full resize-y rounded-lg border border-border/50 bg-background/70 p-2 text-[12.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    ) : (
                        <div className="flex flex-col gap-1">
                            <input
                                value={draft.value}
                                onChange={(event) => setDraft({ kind: "add-labels", value: event.target.value })}
                                placeholder={t("dialog.labelsPlaceholder")}
                                className="h-8 w-full rounded-lg border border-border/50 bg-background/70 px-2 text-[12.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                            <p className="m-0 text-[11px] text-muted-foreground">{t("dialog.labelsHint")}</p>
                        </div>
                    )}
                </PluginDialog>
            ) : null}
        </PluginDialog>
    );
}

function count(diff: string, sign: "+" | "-"): number {
    return diff.split("\n").filter((line) => line.startsWith(sign) && !line.startsWith(sign + sign + sign)).length;
}
