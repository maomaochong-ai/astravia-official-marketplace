import { useTranslation } from "@astravia-org/plugin-sdk";
import { memo } from "react";
import type { MergeRequestRow as Row } from "../../domain/merge-requests";
import { pipelineTone } from "../../domain/gitlab-types";
import { relativeTime } from "../formatters/relative-time";

/**
 * One merge request in a list — the GitLab twin of the GitHub panel's `ItemRow`.
 *
 * Same rhythm: kind icon in a fixed column, title on the first line, `!123 · @author · 3 min ago`
 * on the second, the pipeline state on the right. `content-visibility` keeps long lists cheap.
 */
export const MergeRequestRow = memo(function MergeRequestRow({
    mr,
    onOpen,
    hideProject,
    projectPath,
}: {
    mr: Row & { head_pipeline?: { status: string } | null; draft?: boolean; author?: { username?: string } | null };
    onOpen: (mr: Row) => void;
    /** Inside a single project the path is noise; show `!123` only. */
    hideProject?: boolean;
    projectPath?: string;
}) {
    const { t, locale } = useTranslation();
    const merged = mr.state === "merged";
    const closed = mr.state === "closed";
    const finished = merged || closed;
    const icon = merged
        ? "icon-[solar--git-merge-linear] text-violet-600 dark:text-violet-400"
        : closed
          ? "icon-[solar--close-circle-linear] text-red-600 dark:text-red-400"
          : "icon-[solar--git-pull-request-linear] text-muted-foreground";

    return (
        <button
            type="button"
            onClick={() => onOpen(mr)}
            className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors [contain-intrinsic-size:auto_56px] [content-visibility:auto] hover:bg-accent/50"
        >
            <span aria-hidden="true" className={`mt-0.5 ${icon} size-4 shrink-0`} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-start gap-2">
                    <span className={`min-w-0 flex-1 text-[13px] leading-snug font-medium ${finished ? "text-foreground/75" : "text-foreground"}`}>
                        {mr.draft ? <span className="mr-1 rounded bg-muted px-1 text-[10px] text-muted-foreground">{t("mr.draft")}</span> : null}
                        {mr.title}
                    </span>
                    {mr.head_pipeline ? (
                        <span className="flex shrink-0 items-center gap-1 pt-0.5 text-[11px] text-muted-foreground">
                            <span
                                aria-hidden="true"
                                className={`size-1.5 rounded-full ${
                                    pipelineTone(mr.head_pipeline.status) === "ok"
                                        ? "bg-emerald-500"
                                        : pipelineTone(mr.head_pipeline.status) === "failed"
                                          ? "bg-red-500"
                                          : pipelineTone(mr.head_pipeline.status) === "running"
                                            ? "bg-sky-500"
                                            : "bg-muted-foreground/50"
                                }`}
                            />
                            {t(`pipeline.status.${mr.head_pipeline.status}`)}
                        </span>
                    ) : null}
                </span>
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="tabular-nums">
                        {hideProject || !projectPath ? `!${mr.iid}` : `${projectPath}!${mr.iid}`}
                    </span>
                    <span className="truncate">{mr.source_branch}</span>
                    {mr.author?.username ? <span>· @{mr.author.username}</span> : null}
                    {mr.updated_at ? <span>· {relativeTime(mr.updated_at, locale)}</span> : null}
                    {(mr.labels ?? []).slice(0, 2).map((label: string) => (
                        <span key={label} className="rounded-full bg-muted px-1.5 py-px">
                            {label}
                        </span>
                    ))}
                </span>
            </span>
        </button>
    );
});
