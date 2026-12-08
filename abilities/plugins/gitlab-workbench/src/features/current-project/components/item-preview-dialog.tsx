import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { fetchIssue } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import { type DiscussionNote, type FileDiff, type MergeRequestDetail, fetchMergeRequestDetail, fetchMergeRequestDiscussions, fetchMergeRequestDiffs, fetchPipeline } from "../../../domain/merge-requests";
import { issuePrompt, replyPrompt, reviewPrompt, triagePrompt } from "../../../domain/handoff-prompts";
import type { WorkItem } from "../../../domain/work-item";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import { ItemKindIcon, LabelChip } from "../../../shared/components/item-kind-icon";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 条目预览弹窗（整个窗口居中）。
 *
 * 版式与 GitHub 插件的同类面板一致：头部一行说清「哪一条、什么状态」，中间左内容右信息，
 * 页脚固定一行动作。分块只用底色区分、去掉描边——线条越多越像表单，配色全部走宿主 token。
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
    const stateLabel = t(`mr.state.${item.state === "open" ? "opened" : item.state}`);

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
    const stats = [
        { key: "files", label: t("dialog.tab.changes"), value: files.length },
        { key: "comments", label: t("dialog.tab.discussion"), value: discussion.length },
        { key: "approvals", label: t("mr.approvals"), value: detail?.approvals?.approved_by?.length ?? 0 },
    ];

    return (
        <PluginDialog
            title={t(item.kind === "mr" ? "preview.title.mr" : "preview.title.issue")}
            onClose={onClose}
            wide
            contained={false}
            footer={
                <div className="flex w-full flex-wrap items-center gap-1.5">
                    <Button
                        size="sm"
                        variant="primary"
                        title={item.kind === "mr" ? t("mr.action.review") : t("items.action.analyzeIssue")}
                        onClick={() =>
                            hand(
                                item.kind === "mr"
                                    ? reviewPrompt({ target, mr, pipeline: item.ci ? { id: 0, status: item.ci } : undefined })
                                    : issuePrompt({ target, issue: { iid: item.number, title: item.title }, description: issue?.description }),
                            )
                        }
                    >
                        <span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] size-3.5" />
                        {item.kind === "mr" ? t("mr.action.review") : t("items.action.analyzeIssue")}
                    </Button>
                    {item.kind === "mr" ? (
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => hand(triagePrompt({ target, mr: { ...mr, head_pipeline: item.ci ? { id: 0, status: item.ci } : null } }))}
                        >
                            {t("mr.action.triage")}
                        </Button>
                    ) : null}
                    {discussion.length ? (
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                                hand(
                                    replyPrompt({
                                        target,
                                        item: { iid: item.number, title: item.title },
                                        kind: item.kind,
                                        latest: discussion.slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`),
                                    }),
                                )
                            }
                        >
                            {t("items.action.draftReply")}
                        </Button>
                    ) : null}
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" title={t("view.refresh")} onClick={() => setTick((value) => value + 1)} disabled={loading}>
                        <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                    </Button>
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            deps.store.openProject(`${item.host}:${item.repo}`);
                            deps.openWorkbench();
                            onClose();
                        }}
                    >
                        {t("preview.openInWorkbench")}
                    </Button>
                    {webUrl ? (
                        <Button size="sm" variant="ghost" title={t("common.openInGitlab")} onClick={() => deps.openExternal(webUrl)}>
                            {t("common.openInGitlab")}
                        </Button>
                    ) : null}
                </div>
            }
        >
            <div className="flex h-[min(72vh,640px)] min-h-0 flex-col gap-3">
                {/* 头部：一条信息带，不画分隔线 */}
                <header className="flex shrink-0 items-start gap-2.5">
                    <span className="pt-0.5">
                        <ItemKindIcon kind={item.kind} state={item.state} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="m-0 text-[14px] leading-snug font-semibold">
                            {item.title}
                            <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{marker}</span>
                        </p>
                        <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                            <span className="truncate">{item.repo}</span>
                            <span>{stateLabel}</span>
                            {item.author ? <span>@{item.author}</span> : null}
                            {item.updatedAt ? <span>{relativeTime(item.updatedAt, locale)}</span> : null}
                        </p>
                    </div>
                </header>

                {error ? <p className="m-0 rounded-xl bg-destructive/10 px-3 py-2 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</p> : null}

                {/* 主体：左内容右信息，两栏都靠底色分块 */}
                <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden md:grid-cols-[minmax(0,1fr)_13rem]">
                    <div className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
                        {loading && !detail && !issue ? <InboxSkeleton rows={5} /> : null}

                        <section aria-label={t("dialog.tab.overview")} className="rounded-2xl bg-muted/40 px-3.5 py-3">
                            <h4 className="m-0 mb-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.tab.overview")}</h4>
                            <p className="m-0 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">
                                {(item.kind === "issue" ? issue?.description : detail?.description) || t("dialog.noDescription")}
                            </p>
                        </section>

                        {discussion.length ? (
                            <section aria-label={t("dialog.tab.discussion")} className="rounded-2xl bg-muted/40 px-3.5 py-3">
                                <h4 className="m-0 mb-1.5 flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                    {t("dialog.tab.discussion")}
                                    <span className="font-normal normal-case">· {discussion.length}</span>
                                </h4>
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                    {discussion.map((note) => (
                                        <li key={note.id} className="rounded-xl bg-background/50 px-2.5 py-1.5">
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
                            <section aria-label={t("dialog.tab.changes")} className="rounded-2xl bg-muted/40 px-3.5 py-3">
                                <h4 className="m-0 mb-1.5 flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                    {t("dialog.tab.changes")}
                                    <span className="font-normal normal-case">· {files.length}</span>
                                </h4>
                                <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-[10.5px] text-muted-foreground">
                                    {files.slice(0, 40).map((file) => (
                                        <li key={`${file.old_path}-${file.new_path}`} className="flex items-center gap-1.5">
                                            <span className="min-w-0 flex-1 truncate" title={file.new_path}>
                                                {file.new_path}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                    </div>

                    <aside aria-label={t("preview.meta")} className="flex min-h-0 flex-col gap-2.5 overflow-y-auto">
                        <section className="rounded-2xl bg-muted/40 px-3 py-2.5">
                            <h4 className="m-0 mb-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("preview.meta")}</h4>
                            <dl className="m-0 flex flex-col gap-1 text-[11.5px]">
                                {stats.map((stat) => (
                                    <div key={stat.key} className="flex items-center gap-2">
                                        <dt className="text-muted-foreground">{stat.label}</dt>
                                        <dd className="m-0 ml-auto tabular-nums text-foreground">{stat.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        </section>

                        {item.labels.length ? (
                            <section className="rounded-2xl bg-muted/40 px-3 py-2.5">
                                <h4 className="m-0 mb-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.addLabels")}</h4>
                                <p className="m-0 flex flex-wrap gap-1">
                                    {item.labels.slice(0, 6).map((label) => (
                                        <LabelChip key={label.name} label={label} />
                                    ))}
                                </p>
                            </section>
                        ) : null}

                        {failedJobs.length ? (
                            <section className="rounded-2xl bg-red-500/8 px-3 py-2.5">
                                <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("dialog.tab.pipeline")}</h4>
                                <p className="m-0 text-[11px] text-red-600 dark:text-red-400">{failedJobs.join(", ")}</p>
                            </section>
                        ) : null}

                        {item.sourceBranch && item.targetBranch ? (
                            <section className="rounded-2xl bg-muted/40 px-3 py-2.5 font-mono text-[10.5px] text-muted-foreground">
                                <p className="m-0 truncate" title={item.sourceBranch}>
                                    {item.sourceBranch}
                                </p>
                                <p className="m-0 truncate pl-1 opacity-60">→ {item.targetBranch}</p>
                            </section>
                        ) : null}
                    </aside>
                </div>
            </div>
        </PluginDialog>
    );
}
