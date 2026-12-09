import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button, Dialog, DialogClose, DialogContent, DialogTitle, cn } from "@astravia-org/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { fetchIssue } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import { type DiscussionNote, type FileDiff, type MergeRequestDetail, fetchMergeRequestDetail, fetchMergeRequestDiscussions, fetchMergeRequestDiffs, fetchPipeline } from "../../../domain/merge-requests";
import { issuePrompt, replyPrompt, reviewPrompt, triagePrompt, fixPipelinePrompt } from "../../../domain/handoff-prompts";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type WorkItem } from "../../../domain/work-item";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { ItemKindIcon, LabelChip } from "../../../shared/components/item-kind-icon";
import { PLUGIN_SCOPE_PROPS } from "../../../shared/state/plugin-scope";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 条目详情弹窗。
 *
 * 用宿主的 `Dialog`（与 GitHub 插件的弹窗同一个外壳）：遮罩、焦点陷阱、Esc 都由宿主提供，
 * 背景因此是那层模糊而不是插件的半透明黑。尺寸固定 `min(64rem, 100vw-4rem)` × `min(82vh, 760px)`，
 * 与 GitHub 插件一致。
 *
 * 结构：头部（图标 / 标题 / 编号·状态·作者 / **分支流向**）→ 左内容（说明 · 讨论 · 变更）
 * → 右信息（标签 · 流水线）→ 页脚（AI 动作 / 刷新 / 在 GitLab 打开 / 在工作台打开）。
 * 弹窗里不再摆「详情 / 变更 / 批准」这类计数——它们在 GitLab 网页里是导航，不是结论。
 */
