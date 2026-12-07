import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { fetchIssue } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import {
    type DiscussionNote,
    type FileDiff,
    type MergeRequestDetail,
    fetchMergeRequestDetail,
    fetchMergeRequestDiscussions,
    fetchMergeRequestDiffs,
    fetchPipeline,
} from "../../../domain/merge-requests";
import { fixPipelinePrompt, issuePrompt, replyPrompt, reviewPrompt, triagePrompt } from "../../../domain/handoff-prompts";
import { type WorkItem, itemFromMr } from "../../../domain/work-item";
import { type WriteAction, planWrite, runWrite } from "../../../domain/write-actions";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { EmptyState } from "../../../shared/components/empty-state";
import { DetailSkeleton } from "../../../shared/components/column-skeletons";
import { ItemKindIcon } from "../../../shared/components/item-kind-icon";
import { SectionHeading } from "../../../shared/components/section-heading";
import { StatusPill } from "../../../shared/components/status-pill";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 选中条目的详情栏 —— 与 GitHub 插件的 DetailPane 同一布局：
 * 头部（图标 / 标题 / 元信息 / 刷新·打开·关闭）→ 动作行（AI 场景按钮 + 写操作菜单）→ 滚动正文。
 */
export function DetailPane({
    deps,
    item,
    onClose,
}: {
    deps: WorkbenchDeps;
    item: WorkItem;
    onClose: () => void;
}): ReactElement {
    const { t, locale } = useTranslation();
    const [detail, setDetail] = useState<MergeRequestDetail | null>(null);
    const [issue, setIssue] = useState<{ description?: string | null; notes: Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string }> } | null>(null);
    const [files, setFiles] = useState<FileDiff[]>([]);
    const [notes, setNotes] = useState<DiscussionNote[]>([]);
    const [jobs, setJobs] = useState<Array<{ id: number; name: string; status: string }>>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [tick, setTick] = useState(0);
    const [busy, setBusy] = useState(false);
    const [writeOpen, setWriteOpen] = useState(false);
    const [draft, setDraft] = useState<{ kind: "comment" | "add-labels"; value: string } | null>(null);

    const target: RemoteTarget = useMemo(() => ({ host: item.host, path: item.repo }), [item.host, item.repo]);

    useEffect(() => {
        let live = true;
        setLoading(true);
        setError(null);
        const run = async () => {
            if (item.kind === "issue") {
                const next = await fetchIssue(deps.client, target.host, target.path, item.number);
                if (!live) return;
                setIssue({ description: next.description, notes: next.notes });
                setNotes([]);
                setFiles([]);
                return;
            }
            const project = await deps.client.projectRef(target.host, target.path);
            const [raw, nextDetail, diffs, discussion] = await Promise.all([
                deps.client.api<Record<string, unknown>>(`projects/${project}/merge_requests/${item.number}`, { host: target.host }),
                fetchMergeRequestDetail(deps.client, target.host, target.path, item.number),
                fetchMergeRequestDiffs(deps.client, target.host, target.path, item.number).catch(() => []),
                fetchMergeRequestDiscussions(deps.client, target.host, target.path, item.number).catch(() => []),
            ]);
            if (!live) return;
            setDetail(nextDetail);
            setFiles(diffs);
            setNotes(discussion.filter((note) => !note.system));
            const pipelineId = (raw as { head_pipeline?: { id?: number } }).head_pipeline?.id;
            if (pipelineId) {
                const snapshot = await fetchPipeline(deps.client, target.host, target.path, pipelineId).catch(() => null);
                if (live) setJobs((snapshot?.jobs ?? []).map((job) => ({ id: job.id, name: job.name, status: job.status })));
            }
            void itemFromMr;
        };
        void run()
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path, item.kind, item.number, tick]);

    const failedJobs = jobs.filter((job) => job.status === "failed").map((job) => job.name);
    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };
    const copyLink = () => {
        const url = rewriteWebUrl(item.url, publicHost(item.host, deps.store.getSettings().instances));
        if (!url) return;
        void navigator.clipboard?.writeText(url).then(() => deps.notify(t("common.copied")), () => deps.openExternal(url));
    };

    const run = async (action: WriteAction) => {
        setBusy(true);
        try {
            const request = { host: target.host, project: target.path, iid: item.number, scope: item.kind };
            await runWrite(deps.client, planWrite(action, request), request);
            deps.notify(t("dialog.sent"));
            setTick((value) => value + 1);
        } catch (reason) {
            deps.notify(reason instanceof Error ? reason.message : String(reason), reason);
        } finally {
            setBusy(false);
            setDraft(null);
            setWriteOpen(false);
        }
    };

    const aiActions: Array<{ key: string; label: string; prompt: string; primary?: boolean }> = [];
    if (item.kind === "mr") {
        const mr = { iid: item.number, title: item.title, source_branch: item.sourceBranch ?? "?", target_branch: item.targetBranch ?? "?" };
        aiActions.push({ key: "review", label: t("mr.action.review"), prompt: reviewPrompt({ target, mr, pipeline: item.ci ? { id: 0, status: item.ci } : undefined }), primary: true });
        aiActions.push({ key: "triage", label: t("mr.action.triage"), prompt: triagePrompt({ target, mr: { ...mr, head_pipeline: item.ci ? { id: 0, status: item.ci } : null } }) });
        if (failedJobs.length || item.ci === "failed") {
            aiActions.push({
                key: "fix",
                label: t("mr.action.fixPipeline"),
                prompt: fixPipelinePrompt({ target, mr, pipeline: { id: 0, status: item.ci ?? "failed", ref: item.sourceBranch }, failedJobs: failedJobs.map((name) => ({ name, status: "failed" })) }),
            });
        }
    } else {
        aiActions.push({ key: "analyze", label: t("items.action.analyzeIssue"), prompt: issuePrompt({ target, issue: { iid: item.number, title: item.title }, description: issue?.description }), primary: true });
    }
    if (notes.length || (item.kind === "issue" && issue?.notes.length)) {
        aiActions.push({
            key: "reply",
            label: t("items.action.draftReply"),
            prompt: replyPrompt({ target, item: { iid: item.number, title: item.title }, kind: item.kind, latest: (item.kind === "issue" ? (issue?.notes ?? []) : notes).slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`) }),
        });
    }

    return (
        <aside aria-label={t("view.detail")} className="flex h-full min-h-0 flex-col">
            <header className="flex items-start gap-2 px-5 pt-5 pb-3">
                <span className="pt-0.5">
                    <ItemKindIcon kind={item.kind} state={item.state} />
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="m-0 mb-1.5 text-[15px] leading-snug font-semibold">{item.title}</h2>
                    <p className="m-0 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="tabular-nums">
                            {item.repo}
                            {item.kind === "mr" ? `!${item.number}` : `#${item.number}`}
                        </span>
                        <span>· {t(`mr.state.${item.state === "open" ? "opened" : item.state}`)}</span>
                        {item.author ? <span>· @{item.author}</span> : null}
                        {item.updatedAt ? <span>· {relativeTime(item.updatedAt, locale)}</span> : null}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                    <Button variant="ghost" size="icon-sm" aria-label={t("detail.refresh")} onClick={() => setTick((value) => value + 1)} disabled={loading}>
                        <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-4 ${loading ? "animate-spin" : ""}`} />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t("common.copyLink")} onClick={copyLink}>
                        <span aria-hidden="true" className="icon-[solar--link-linear] size-4" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t("common.close")} onClick={onClose}>
                        <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                    </Button>
                </div>
            </header>

            <div className="flex flex-wrap items-center gap-1.5 px-5 pb-3">
                {aiActions.map((action, index) => (
                    <Button key={action.key} size="sm" variant={index === 0 ? "primary" : "secondary"} disabled={busy} onClick={() => hand(action.prompt)}>
                        <span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] size-3.5" />
                        {action.label}
                    </Button>
                ))}
                <div className="relative">
                    <Button size="sm" variant="ghost" onClick={() => setWriteOpen((value) => !value)} disabled={busy}>
                        {t("write.menu")}
                    </Button>
                    {writeOpen ? (
                        <div role="menu" className="absolute left-0 z-30 mt-1 flex w-44 flex-col gap-0.5 rounded-xl border border-border/60 bg-popover/95 p-1 shadow-xl backdrop-blur-xl">
                            <MenuItem label={t("mr.action.comment")} onClick={() => setDraft({ kind: "comment", value: "" })} />
                            <MenuItem label={t("dialog.addLabels")} onClick={() => setDraft({ kind: "add-labels", value: item.labels.map((label) => label.name).join(",") })} />
                            <MenuItem label={item.state === "open" ? t("mr.action.close") : t("mr.action.reopen")} onClick={() => void run({ kind: item.state === "open" ? "close" : "reopen" })} />
                        </div>
                    ) : null}
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8">
                {loading && !detail && !issue ? (
                    <DetailSkeleton />
                ) : error ? (
                    <p className="m-0 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>
                ) : (
                    <div className="flex flex-col gap-1">
                        <SectionHeading title={t("dialog.tab.overview")} />
                        <p className="m-0 px-2 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">
                            {(item.kind === "issue" ? issue?.description : detail?.description) || t("dialog.noDescription")}
                        </p>

                        {item.kind === "mr" && jobs.length ? (
                            <>
                                <SectionHeading title={t("dialog.tab.pipeline")} count={jobs.length} />
                                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                    {jobs.map((job) => (
                                        <li key={job.id} className="flex items-center gap-2 px-2 py-0.5 text-[11.5px]">
                                            <StatusPill tone={job.status === "failed" ? "failed" : job.status === "success" ? "ok" : "neutral"} label={job.name} />
                                        </li>
                                    ))}
                                </ul>
                            </>
                        ) : null}

                        {(item.kind === "issue" ? (issue?.notes ?? []) : notes).length ? (
                            <>
                                <SectionHeading title={t("dialog.tab.discussion")} count={(item.kind === "issue" ? (issue?.notes ?? []) : notes).length} />
                                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                    {(item.kind === "issue" ? (issue?.notes ?? []) : notes).map((note) => (
                                        <li key={note.id} className="rounded-lg border border-border/40 bg-card/40 px-2 py-1.5">
                                            <p className="m-0 text-[10px] text-muted-foreground">
                                                @{note.author?.username ?? "?"}
                                                {note.created_at ? ` · ${relativeTime(note.created_at, locale)}` : ""}
                                            </p>
                                            <p className="m-0 mt-0.5 text-[12px] whitespace-pre-wrap text-foreground/85">{note.body ?? ""}</p>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        ) : null}

                        {files.length ? (
                            <>
                                <SectionHeading title={t("dialog.tab.changes")} count={files.length} />
                                <div className="flex flex-col gap-1.5">
                                    {files.map((file) => (
                                        <div key={`${file.old_path}-${file.new_path}`} className="rounded-lg border border-border/40 bg-card/40">
                                            <p className="m-0 flex items-center gap-1.5 border-b border-border/40 px-2 py-1 font-mono text-[10.5px] text-muted-foreground">
                                                <span className="min-w-0 flex-1 truncate" title={file.new_path}>
                                                    {file.new_path}
                                                </span>
                                            </p>
                                            <pre className="m-0 max-h-40 overflow-auto px-2 py-1 font-mono text-[10.5px] leading-relaxed text-foreground/80">{file.diff.slice(0, 3000)}</pre>
                                        </div>
                                    ))}
                                </div>
                            </>
                        ) : null}
                    </div>
                )}
            </div>

            {draft ? (
                <div className="border-t border-border/40 px-4 py-2">
                    {draft.kind === "comment" ? (
                        <textarea
                            value={draft.value}
                            onChange={(event) => setDraft({ kind: "comment", value: event.target.value })}
                            rows={4}
                            placeholder={t("dialog.commentPlaceholder")}
                            className="w-full resize-y rounded-lg border border-border/50 bg-background/70 p-2 text-[12.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    ) : (
                        <input
                            value={draft.value}
                            onChange={(event) => setDraft({ kind: "add-labels", value: event.target.value })}
                            placeholder={t("dialog.labelsPlaceholder")}
                            className="h-8 w-full rounded-lg border border-border/50 bg-background/70 px-2 text-[12.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    )}
                    <div className="mt-1.5 flex items-center gap-1.5">
                        <Button size="sm" variant="primary" disabled={busy || !draft.value.trim()} onClick={() => void run(draft.kind === "comment" ? { kind: "comment", body: draft.value.trim() } : { kind: "add-labels", labels: draft.value.trim() })}>
                            {t("dialog.send")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                            {t("common.cancel")}
                        </Button>
                    </div>
                </div>
            ) : null}

            {!detail && item.kind === "mr" && !loading && !error ? <EmptyState title={t("mr.loadFailed", { message: "" })} /> : null}
        </aside>
    );
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button type="button" role="menuitem" onClick={onClick} className="rounded-md px-2 py-1 text-left text-[11.5px] text-foreground hover:bg-accent">
            {label}
        </button>
    );
}
