import { useTranslation } from "@astravia-org/plugin-sdk";
import type { ReactElement } from "react";
import { compactNumber } from "../../../shared/formatters/compact-number";
import { relativeTime } from "../../../shared/formatters/relative-time";

/**
 * 仓库摘要 —— 按 GitLab 项目页的形态重做。
 *
 * 原来抄的是 GitHub 插件的六宫格（星标 / 派生 / 成员 / Issue / MR / 指派），其中星标与派生在
 * 自建实例上恒为 0、成员与指派在侧栏里点不开，六格里有四格是噪音。现在改成 GitLab 自己那种
 * 「描述 + 一行事实」：默认分支、语言、许可证、最近活动，然后**只显示真的有的计数**。
 */
export function ProjectStatsCard({
    openIssues,
    openMergeRequests,
    assignedToMe,
    members,
    stars,
    forks,
    description,
    defaultBranch,
    language,
    lastActivityAt,
    locale,
}: {
    openIssues: number | null;
    openMergeRequests: number | null;
    assignedToMe: number | null;
    members: string[];
    stars: number | null;
    forks: number | null;
    description?: string | null;
    defaultBranch?: string | null;
    language?: string | null;
    lastActivityAt?: string | null;
    locale: string;
}): ReactElement {
    const { t } = useTranslation();

    // 只在有值时出现：0 不占位置，这正是 GitLab 自己的做法。
    const counts = [
        { key: "mrs", icon: "icon-[solar--git-pull-request-linear]", value: openMergeRequests, label: t("project.stat.openMrs") },
        { key: "issues", icon: "icon-[solar--clipboard-list-linear]", value: openIssues, label: t("project.stat.openIssues") },
        { key: "mine", icon: "icon-[solar--user-check-linear]", value: assignedToMe, label: t("project.stat.mine") },
        { key: "members", icon: "icon-[solar--users-group-rounded-linear]", value: members.length || null, label: t("project.stat.members") },
        { key: "stars", icon: "icon-[solar--star-linear]", value: stars, label: t("project.stat.stars") },
        { key: "forks", icon: "icon-[solar--code-square-linear]", value: forks, label: t("project.stat.forks") },
    ].filter((entry) => (entry.value ?? 0) > 0);

    return (
        <section aria-label={t("stats.label")} className="flex flex-col gap-2 rounded-2xl bg-muted/40 p-3">
            {description ? <p className="m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{description}</p> : null}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                {defaultBranch ? (
                    <span className="inline-flex items-center gap-1 font-mono">
                        <span aria-hidden="true" className="icon-[solar--branching-paths-up-linear] size-3" />
                        {defaultBranch}
                    </span>
                ) : null}
                {language ? <span>{language}</span> : null}
                {lastActivityAt ? <span>{relativeTime(lastActivityAt, locale)}</span> : null}
            </div>

            {counts.length ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    {counts.map((entry) => (
                        <span
                            key={entry.key}
                            title={`${entry.label}: ${(entry.value ?? 0).toLocaleString(locale)}`}
                            className="inline-flex items-center gap-1 rounded-full bg-background/70 px-2 py-0.5 text-[11px] text-foreground"
                        >
                            <span aria-hidden="true" className={`${entry.icon} size-3 text-muted-foreground`} />
                            <span className="tabular-nums">{compactNumber(entry.value ?? 0, locale)}</span>
                            <span className="text-muted-foreground">{entry.label}</span>
                        </span>
                    ))}
                </div>
            ) : null}
        </section>
    );
}
