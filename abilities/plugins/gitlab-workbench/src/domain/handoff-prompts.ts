import type { RemoteTarget } from "./instance";
import type { GitlabJob, GitlabMergeRequest, GitlabPipelineSummary } from "./gitlab-types";

/**
 * Prompts the AI receives when the user hands an item over.
 *
 * Each one carries what the model needs to start without asking again: where the clone is, which
 * branch, what the pipeline said. They all end with the same boundary — draft, do not publish — so
 * an accidental push never comes from a template.
 */
const RULES = `Work inside this repository only. Read the existing code and conventions before changing anything.
Produce a draft and explain it; do not commit, push, merge, approve, comment or edit the remote until I confirm.`;

export function reviewPrompt(input: { target: RemoteTarget; mr: GitlabMergeRequest; pipeline?: PipelineLine }): string {
    return [
        `Review merge request ${label(input.target, input.mr)} — "${input.mr.title}".`,
        branchLine(input.mr),
        input.pipeline ? pipelineLine(input.pipeline) : null,
        input.mr.description?.trim() ? `Description:\n${trim(input.mr.description, 1200)}` : null,
        "",
        "Read the diff, judge it against the surrounding code and the stated intent, and list concrete findings: what is wrong, where, and the smallest fix. Say when it looks good instead of inventing nits.",
        "",
        RULES,
    ]
        .filter((line): line is string => line !== null)
        .join("\n");
}

export function fixPipelinePrompt(input: { target: RemoteTarget; mr?: GitlabMergeRequest; pipeline: PipelineLine; failedJobs: GitlabJob[] }): string {
    const jobs = input.failedJobs.filter((job) => job.status === "failed");
    return [
        input.mr ? `Pipeline ${input.pipeline.id} failed on ${label(input.target, input.mr)} — "${input.mr.title}".` : `Pipeline ${input.pipeline.id} failed on ${input.target.path}.`,
        input.mr ? branchLine(input.mr) : `Branch: ${input.pipeline.ref ?? "unknown"}`,
        pipelineLine(input.pipeline),
        jobs.length ? `Failed jobs:\n${jobs.map((job) => `- ${job.name}${job.failure_reason ? ` (${job.failure_reason})` : ""}: ${job.web_url ?? ""}`).join("\n")}` : "No failed job is reported; the pipeline failed without a job that names itself.",
        "",
        "Reproduce the failure locally, find the root cause rather than the symptom, and fix it. Then run the same command CI ran so we know it passes.",
        "",
        RULES,
    ].join("\n");
}

export function triagePrompt(input: { target: RemoteTarget; mr: GitlabMergeRequest; pipeline?: PipelineLine }): string {
    return [
        `Triage ${label(input.target, input.mr)} — "${input.mr.title}".`,
        branchLine(input.mr),
        input.pipeline ? pipelineLine(input.pipeline) : null,
        `Merge status: ${input.mr.detailed_merge_status ?? input.mr.merge_status ?? "unknown"}${input.mr.has_conflicts ? " (conflicts)" : ""}.`,
        "",
        "Say what blocks this merge request, in the order a reviewer would care about, and what you would do first. Keep it short.",
        "",
        RULES,
    ].join("\n");
}

export function replyPrompt(input: { target: RemoteTarget; mr: GitlabMergeRequest; intent: string }): string {
    return [
        `Draft a reply on ${label(input.target, input.mr)} — "${input.mr.title}".`,
        `Intent: ${input.intent}`,
        "",
        "Write the comment as I would send it: concrete, no filler, no promises I cannot keep. Show me the text only.",
        "",
        RULES,
    ].join("\n");
}

export interface PipelineLine {
    id: number;
    status: string;
    ref?: string;
    web_url?: string;
}

export function pipelineLine(pipeline: GitlabPipelineSummary | PipelineLine): string {
    const parts = [`Pipeline #${pipeline.id}: ${pipeline.status}`];
    if (pipeline.ref) parts.push(`on ${pipeline.ref}`);
    if (pipeline.web_url) parts.push(pipeline.web_url);
    return parts.join(" · ");
}

function branchLine(mr: GitlabMergeRequest): string {
    return `Branch ${mr.source_branch} → ${mr.target_branch}.`;
}

/** `group/project!128` — the form GitLab itself uses in conversation. */
export function label(target: RemoteTarget, mr: GitlabMergeRequest): string {
    return `${target.path}!${mr.iid}`;
}

export function trim(text: string, limit: number): string {
    return text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}…`;
}
