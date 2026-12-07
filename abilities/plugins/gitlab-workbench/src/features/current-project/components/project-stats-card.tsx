import { useTranslation } from "@astravia-org/plugin-sdk";
import type { ReactElement } from "react";
import { compactNumber } from "../../../shared/formatters/compact-number";

interface Metric {
    key: string;
    icon: string;
    value: number;
    label: string;
}

/**
 * 仓库一眼可见的数字。
 *
 * 与 GitHub 插件的 RepoStatsCard 同一外形：三列网格、图标 + 标签在上、数字在下、底部一行事实。
 * 只保留 GitLab 真有数据的四格（Issue / MR / 指派给我 / 成员）。
 */
export function ProjectStatsCard({
    openIssues,
    openMergeRequests,
    assignedToMe,
    members,
    description,
    locale,
}: {
    openIssues: number | null;
    openMergeRequests: number | null;
    assignedToMe: number | null;
    members: string[];
    description?: string | null;
    locale: string;
}): ReactElement {
    const { t } = useTranslation();
    const metrics: Metric[] = [
        { key: "issues", icon: "icon-[solar--clipboard-list-linear]", value: openIssues ?? 0, label: t("project.stat.openIssues") },
        { key: "mrs", icon: "icon-[solar--git-pull-request-linear]", value: openMergeRequests ?? 0, label: t("project.stat.openMrs") },
        { key: "mine", icon: "icon-[solar--user-check-linear]", value: assignedToMe ?? 0, label: t("project.stat.mine") },
        { key: "members", icon: "icon-[solar--users-group-rounded-linear]", value: members.length, label: t("project.stat.members") },
    ];

    return (
        <section aria-label={t("stats.label")} className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
            {description ? <p className="m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{description}</p> : null}
            <div className="grid grid-cols-4 gap-1.5">
                {metrics.map((metric) => (
                    <div key={metric.key} className="flex flex-col items-start gap-0.5 rounded-xl bg-background/70 px-2 py-2" title={`${metric.label}: ${metric.value.toLocaleString(locale)}`}>
                        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <span aria-hidden="true" className={`${metric.icon} size-3`} />
                            <span className="truncate">{metric.label}</span>
                        </span>
                        <span className="text-[15px] leading-tight font-semibold tabular-nums">{compactNumber(metric.value, locale)}</span>
                    </div>
                ))}
            </div>
            {members.length ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    {members.slice(0, 6).map((name) => (
                        <span key={name} className="font-mono">
                            @{name}
                        </span>
                    ))}
                    {members.length > 6 ? <span>+{members.length - 6}</span> : null}
                </div>
            ) : null}
        </section>
    );
}
