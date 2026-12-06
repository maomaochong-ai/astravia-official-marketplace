/** GitLab 的响应形状，只取本插件用到的字段。字段名保持 API 原样，换接口时不用改两遍。 */

export interface GitlabUser {
    id?: number;
    username: string;
    name?: string;
    avatar_url?: string | null;
}

export interface GitlabProjectRef {
    id?: number;
    name?: string;
    path_with_namespace?: string;
    web_url?: string;
}

/** `GET /todos` 的一条。`target` 在 Issue 上与 MR 上字段不同，按 `target_type` 收窄。 */
export interface GitlabTodo {
    id: number;
    action_name: string;
    state: string;
    target_type: string;
    project?: GitlabProjectRef;
    author?: GitlabUser;
    target?: { iid?: number; title?: string; state?: string; web_url?: string } | null;
    target_url?: string;
    body?: string;
    created_at?: string;
    updated_at?: string;
}

export interface GitlabMergeRequest {
    id: number;
    iid: number;
    title: string;
    description?: string | null;
    state: "opened" | "closed" | "locked" | "merged";
    draft?: boolean;
    work_in_progress?: boolean;
    web_url?: string;
    source_branch: string;
    target_branch: string;
    sha?: string;
    merge_status?: string;
    detailed_merge_status?: string;
    has_conflicts?: boolean;
    user_notes_count?: number;
    upvotes?: number;
    downvotes?: number;
    created_at?: string;
    updated_at: string;
    author?: GitlabUser;
    assignees?: GitlabUser[];
    reviewers?: GitlabUser[];
    labels?: string[];
    references?: { full?: string; short?: string };
    head_pipeline?: GitlabPipelineSummary | null;
    pipeline?: GitlabPipelineSummary | null;
}

export interface GitlabPipelineSummary {
    id: number;
    iid?: number;
    status: GitlabPipelineStatus;
    ref?: string;
    sha?: string;
    web_url?: string;
    source?: string;
    created_at?: string;
    updated_at?: string;
}

export interface GitlabJob {
    id: number;
    name: string;
    stage?: string;
    status: GitlabJobStatus;
    allow_failure?: boolean;
    duration?: number | null;
    web_url?: string;
    failure_reason?: string | null;
}

export interface GitlabProject {
    id: number;
    name: string;
    path_with_namespace: string;
    web_url: string;
    description?: string | null;
    default_branch?: string | null;
    star_count?: number;
    forks_count?: number;
    open_issues_count?: number;
    last_activity_at?: string;
    visibility?: string;
    namespace?: { full_path?: string; name?: string };
}

/**
 * GitLab 的流水线状态。
 *
 * 保留原样而不是折算成「成功/失败」：`manual` / `skipped` / `blocked` 各自有含义，
 * 折算完就只剩猜。
 */
export type GitlabPipelineStatus =
    | "created"
    | "waiting_for_resource"
    | "preparing"
    | "pending"
    | "running"
    | "success"
    | "failed"
    | "canceled"
    | "skipped"
    | "manual"
    | "scheduled";

export type GitlabJobStatus = GitlabPipelineStatus;

const PIPELINE_FAILURE: ReadonlySet<string> = new Set(["failed", "canceled"]);
const PIPELINE_RUNNING: ReadonlySet<string> = new Set(["created", "waiting_for_resource", "preparing", "pending", "running", "scheduled"]);
const PIPELINE_OK: ReadonlySet<string> = new Set(["success", "skipped", "manual"]);

export type PipelineTone = "ok" | "running" | "failed" | "neutral";

/**
 * 流水线状态 → 界面的四种语气。
 *
 * `manual` / `skipped` 归 `neutral`，不是 `ok`：一个全部手动作业的流水线并没有真的跑过，
 * 画成绿色会让人以为它验证过了。
 */
export function pipelineTone(status: string | null | undefined): PipelineTone {
    if (!status) return "neutral";
    if (PIPELINE_FAILURE.has(status)) return "failed";
    if (PIPELINE_RUNNING.has(status)) return "running";
    if (PIPELINE_OK.has(status)) return status === "success" ? "ok" : "neutral";
    return "neutral";
}

/** 这条流水线还会不会变：只有它还会变时轮询才有意义。 */
export function isPipelineActive(status: string | null | undefined): boolean {
    return Boolean(status && PIPELINE_RUNNING.has(status));
}
