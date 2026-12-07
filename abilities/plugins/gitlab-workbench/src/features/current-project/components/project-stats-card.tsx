import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import type { ProjectFacts } from "../../../domain/merge-requests";
import type { ProjectTotals } from "../../../domain/project-extras";
import { compactNumber } from "../../../shared/formatters/compact-number";
import { relativeTime } from "../../../shared/formatters/relative-time";

/** 点数字要做什么：切到下方的列表并预置筛选，而不是打开浏览器。 */
export type StatAction = "issue" | "mr" | "mine" | "members";

/** 语言 → 圆点颜色。GitHub 的配色习惯，认不出来用中性色。 */
const LANGUAGE_COLORS: Record<string, string> = {
    TypeScript: "#3178c6",
    JavaScript: "#f1e05a",
    Python: "#3572A5",
    Java: "#b07219",
    Go: "#00ADD8",
    Rust: "#dea584",
    Ruby: "#701516",
    PHP: "#4F5D95",
    Kotlin: "#A97BFF",
    "C#": "#178600",
    "C++": "#f34b7d",
    C: "#555555",
    Shell: "#89e051",
    HTML: "#e34c26",
    CSS: "#563d7c",
    Vue: "#41b883",
    SQL: "#e38c00",
};

interface Metric {
    key: StatAction;
    icon: string;
    value: number | null;
    label: string;
}

/**
 * The project at a glance: description, four numbers, and one metadata line.
 *
 * 只留「点了有内容可看」的四格：打开 Issue / 打开 MR / 待我处理 / 成员。星标与派生在自建实例上
 * 几乎恒为 0，属于噪音。所有格子都在宿主内展开，不打开浏览器。
 */
export function ProjectStatsCard({
    project,
    totals,
    members,
    openMergeRequests,
    assignedToMe,
    openIssues,
    onAction,
    locale,
}: {
    project: ProjectFacts | null;
    totals?: ProjectTotals | null;
    /** 成员用户名（点「成员」格时就地展开）。 */
    members?: string[];
    openMergeRequests: number | null;
    assignedToMe: number | null;
    openIssues: number | null;
    onAction: (action: StatAction) => void;
    locale: string;
}) {
    const { t } = useTranslation();
    const [showMembers, setShowMembers] = useState(false);

    const metrics: Metric[] = [
        { key: "issue", icon: "icon-[solar--clipboard-list-linear]", value: openIssues, label: t("project.stat.openIssues") },
        { key: "mr", icon: "icon-[solar--git-pull-request-linear]", value: openMergeRequests, label: t("project.stat.openMrs") },
        { key: "mine", icon: "icon-[solar--user-check-linear]", value: assignedToMe, label: t("project.stat.mine") },
        { key: "members", icon: "icon-[solar--users-group-rounded-linear]", value: totals?.members ?? members?.length ?? null, label: t("project.stat.members") },
    ];

    const language = project?.language ?? null;
    const license = project?.license?.nickname ?? project?.license?.name ?? null;
    const dot = (language && LANGUAGE_COLORS[language]) || "#8b8b8b";

    return (
        <section aria-label={t("stats.label")} className="flex flex-col gap-2 rounded-xl border border-border/40 bg-card/45 p-3 backdrop-blur-md">
            {project?.description ? <p className="m-0 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">{project.description}</p> : null}
            <div className="grid grid-cols-4 gap-1.5">
                {metrics.map((metric) => (
                    <button
                        key={metric.key}
                        type="button"
                        title={`${metric.label}: ${(metric.value ?? 0).toLocaleString(locale)}`}
                        onClick={() => {
                            if (metric.key === "members") {
                                setShowMembers((value) => !value);
                                return;
                            }
                            onAction(metric.key);
                        }}
                        className="flex flex-col items-start gap-0.5 rounded-lg border border-border/30 bg-background/55 px-2 py-1.5 text-left backdrop-blur-sm transition-colors hover:bg-background/80"
                    >
                        <span className="flex w-full items-center gap-1 text-[10px] text-muted-foreground">
                            <span aria-hidden="true" className={`${metric.icon} size-3 shrink-0`} />
                            <span className="truncate">{metric.label}</span>
                        </span>
                        <span className="text-[15px] leading-tight font-semibold tabular-nums">{compactNumber(metric.value ?? 0, locale)}</span>
                    </button>
                ))}
            </div>
            {showMembers && members?.length ? (
                <p className="m-0 flex flex-wrap gap-1 text-[10.5px] text-muted-foreground">
                    {members.slice(0, 12).map((name) => (
                        <span key={name} className="rounded-full bg-background/70 px-1.5 py-0.5 font-mono">
                            @{name}
                        </span>
                    ))}
                    {members.length > 12 ? <span>+{members.length - 12}</span> : null}
                </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5 text-[10px] text-muted-foreground">
                {language ? (
                    <span className="inline-flex items-center gap-1">
                        <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: dot }} />
                        {language}
                    </span>
                ) : null}
                {license ? <span className="truncate">{license}</span> : null}
                {project?.default_branch ? (
                    <span className="inline-flex items-center gap-1">
                        <span aria-hidden="true" className="icon-[solar--branching-paths-up-linear] size-3" />
                        {project.default_branch}
                    </span>
                ) : null}
                {totals?.milestones ? <span>{t("project.meta.milestones", { count: totals.milestones })}</span> : null}
                {project?.last_activity_at ? <span title={project.last_activity_at}>{t("project.meta.pushed", { when: relativeTime(project.last_activity_at, locale) })}</span> : null}
            </div>
        </section>
    );
}
