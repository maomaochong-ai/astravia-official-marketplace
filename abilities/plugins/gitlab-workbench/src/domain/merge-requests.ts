import type { GlabClient } from "./glab-client";
import { isPipelineActive, type GitlabJob, type GitlabMergeRequest, type GitlabPipelineSummary, type GitlabProject } from "./gitlab-types";
import { projectId } from "./instance";

/** A merge request list page, with the facts the list needs to explain itself. */
export interface MergeRequestList {
    items: GitlabMergeRequest[];
    /** Whether GitLab says there is another page. */
    hasMore: boolean;
    page: number;
}

export type MergeRequestScope = "reviews_for_me" | "assigned_to_me" | "created_by_me" | "all";

/** List merge requests of one project. `state` follows GitLab's own vocabulary. */
export async function listMergeRequests(
    client: GlabClient,
    host: string,
    path: string,
    options: { scope?: MergeRequestScope; state?: "opened" | "closed" | "merged" | "all"; search?: string; page?: number; perPage?: number } = {},
): Promise<MergeRequestList> {
    const perPage = options.perPage ?? 25;
    const page = options.page ?? 1;
    const items = await client.api<GitlabMergeRequest[]>(`projects/${projectId(path)}/merge_requests`, {
        host,
        fields: {
            state: options.state ?? "opened",
            scope: options.scope ?? "all",
            search: options.search || undefined,
            order_by: "updated_at",
            per_page: perPage,
            page,
        },
    });
    return { items: Array.isArray(items) ? items : [], hasMore: Array.isArray(items) && items.length >= perPage, page };
}

/** One merge request with everything the detail pane shows. */
export interface MergeRequestDetail extends GitlabMergeRequest {
    /** Present on projects where the user may approve; the count is only meaningful when affordable. */
    approvals?: { approved_by?: Array<{ user?: { username?: string; name?: string } }>; approvals_required?: number } | null;
    /** `null` = the instance does not expose approval rules (Free without Premium). */
    approvalRules: boolean;
    diffs?: Array<{ old_path: string; new_path: string; new_file?: boolean; deleted_file?: boolean; additions?: number; deletions?: number }>;
    discussions?: Array<{ notes?: Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string; system?: boolean }> }>;
}

type Approvals = NonNullable<MergeRequestDetail["approvals"]>;

async function optional<T>(work: Promise<T>): Promise<T | null> {
    try {
        return await work;
    } catch {
        // Approvals and discussions are tiered or scope-gated: a missing one must not blank the page.
        return null;
    }
}

export async function fetchMergeRequestDetail(client: GlabClient, host: string, path: string, iid: number): Promise<MergeRequestDetail> {
    const base = `projects/${projectId(path)}/merge_requests/${iid}`;
    const [detail, approvals, diffs] = await Promise.all([
        client.api<GitlabMergeRequest>(base, { host }),
        optional(client.api<Approvals>(`${base}/approvals`, { host })),
        optional(client.api<MergeRequestDetail["diffs"]>(`${base}/diffs`, { host, fields: { per_page: 100 } })),
    ]);
    return {
        ...detail,
        approvals,
        approvalRules: Boolean(approvals && typeof approvals.approvals_required === "number"),
        diffs: Array.isArray(diffs) ? diffs : [],
    };
}

export async function fetchMergeRequestDiscussions(client: GlabClient, host: string, path: string, iid: number): Promise<NonNullable<MergeRequestDetail["discussions"]>> {
    const discussions = await optional(
        client.api<NonNullable<MergeRequestDetail["discussions"]>>(`projects/${projectId(path)}/merge_requests/${iid}/discussions`, {
            host,
            fields: { per_page: 50 },
        }),
    );
    return Array.isArray(discussions) ? discussions : [];
}

/** Pipelines of a branch, newest first. */
export async function listPipelines(client: GlabClient, host: string, path: string, ref: string, limit = 5): Promise<GitlabPipelineSummary[]> {
    const pipelines = await client.api<GitlabPipelineSummary[]>(`projects/${projectId(path)}/pipelines`, {
        host,
        fields: { ref, per_page: limit, order_by: "id", sort: "desc" },
    });
    return Array.isArray(pipelines) ? pipelines : [];
}

export interface PipelineSnapshot {
    pipeline: GitlabPipelineSummary | null;
    jobs: GitlabJob[];
    /** True while the pipeline can still change, which is the only time polling helps. */
    active: boolean;
}

export async function fetchPipeline(client: GlabClient, host: string, path: string, pipelineId: number): Promise<PipelineSnapshot> {
    const base = `projects/${projectId(path)}/pipelines/${pipelineId}`;
    const [pipeline, jobs] = await Promise.all([
        client.api<GitlabPipelineSummary>(base, { host }),
        client.api<GitlabJob[]>(`${base}/jobs`, { host, fields: { per_page: 100 } }),
    ]);
    return {
        pipeline,
        jobs: Array.isArray(jobs) ? jobs : [],
        active: isPipelineActive(pipeline?.status),
    };
}

/**
 * The tail of a job's log.
 *
 * `trace` answers with plain text, not JSON, so it is read through `raw()`; the host caps a command
 * at about ten megabytes, and a long log is mostly noise before the failure — the tail is the part
 * worth showing.
 */
export async function fetchJobTrace(client: GlabClient, host: string, path: string, jobId: number, lines = 80): Promise<string> {
    const text = await client.raw(`projects/${projectId(path)}/jobs/${jobId}/trace`, { host });
    const all = text.split(/\r?\n/);
    return all.slice(Math.max(0, all.length - lines)).join("\n").trim();
}

/** Project facts: stars, forks, default branch, open issue count. */
export async function fetchProject(client: GlabClient, host: string, path: string): Promise<GitlabProject> {
    return client.api<GitlabProject>(`projects/${projectId(path)}`, { host });
}

/** How many merge requests of each state a project has, without paging the lists. */
export async function fetchMergeRequestCounts(client: GlabClient, host: string, path: string): Promise<{ opened: number; merged: number; closed: number }> {
    const query = `query($path: ID!) { project(fullPath: $path) { mergeRequests(state: opened) { count } merged: mergeRequests(state: merged) { count } closed: mergeRequests(state: closed) { count } } }`;
    const data = await client.graphql<{
        project?: { mergeRequests?: { count?: number }; merged?: { count?: number }; closed?: { count?: number } } | null;
    }>(query, { path }, { host });
    return {
        opened: data.project?.mergeRequests?.count ?? 0,
        merged: data.project?.merged?.count ?? 0,
        closed: data.project?.closed?.count ?? 0,
    };
}