export function ItemPreviewDialog({ deps, item, onClose }: { deps: WorkbenchDeps; item: WorkItem; onClose: () => void }): ReactElement {
    const { t, locale } = useTranslation();
    const [detail, setDetail] = useState<MergeRequestDetail | null>(null);
    const [issue, setIssue] = useState<{ description?: string | null; notes: Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string }> } | null>(null);
    const [notes, setNotes] = useState<DiscussionNote[]>([]);
    const [files, setFiles] = useState<FileDiff[]>([]);
    const [jobs, setJobs] = useState<Array<{ id: number; name: string; status: string }>>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [tick, setTick] = useState(0);

    const target: RemoteTarget = useMemo(() => ({ host: item.host, path: item.repo }), [item.host, item.repo]);
    const webUrl = rewriteWebUrl(item.url, publicHost(item.host, deps.store.getSettings().instances));
    const marker = item.kind === "mr" ? `!${item.number}` : `#${item.number}`;

    useEffect(() => {
        let live = true;
        setLoading(true);
        setError(null);
        const load = async () => {
            if (item.kind === "issue") {
                const next = await fetchIssue(deps.client, target.host, target.path, item.number);
                if (!live) return;
                setIssue({ description: next.description, notes: next.notes });
                return;
            }
            const project = await deps.client.projectRef(target.host, target.path);
            const [raw, nextDetail, diffs, discussion] = await Promise.all([
                deps.client.api<Record<string, unknown>>(`projects/${project}/merge_requests/${item.number}`, { host: target.host }).catch(() => null),
                fetchMergeRequestDetail(deps.client, target.host, target.path, item.number).catch(() => null),
                fetchMergeRequestDiffs(deps.client, target.host, target.path, item.number).catch(() => []),
                fetchMergeRequestDiscussions(deps.client, target.host, target.path, item.number).catch(() => []),
            ]);
            if (!live) return;
            setDetail(nextDetail);
            setFiles(diffs);
            setNotes(discussion.filter((note) => !note.system));
            const pipelineId = (raw as { head_pipeline?: { id?: number } } | null)?.head_pipeline?.id;
            if (pipelineId) {
                const snapshot = await fetchPipeline(deps.client, target.host, target.path, pipelineId).catch(() => null);
                if (live) setJobs((snapshot?.jobs ?? []).map((job) => ({ id: job.id, name: job.name, status: job.status })));
            }
        };
        void load()
            .catch((reason: unknown) => live && setError(reason))
            .finally(() => live && setLoading(false));
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path, item.kind, item.number, tick]);

    const failedJobs = jobs.filter((job) => job.status === "failed").map((job) => job.name);
    const discussion = item.kind === "issue" ? (issue?.notes ?? []) : notes;
    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    const mr = { iid: item.number, title: item.title, source_branch: item.sourceBranch ?? "?", target_branch: item.targetBranch ?? "?" };

    // 页脚只放「读完这一条之后能做的事」，与 GitHub 插件同一顺序。
    const actions: Array<{ key: string; label: string; onClick: () => void; primary?: boolean }> = [];
    if (item.kind === "mr") {
        actions.push({ key: "review", label: t("mr.action.review"), primary: true, onClick: () => hand(reviewPrompt({ target, mr, pipeline: item.ci ? { id: 0, status: item.ci } : undefined })) });
        actions.push({ key: "triage", label: t("mr.action.triage"), onClick: () => hand(triagePrompt({ target, mr: { ...mr, head_pipeline: item.ci ? { id: 0, status: item.ci } : null } })) });
        if (failedJobs.length || item.ci === "failed") {
            actions.push({
                key: "fix",
                label: t("mr.action.fixPipeline"),
                onClick: () => hand(fixPipelinePrompt({ target, mr, pipeline: { id: 0, status: item.ci ?? "failed", ref: item.sourceBranch }, failedJobs: failedJobs.map((name) => ({ name, status: "failed" })) })),
            });
        }
    } else {
        actions.push({
            key: "analyze",
            label: t("items.action.analyzeIssue"),
            primary: true,
            onClick: () => hand(issuePrompt({ target, issue: { iid: item.number, title: item.title }, description: issue?.description })),
        });
    }
    if (discussion.length) {
        actions.push({
            key: "reply",
            label: t("items.action.draftReply"),
            onClick: () =>
                hand(
                    replyPrompt({
                        target,
                        item: { iid: item.number, title: item.title },
                        kind: item.kind,
                        latest: discussion.slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`),
                    }),
                ),
        });
    }

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <DialogContent
                showCloseButton={false}
                aria-describedby={undefined}
                style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 0,
                    padding: 0,
                    overflow: "hidden",
                    width: "100%",
                    maxWidth: "min(64rem, calc(100vw - 4rem))",
                    height: "min(82vh, 760px)",
                }}
            >
                <div {...PLUGIN_SCOPE_PROPS} style={{ display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0, minWidth: 0 }}>
                    <header className="flex shrink-0 items-start gap-3 px-6 pt-5 pb-4">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                            <ItemKindIcon kind={item.kind} state={item.state} />
                        </span>
                        <div className="min-w-0 flex-1 pr-8">
                            <DialogTitle className="text-[15px] leading-snug font-semibold">
                                {item.title}
                                <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{marker}</span>
                            </DialogTitle>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                                <span className="truncate">{item.repo}</span>
                                <span>{t(`mr.state.${item.state === "open" ? "opened" : item.state}`)}</span>
                                {item.author ? <span>@{item.author}</span> : null}
                                {item.updatedAt ? <span>{relativeTime(item.updatedAt, locale)}</span> : null}
                                {item.ci ? (
                                    <span className={cn("rounded-full px-1.5 py-px text-[10px]", pipelineTone(item.ci) === "ok" ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" : "bg-red-500/12 text-red-600 dark:text-red-400")}>
                                        {t(`pipeline.status.${item.ci}`)}
                                    </span>
                                ) : null}
                            </div>
                            {/* 分支流向：GitLab 就放在标题下面，不在右栏。 */}
                            {item.sourceBranch && item.targetBranch ? (
                                <p className="m-0 mt-1.5 flex flex-wrap items-center gap-1 font-mono text-[11px] text-muted-foreground">
                                    <span className="rounded bg-muted px-1 py-px text-foreground">{item.sourceBranch}</span>
                                    <span aria-hidden="true">→</span>
                                    <span className="rounded bg-muted px-1 py-px">{item.targetBranch}</span>
                                </p>
                            ) : null}
                        </div>
                        <DialogClose asChild>
                            <Button variant="ghost" size="icon-sm" className="absolute top-4 right-4" aria-label={t("common.close")} title={t("common.close")}>
                                <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                            </Button>
                        </DialogClose>
                    </header>

                    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
                        {error ? <p className="m-0 rounded-xl bg-destructive/10 px-3 py-2 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</p> : null}
                        {loading && !detail && !issue ? <InboxSkeleton rows={5} /> : null}

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_11rem]">
                            <div className="flex min-w-0 flex-col gap-4">
                                <section aria-label={t("dialog.tab.overview")}>
                                    <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.tab.overview")}</h4>
                                    <p className="m-0 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">
                                        {(item.kind === "issue" ? issue?.description : detail?.description) || t("dialog.noDescription")}
                                    </p>
                                </section>

                                {discussion.length ? (
                                    <section aria-label={t("dialog.tab.discussion")}>
                                        <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                            {t("dialog.tab.discussion")} · {discussion.length}
                                        </h4>
                                        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                            {discussion.map((note) => (
                                                <li key={note.id} className="rounded-xl bg-muted/40 px-2.5 py-1.5">
                                                    <p className="m-0 text-[10px] text-muted-foreground">
                                                        @{note.author?.username ?? "?"}
                                                        {note.created_at ? ` · ${relativeTime(note.created_at, locale)}` : ""}
                                                    </p>
                                                    <p className="m-0 mt-0.5 text-[12px] whitespace-pre-wrap text-foreground/85">{(note.body ?? "").slice(0, 800)}</p>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                ) : null}

                                {files.length ? (
                                    <section aria-label={t("dialog.tab.changes")}>
                                        <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                            {t("dialog.tab.changes")} · {files.length}
                                        </h4>
                                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-[10.5px] text-muted-foreground">
                                            {files.slice(0, 40).map((file) => (
                                                <li key={`${file.old_path}-${file.new_path}`} className="truncate" title={file.new_path}>
                                                    {file.new_path}
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                ) : null}
                            </div>

                            <aside aria-label={t("preview.meta")} className="flex min-w-0 flex-col gap-3">
                                {item.labels.length ? (
                                    <section>
                                        <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.addLabels")}</h4>
                                        <p className="m-0 flex flex-wrap gap-1">
                                            {item.labels.slice(0, 6).map((label) => (
                                                <LabelChip key={label.name} label={label} />
                                            ))}
                                        </p>
                                    </section>
                                ) : null}
                                {jobs.length ? (
                                    <section>
                                        <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.tab.pipeline")}</h4>
                                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[11px]">
                                            {jobs.slice(0, 12).map((job) => (
                                                <li key={job.id} className="flex items-center gap-1.5">
                                                    <span
                                                        aria-hidden="true"
                                                        className={cn(
                                                            "size-1.5 shrink-0 rounded-full",
                                                            job.status === "failed" ? "bg-red-500" : job.status === "success" ? "bg-emerald-500" : "bg-amber-500",
                                                        )}
                                                    />
                                                    <span className="min-w-0 truncate text-muted-foreground" title={job.name}>
                                                        {job.name}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                ) : null}
                            </aside>
                        </div>
                    </div>

                    <footer className="flex shrink-0 flex-wrap items-center gap-2 bg-muted/40 px-6 py-3">
                        {actions.map((action) => (
                            <Button key={action.key} size="sm" variant={action.primary ? "primary" : "secondary"} title={action.label} onClick={action.onClick}>
                                <span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] size-3.5" />
                                {action.label}
                            </Button>
                        ))}
                        <div className="ml-auto flex items-center gap-1.5">
                            <Button size="sm" variant="ghost" aria-label={t("view.refresh")} title={t("view.refresh")} onClick={() => setTick((value) => value + 1)} disabled={loading}>
                                <span aria-hidden="true" className={cn("icon-[solar--refresh-linear] size-3.5", loading && "animate-spin")} />
                            </Button>
                            {webUrl ? (
                                <Button size="sm" variant="ghost" title={t("common.openInGitlab")} onClick={() => deps.openExternal(webUrl)}>
                                    {t("common.openInGitlab")}
                                </Button>
                            ) : null}
                            <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                    deps.store.openProject(`${item.host}:${item.repo}`);
                                    deps.openWorkbench();
                                    onClose();
                                }}
                            >
                                {t("preview.openInWorkbench")}
                            </Button>
                        </div>
                    </footer>
                </div>
            </DialogContent>
        </Dialog>
    );
}
