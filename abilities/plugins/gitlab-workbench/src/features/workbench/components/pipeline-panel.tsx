import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import type { GlabClient } from "../../../domain/glab-client";
import { pipelineTone } from "../../../domain/gitlab-types";
import { type PipelineJob, listPipelines, fetchPipeline, fetchJobTrace } from "../../../domain/merge-requests";
import { StatusPill, type PillTone } from "../../../shared/components/status-pill";
import { formatDuration } from "../../../shared/formatters/relative-time";

/** How often a pipeline that is still running is re-read. */
const POLL_MS = 15_000;

export type PipelineWrite =
    | { kind: "retry-pipeline"; pipelineId: number }
    | { kind: "cancel-pipeline"; pipelineId: number }
    | { kind: "retry-job"; jobId: number }
    | { kind: "cancel-job"; jobId: number };

interface PipelineState {
    pipeline: { id: number; status: string; ref?: string; web_url?: string } | null;
    jobs: PipelineJob[];
    active: boolean;
    loading: boolean;
    error: unknown;
    trace: { jobId: number; text: string } | null;
}

/**
 * The pipeline side of a branch: which stage stopped it, how long each took, and the tail of a
 * failed job's log.
 *
 * GitLab reports one status per pipeline, so "red" alone is not actionable — the stage and the job
 * are. Polling is limited to pipelines that can still change.
 */
export function PipelinePanel({
    client,
    host,
    project,
    refName,
    onOpenExternal,
    onWrite,
}: {
    client: GlabClient;
    host: string;
    project: string;
    refName: string;
    onOpenExternal: (url: string) => void;
    onWrite: (action: PipelineWrite) => void;
}) {
    const { t } = useTranslation();
    const [state, setState] = useState<PipelineState>({ pipeline: null, jobs: [], active: false, loading: true, error: null, trace: null });

    const load = useCallback(async () => {
        setState((previous) => ({ ...previous, loading: true, error: null }));
        try {
            const list = await listPipelines(client, host, project, refName, 1);
            const latest = list[0];
            if (!latest) {
                setState({ pipeline: null, jobs: [], active: false, loading: false, error: null, trace: null });
                return;
            }
            const snapshot = await fetchPipeline(client, host, project, latest.id);
            setState({ pipeline: snapshot.pipeline ?? latest, jobs: snapshot.jobs, active: snapshot.active, loading: false, error: null, trace: null });
        } catch (error) {
            setState((previous) => ({ ...previous, loading: false, error }));
        }
    }, [client, host, project, refName]);

    useEffect(() => {
        void load();
    }, [load]);

    // Only a running pipeline changes; polling a finished one is pure noise.
    useEffect(() => {
        if (!state.active) return;
        const timer = setInterval(() => void load(), POLL_MS);
        return () => clearInterval(timer);
    }, [state.active, load]);

    const openTrace = async (job: PipelineJob) => {
        setState((previous) => ({ ...previous, trace: { jobId: job.id, text: t("pipeline.loadingLog") } }));
        try {
            const text = await fetchJobTrace(client, host, project, job.id);
            setState((previous) => ({ ...previous, trace: { jobId: job.id, text: text || t("pipeline.emptyLog") } }));
        } catch (error) {
            setState((previous) => ({ ...previous, trace: { jobId: job.id, text: error instanceof Error ? error.message : String(error) } }));
        }
    };

    if (state.error) {
        return (
            <p className="m-0 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">
                {t("pipeline.failed", { message: state.error instanceof Error ? state.error.message : String(state.error) })}
            </p>
        );
    }
    if (!state.pipeline) {
        return <p className="m-0 text-[12px] text-muted-foreground">{state.loading ? t("pipeline.loading") : t("pipeline.none")}</p>;
    }

    const pipeline = state.pipeline;
    const stages = groupByStage(state.jobs);

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={pipelineTone(pipeline.status)} label={t(`pipeline.status.${pipeline.status}`)} />
                <span className="text-[11px] tabular-nums text-muted-foreground">#{pipeline.id}</span>
                {pipeline.web_url ? (
                    <button
                        type="button"
                        onClick={() => onOpenExternal(pipeline.web_url!)}
                        className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                        {t("common.openInGitlab")}
                    </button>
                ) : null}
                <span className="flex-1" />
                {pipeline.status === "running" || pipeline.status === "pending" ? (
                    <button
                        type="button"
                        onClick={() => onWrite({ kind: "cancel-pipeline", pipelineId: pipeline.id })}
                        className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        {t("pipeline.cancel")}
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => onWrite({ kind: "retry-pipeline", pipelineId: pipeline.id })}
                        className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        {t("pipeline.retry")}
                    </button>
                )}
            </div>

            <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {stages.map((stage) => (
                    <li key={stage.name} className="rounded-lg bg-muted/40 px-3 py-2">
                        <div className="flex items-center gap-2">
                            <StatusPill tone={stage.tone} label={stage.name} />
                            <span className="flex-1" />
                            <span className="text-[11px] tabular-nums text-muted-foreground">{formatDuration(stage.durationMs)}</span>
                        </div>
                        <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                            {stage.jobs.map((job) => (
                                <li key={job.id} className="flex items-center gap-2">
                                    <StatusPill tone={pipelineTone(job.status)} label={job.name} />
                                    <span className="flex-1" />
                                    <button
                                        type="button"
                                        onClick={() => void openTrace(job)}
                                        className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                    >
                                        {t("pipeline.log")}
                                    </button>
                                    {job.status === "failed" ? (
                                        <button
                                            type="button"
                                            onClick={() => onWrite({ kind: "retry-job", jobId: job.id })}
                                            className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                                        >
                                            {t("pipeline.retryJob")}
                                        </button>
                                    ) : null}
                                </li>
                            ))}
                        </ul>
                    </li>
                ))}
            </ol>

            {state.trace ? (
                <pre className="m-0 max-h-56 overflow-auto rounded-lg bg-background/70 p-2 text-[11px] leading-relaxed whitespace-pre-wrap">
                    {state.trace.text}
                </pre>
            ) : null}
        </div>
    );
}

interface Stage {
    name: string;
    jobs: PipelineJob[];
    tone: PillTone;
    durationMs: number;
}

/** Jobs grouped into stages; a stage takes the worst outcome of its jobs. */
function groupByStage(jobs: readonly PipelineJob[]): Stage[] {
    const map = new Map<string, PipelineJob[]>();
    for (const job of jobs) {
        const name = job.stage ?? job.name;
        map.set(name, [...(map.get(name) ?? []), job]);
    }
    return [...map.entries()].map(([name, stageJobs]) => {
        const tones = stageJobs.map((job) => pipelineTone(job.status));
        const tone: PillTone = tones.includes("failed") ? "failed" : tones.includes("running") ? "running" : tones.every((entry) => entry === "ok") ? "ok" : "neutral";
        const durationMs = stageJobs.reduce((total, job) => total + (job.duration ?? 0) * 1000, 0);
        return { name, jobs: stageJobs, tone, durationMs };
    });
}
