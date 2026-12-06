import { useTranslation } from "@astravia-org/plugin-sdk";
import type { ProjectFacts } from "../../../domain/merge-requests";
import { compactNumber } from "../../../shared/formatters/compact-number";

interface Metric {
    key: string;
    icon: string;
    value: number | null;
    label: string;
    href: string;
}

/**
 * The project at a glance: description, then six headline numbers.
 *
 * Same card the GitHub panel uses — icon + label over a tabular number, each tile a link into
 * GitLab — because the two panels should not look like two different products.
 */
export function ProjectStatsCard({
    project,
    baseUrl,
    openMergeRequests,
    assignedToMe,
    openIssues,
    onOpen,
    locale,
}: {
    project: ProjectFacts | null;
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
        { key: "mrs", icon: "icon-[solar--git-pull-request-linear]", value: openMergeRequests, label: t("project.stat.openMrs"), href: `${base}/-/merge_requests` },
        { key: "mine", icon: "icon-[solar--user-check-linear]", value: assignedToMe, label: t("project.stat.mine"), href: `${base}/-/merge_requests?scope=assigned_to_me` },
        { key: "issues", icon: "icon-[solar--clipboard-list-linear]", value: openIssues, label: t("project.stat.openIssues"), href: `${base}/-/issues` },
        { key: "stars", icon: "icon-[solar--star-linear]", value: project?.star_count ?? 0, label: t("project.stat.stars"), href: `${base}/-/stargazers` },
        { key: "forks", icon: "icon-[solar--code-square-linear]", value: project?.forks_count ?? 0, label: t("project.stat.forks"), href: `${base}/-/forks` },
        { key: "pipelines", icon: "icon-[solar--play-circle-linear]", value: null, label: t("project.stat.pipelines"), href: `${base}/-/pipelines` },
    ];

    return (
        <section aria-label={t("stats.label")} className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
            {project?.description ? <p className="m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{project.description}</p> : null}
            <div className="grid grid-cols-3 gap-1.5">
                {metrics.map((metric) => (
                    <button
                        key={metric.key}
                        type="button"
                        title={metric.value === null ? metric.label : `${metric.label}: ${metric.value.toLocaleString(locale)}`}
                        onClick={() => (metric.href ? onOpen(metric.href) : undefined)}
                        className="flex flex-col items-start gap-0.5 rounded-xl bg-background/70 px-2.5 py-2 text-left transition-colors hover:bg-background"
                    >
                        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <span aria-hidden="true" className={`${metric.icon} size-3 shrink-0`} />
                            <span className="truncate">{metric.label}</span>
                        </span>
                        <span className="text-[15px] leading-tight font-semibold tabular-nums">
                            {metric.value === null ? "→" : compactNumber(metric.value, locale)}
                        </span>
                    </button>
                ))}
            </div>
        </section>
    );
}
