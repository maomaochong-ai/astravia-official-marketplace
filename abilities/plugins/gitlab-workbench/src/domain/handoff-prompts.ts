import type { RemoteTarget } from "./instance";

/**
 * Prompts the AI receives when the user hands an item over.
 *
 * Each one carries what the model needs to start without asking again: where the clone is, which
 * branch, what the pipeline said. They all end with the same boundary — draft, do not publish — so
 * an accidental push never comes from a template.
 */
const RULES = `Work inside this repository only. Read the existing code and conventions before changing anything.
Produce a draft and explain it; do not commit, push, merge, approve, comment or edit the remote until I confirm.`;

export interface PipelineLine {
    id: number;
    status: string;
    ref?: string;
    web_url?: string;
}

export function reviewPrompt(input: { target: RemoteTarget; mr: { iid: number; title: string; source_branch: string; target_branch: string }; pipeline?: PipelineLine }): string {
    return [
        `Review merge request ${label(input.target, input.mr)} — "${input.mr.title}".`,
        branchLine(input.mr),
        input.pipeline ? pipelineLine(input.pipeline) : null,
        "",
        "Read the diff, judge it against the surrounding code and the stated intent, and list concrete findings: what is wrong, where, and the smallest fix. Say when it looks good instead of inventing nits.",
        "",
        RULES,
    ]
        .filter((line): line is string => line !== null)
        .join("\n");
}

export function fixPipelinePrompt(input: {
    target: RemoteTarget;
    mr?: { iid: number; title: string; source_branch: string; target_branch: string };
    pipeline: PipelineLine;
    failedJobs: Array<{ name: string; status: string; failure_reason?: string | null; web_url?: string }>;
}): string {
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

export function triagePrompt(input: { target: RemoteTarget; mr: { iid: number; title: string; source_branch: string; target_branch: string; head_pipeline?: { id: number; status: string } | null } }): string {
    return [
        `Triage ${label(input.target, input.mr)} — "${input.mr.title}".`,
        branchLine(input.mr),
        input.mr.head_pipeline ? pipelineLine({ id: input.mr.head_pipeline.id, status: input.mr.head_pipeline.status, ref: input.mr.source_branch }) : null,
        "",
        "Say what blocks this merge request, in the order a reviewer would care about, and what you would do first. Keep it short.",
        "",
        RULES,
    ]
        .filter((line): line is string => line !== null)
        .join("\n");
}

/** Branch-level work: commit, push, pull, or open a merge request. */
export function branchStepPrompt(input: {
    step: "commit-and-mr" | "pull" | "push-and-mr" | "create-mr";
    target: RemoteTarget;
    branch: string;
    defaultBranch: string | null;
    changed: number;
    ahead: number;
    behind: number;
}): string {
    const { step, target, branch, defaultBranch, changed, ahead, behind } = input;
    const head = (() => {
        switch (step) {
            case "commit-and-mr":
                return `这个分支（${branch}）有 ${changed} 个文件没提交，帮我整理成一个提交并开合并请求。`;
            case "pull":
                return `这个分支（${branch}）比远端落后 ${behind} 个提交，帮我把更新拉下来并处理冲突。`;
            case "push-and-mr":
                return `这个分支（${branch}）还没推送到远端，${ahead > 0 ? `本地领先 ${ahead} 个提交，` : ""}帮我推送并开合并请求。`;
            case "create-mr":
                return `这个分支（${branch}）已经有上游了，帮我把它开成到 ${defaultBranch ?? "默认分支"} 的合并请求。`;
        }
    })();
    return [
        head,
        `项目：${target.path}。`,
        "",
        "先看 git status 与最近的提交，把要提交的内容按逻辑分组；提交信息说清「改了什么、为什么」，不要罗列文件名。",
        "合并请求的描述包含：动机、做法、验证方式（跑了什么命令）、风险点。",
        "推送、创建合并请求之前先给我看一遍要执行的动作。",
        "",
        RULES,
    ].join("\n");
}

export function pipelineLine(pipeline: PipelineLine): string {
    const parts = [`Pipeline #${pipeline.id}: ${pipeline.status}`];
    if (pipeline.ref) parts.push(`on ${pipeline.ref}`);
    if (pipeline.web_url) parts.push(pipeline.web_url);
    return parts.join(" · ");
}

function branchLine(mr: { source_branch: string; target_branch: string }): string {
    return `Branch ${mr.source_branch} → ${mr.target_branch}.`;
}

/** `group/project!128` — the form GitLab itself uses in conversation. */
export function label(target: RemoteTarget, mr: { iid: number }): string {
    return `${target.path}!${mr.iid}`;
}
