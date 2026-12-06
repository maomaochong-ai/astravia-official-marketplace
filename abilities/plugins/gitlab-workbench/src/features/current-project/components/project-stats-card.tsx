import { useTranslation } from "@astravia-org/plugin-sdk";
import type { ProjectFacts } from "../../../domain/merge-requests";
import type { ProjectTotals } from "../../../domain/project-extras";
import { compactNumber } from "../../../shared/formatters/compact-number";
import { relativeTime } from "../../../shared/formatters/relative-time";

interface Metric {
    key: string;
    icon: string;
    value: number | null;
    label: string;
    href: string;
}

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

/**
 * The project at a glance: description, six numbers, and one metadata line.
 *
 * Same shape the GitHub panel uses — icon + label over a tabular number, each tile a link into
 * GitLab. The metadata line (language / license / default branch / last activity) is what tells you
 * "is this repo alive" without opening it.
 */
export function ProjectStatsCard({
    project,
    totals,
    baseUrl,
    openMergeRequests,
    assignedToMe,
    openIssues,
    onOpen,
    locale,
}: {
    project: ProjectFacts | null;
    totals?: ProjectTotals | null;
    /** `https://<对外域名>/<group>/<project>`，不用 API 返回的 web_url（可能是内网地址）。 */
    baseUrl: string;
    openMergeRequests: number | null;
    assignedToMe: number | null;
    openIssues: number | null;
    onOpen: (url: string) => void;
    locale: string;
}) {
    const { t } = useTranslation();
    const base = baseUrl;
    const metrics: Metric[] = [
        { key: "stars", icon: "icon-[solar--star-linear]", value: project?.star_count ?? 0, label: t("project.stat.stars"), href: `${base}/-/stargazers` },
        { key: "forks", icon: "icon-[solar--code-square-linear]", value: project?.forks_count ?? 0, label: t("project.stat.forks"), href: `${base}/-/forks` },
        { key: "issues", icon: "icon-[solar--clipboard-list-linear]", value: openIssues, label: t("project.stat.openIssues"), href: `${base}/-/issues` },
        { key: "mrs", icon: "icon-[solar--git-pull-request-linear]", value: openMergeRequests, label: t("project.stat.openMrs"), href: `${base}/-/merge_requests` },
        { key: "mine", icon: "icon-[solar--user-check-linear]", value: assignedToMe, label: t("project.stat.mine"), href: `${base}/-/merge_requests?scope=assigned_to_me` },
        { key: "members", icon: "icon-[solar--users-group-rounded-linear]", value: totals?.members ?? null, label: t("project.stat.members"), href: `${base}/-/project_members` },
    ];

    const language = project?.language ?? null;
    const license = project?.license?.nickname ?? project?.license?.name ?? null;
    const dot = (language && LANGUAGE_COLORS[language]) || "#8b8b8b";

    return (
        <section aria-label={t("stats.label")} className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3">
            {project?.description ? <p className="m-0 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">{project.description}</p> : null}
            <div className="grid grid-cols-3 gap-1.5">
                {metrics.map((metric) => (
                    <button
                        key={metric.key}
                        type="button"
                        title={metric.value === null ? metric.label : `${metric.label}: ${metric.value.toLocaleString(locale)}`}
                        onClick={() => (metric.href ? onOpen(metric.href) : undefined)}
                        className="flex flex-col items-start gap-0.5 rounded-xl bg-background/70 px-2.5 py-2 text-left transition-colors hover:bg-background"
                    >
                        <span className="flex w-full items-center gap-1 text-[10px] text-muted-foreground">
                            <span aria-hidden="true" className={`${metric.icon} size-3 shrink-0`} />
                            <span className="truncate">{metric.label}</span>
                        </span>
                        <span className="text-[15px] leading-tight font-semibold tabular-nums">{metric.value === null ? "—" : compactNumber(metric.value, locale)}</span>
                    </button>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5 text-[10px] text-muted-foreground">
                {language ? (
                    <span className="inline-flex items-center gap-1">
                        <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: dot }} />
                        {language}
                    </span>
                ) : null}
                {license ? <span className="truncate">{t("project.meta.license", { license })}</span> : null}
                {project?.default_branch ? (
                    <span className="inline-flex items-center gap-1">
                        <span aria-hidden="true" className="icon-[solar--branching-paths-up-linear] size-3" />
                        {project.default_branch}
                    </span>
                ) : null}
                {totals?.milestones ? <span>{t("project.meta.milestones", { count: totals.milestones })}</span> : null}
                {totals?.commits ? <span>{t("project.meta.commits", { count: totals.commits })}</span> : null}
                {project?.last_activity_at ? <span title={project.last_activity_at}>{t("project.meta.pushed", { when: relativeTime(project.last_activity_at, locale) })}</span> : null}
            </div>
        </section>
    );
}
