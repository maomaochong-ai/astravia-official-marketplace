import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import type { IssueRow } from "../../../domain/issues";
import type { RemoteTarget } from "../../../domain/instance";
import { fetchIssue as fetchIssueDetail } from "../../../domain/issues";
import { issuePrompt, replyPrompt } from "../../../domain/handoff-prompts";
import { type WriteAction, planWrite, runWrite } from "../../../domain/write-actions";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { relativeTime } from "../../../shared/formatters/relative-time";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * Issue 详情抽屉：正文 + 讨论 + 动作。
 *
 * 之前侧栏点一条 Issue 只是往输入框塞一句硬编码提示，看不到 Issue 本身在说什么——面板里那条
 * 已经能展开读正文了，这里补齐同一份能力。
 */
export function IssueDetailPane({
    deps,
    target,
    issue,
    onClose,
}: {
    deps: WorkbenchDeps;
    target: RemoteTarget;
    issue: IssueRow;
    onClose: () => void;
}) {
    const { t, locale } = useTranslation();
    const [detail, setDetail] = useState<{ description?: string | null; notes: Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string }> } | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [refreshTick, setRefreshTick] = useState(0);
    const [draft, setDraft] = useState<{ kind: "comment" | "add-labels"; value: string } | null>(null);
    const [sending, setSending] = useState(false);

    useEffect(() => {
        let live = true;
        setDetail(null);
        setError(null);
        void fetchIssueDetail(deps.client, target.host, target.path, issue.iid)
            .then((next) => live && setDetail({ description: next.description, notes: next.notes }))
            .catch((reason: unknown) => live && setError(reason));
        return () => {
            live = false;
        };
    }, [deps.client, target.host, target.path, issue.iid, refreshTick]);

    /** 直接跑一条写操作；评论与标签先要输入。 */
    const run = async (action: WriteAction) => {
        setSending(true);
        try {
            const request = { host: target.host, project: target.path, iid: issue.iid, scope: "issue" as const };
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

    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
    };

    return (
        <section className="flex h-full min-h-0 flex-col bg-background" aria-label={t("issues.detail")}>
            <header className="flex shrink-0 items-start gap-2 border-b border-border/40 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="tabular-nums">{target.path}#{issue.iid}</span>
                        <span>{t(`mr.state.${issue.state}`)}</span>
                        {issue.author?.username ? <span>@{issue.author.username}</span> : null}
                        {issue.updated_at ? <span>{relativeTime(issue.updated_at, locale)}</span> : null}
                    </div>
                    <h3 className="m-0 mt-1 text-sm leading-snug font-semibold text-foreground">{issue.title}</h3>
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

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
                {error ? <p className="m-0 rounded-lg bg-destructive/10 px-2.5 py-2 text-[12px] text-destructive">{t("mr.loadFailed", { message: error instanceof Error ? error.message : String(error) })}</p> : null}

                <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => hand(issuePrompt({ target, issue: { iid: issue.iid, title: issue.title }, description: detail?.description }))}
                            className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            {t("items.action.analyzeIssue")}
                        </button>
                        {detail?.notes.length ? (
                            <button
                                type="button"
                                onClick={() =>
                                    hand(replyPrompt({ target, item: { iid: issue.iid, title: issue.title }, kind: "issue", latest: detail.notes.slice(-2).map((note) => `${note.author?.username ?? "?"}：${(note.body ?? "").slice(0, 120)}`) }))
                                }
                                className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                            >
                                {t("items.action.draftReply")}
                            </button>
                        ) : null}
                        <button
                            type="button"
                            disabled={sending}
                            onClick={() => setDraft({ kind: "comment", value: "" })}
                            className="rounded-md bg-muted px-2.5 py-1 text-[11px] text-foreground hover:bg-accent disabled:opacity-50"
                        >
                            {t("mr.action.comment")}
                        </button>
                        <button
                            type="button"
                            disabled={sending}
                            onClick={() => setDraft({ kind: "add-labels", value: issue.labels.join(",") })}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                        >
                            {t("dialog.addLabels")}
                        </button>
                        <button
                            type="button"
                            disabled={sending}
                            onClick={() => void run({ kind: issue.state === "opened" ? "close" : "reopen" })}
                            className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                        >
                            {issue.state === "opened" ? t("mr.action.close") : t("mr.action.reopen")}
                        </button>
                        {issue.web_url ? (
                            <button
                                type="button"
                                onClick={() => {
                                    const url = rewriteWebUrl(issue.web_url, publicHost(target.host, deps.store.getSettings().instances));
                                    if (url) void navigator.clipboard?.writeText(url).then(() => deps.notify(t("common.copied")), () => deps.openExternal(url));
                                }}
                                className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                {t("common.copyLink")}
                            </button>
                        ) : null}
                    </div>

                    {issue.labels.length ? (
                        <p className="m-0 flex flex-wrap gap-1">
                            {issue.labels.map((label) => (
                                <span key={label} className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    {label}
                                </span>
                            ))}
                        </p>
                    ) : null}

                    <section aria-label={t("issues.body")} className="rounded-xl border border-border/40 bg-card/40 px-3 py-2 backdrop-blur-md">
                        <h4 className="m-0 mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("issues.body")}</h4>
                        <p className="m-0 text-[12.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">
                            {detail ? (detail.description || t("issues.noBody")) : t("mr.loading")}
                        </p>
                    </section>

                    <section aria-label={t("mr.comments")} className="rounded-xl border border-border/40 bg-card/40 px-3 py-2 backdrop-blur-md">
                        <h4 className="m-0 mb-1 flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                            {t("mr.comments")}
                            {detail?.notes.length ? <span className="font-normal normal-case">· {detail.notes.length}</span> : null}
                        </h4>
                        {detail?.notes.length ? (
                            <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                {detail.notes.slice(-10).map((note) => (
                                    <li key={note.id}>
                                        <p className="m-0 text-[10px] text-muted-foreground">
                                            @{note.author?.username ?? "?"}
                                            {note.created_at ? ` · ${relativeTime(note.created_at, locale)}` : ""}
                                        </p>
                                        <p className="m-0 text-[12px] whitespace-pre-wrap text-foreground/85">{(note.body ?? "").slice(0, 600)}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="m-0 text-[12px] text-muted-foreground">{detail ? t("mr.noComments") : t("mr.loading")}</p>
                        )}
                    </section>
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
                                disabled={sending || !draft.value.trim()}
                                onClick={() => void run(draft.kind === "comment" ? { kind: "comment", body: draft.value.trim() } : { kind: "add-labels", labels: draft.value.trim() })}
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
                        <input
                            value={draft.value}
                            onChange={(event) => setDraft({ kind: "add-labels", value: event.target.value })}
                            placeholder={t("dialog.labelsPlaceholder")}
                            className="h-8 w-full rounded-lg border border-border/50 bg-background/70 px-2 text-[12.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    )}
                </PluginDialog>
            ) : null}
        </section>
    );
}
