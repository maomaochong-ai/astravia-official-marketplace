import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useState, type ReactElement } from "react";
import { issuePrompt, replyPrompt, reviewPrompt, triagePrompt } from "../../../domain/handoff-prompts";
import type { RemoteTarget } from "../../../domain/instance";
import type { WorkItem } from "../../../domain/work-item";
import { publicHost, rewriteWebUrl } from "../../../domain/web-links";
import { ItemKindIcon } from "../../../shared/components/item-kind-icon";
import { LabelChip } from "../../../shared/components/item-kind-icon";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 活动面板里点一条后的预览 —— 与 GitHub 插件的 ItemPreviewDialog 同一形态：
 * 头部（图标 / 标题 / 编号与作者）、可选正文、底部两个动作（在工作台打开、在 GitLab 打开）。
 */
export function ItemPreviewDialog({ deps, item, onClose }: { deps: WorkbenchDeps; item: WorkItem; onClose: () => void }): ReactElement {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const target: RemoteTarget = { host: item.host, path: item.repo };
    const marker = item.kind === "mr" ? `!${item.number}` : `#${item.number}`;

    const hand = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("handoff.inserted"));
        setBusy(false);
    };

    const url = rewriteWebUrl(item.url, publicHost(item.host, deps.store.getSettings().instances));

    return (
        <PluginDialog
            title={t(item.kind === "mr" ? "preview.title.mr" : "preview.title.issue")}
            onClose={onClose}
            footer={
                <>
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
                    {url ? (
                        <Button size="sm" variant="secondary" onClick={() => deps.openExternal(url)}>
                            {t("common.openInGitlab")}
                        </Button>
                    ) : null}
                </>
            }
        >
            <div className="flex items-start gap-2.5">
                <span className="pt-0.5">
                    <ItemKindIcon kind={item.kind} state={item.state} />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="m-0 text-[13px] leading-snug font-medium">
                        {item.title} <span className="font-normal tabular-nums text-muted-foreground">{marker}</span>
                    </p>
                    <p className="m-0 mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="truncate">{item.repo}</span>
                        {item.author ? <span>· @{item.author}</span> : null}
                        {item.sourceBranch && item.targetBranch ? (
                            <span className="font-mono">
                                {item.sourceBranch} → {item.targetBranch}
                            </span>
                        ) : null}
                    </p>
                    {item.labels.length ? (
                        <p className="m-0 mt-1.5 flex flex-wrap gap-1">
                            {item.labels.slice(0, 4).map((label) => (
                                <LabelChip key={label.name} label={label} />
                            ))}
                        </p>
                    ) : null}
                </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
                <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                        hand(
                            item.kind === "mr"
                                ? reviewPrompt({
                                      target,
                                      mr: { iid: item.number, title: item.title, source_branch: item.sourceBranch ?? "?", target_branch: item.targetBranch ?? "?" },
                                      pipeline: item.ci ? { id: 0, status: item.ci } : undefined,
                                  })
                                : issuePrompt({ target, issue: { iid: item.number, title: item.title } }),
                        )
                    }
                >
                    <span aria-hidden="true" className="icon-[solar--magic-stick-3-linear] size-3.5" />
                    {t(item.kind === "mr" ? "mr.action.review" : "items.action.analyzeIssue")}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                        hand(
                            item.kind === "mr"
                                ? triagePrompt({ target, mr: { iid: item.number, title: item.title, source_branch: item.sourceBranch ?? "?", target_branch: item.targetBranch ?? "?", head_pipeline: item.ci ? { id: 0, status: item.ci } : null } })
                                : replyPrompt({ target, item: { iid: item.number, title: item.title }, kind: item.kind }),
                        )
                    }
                >
                    {t(item.kind === "mr" ? "mr.action.triage" : "items.action.draftReply")}
                </Button>
            </div>
        </PluginDialog>
    );
}
