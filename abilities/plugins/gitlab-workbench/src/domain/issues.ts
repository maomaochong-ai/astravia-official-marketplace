import type { GlabClient } from "./glab-client";
import { projectId } from "./instance";
import type { GitlabUser } from "./gitlab-types";

/** Issues, and the one scope that matters most on a workbench: what is assigned to me. */

export interface IssueRow {
    iid: number;
    title: string;
    state: "opened" | "closed";
    web_url?: string;
    updated_at?: string;
    labels: string[];
    author?: GitlabUser;
    assignees: GitlabUser[];
    user_notes_count?: number;
    references?: { full?: string; short?: string };
}

export interface IssueList {
    items: IssueRow[];
    /** Exact match count from `X-Total`. */
    total: number | null;
    hasMore: boolean;
    page: number;
}

function toIssue(raw: Record<string, unknown>): IssueRow {
    const assignees = Array.isArray(raw.assignees) ? (raw.assignees as GitlabUser[]) : [];
    return {
        iid: Number(raw.iid ?? 0),
        title: String(raw.title ?? ""),
        state: raw.state === "closed" ? "closed" : "opened",
        web_url: typeof raw.web_url === "string" ? raw.web_url : undefined,
        updated_at: typeof raw.updated_at === "string" ? raw.updated_at : undefined,
        labels: Array.isArray(raw.labels) ? (raw.labels as string[]).filter((label): label is string => typeof label === "string") : [],
        author: (raw.author ?? undefined) as IssueRow["author"],
        assignees,
        user_notes_count: typeof raw.user_notes_count === "number" ? raw.user_notes_count : 0,
        references: (raw.references ?? undefined) as IssueRow["references"],
    };
}

export async function listIssues(
    client: GlabClient,
    host: string,
    path: string,
    options: { scope?: "assigned_to_me" | "created_by_me" | "all"; state?: "opened" | "closed" | "all"; search?: string; page?: number; perPage?: number } = {},
): Promise<IssueList> {
    const perPage = options.perPage ?? 25;
    const page = options.page ?? 1;
    const { body, headers } = await client.apiWithHeaders<Record<string, unknown>[]>(`projects/${projectId(path)}/issues`, {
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
    const items = Array.isArray(body) ? body.map(toIssue) : [];
    const next = Number(headers["x-next-page"] ?? "");
    const total = Number(headers["x-total"] ?? "");
    return { items, total: Number.isFinite(total) ? total : null, hasMore: Number.isFinite(next) && next > page, page };
}

/** How many issues are open in the project, and how many of those are assigned to me. */
export async function fetchIssueCounts(client: GlabClient, host: string, path: string): Promise<{ opened: number; assignedToMe: number }> {
    const base = `projects/${projectId(path)}/issues`;
    const count = async (fields: Record<string, string>): Promise<number> => {
        const { headers } = await client.apiWithHeaders<unknown[]>(base, { host, fields: { ...fields, per_page: 1 } });
        const total = Number(headers["x-total"] ?? "");
        return Number.isFinite(total) ? total : 0;
    };
    const [opened, assignedToMe] = await Promise.all([count({ state: "opened" }), count({ state: "opened", scope: "assigned_to_me" })]);
    return { opened, assignedToMe };
}

/** Notes on an issue, oldest first — the order they were written in. */
export async function fetchIssueNotes(client: GlabClient, host: string, path: string, iid: number): Promise<Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string; system?: boolean }>> {
    const notes = await client
        .api<Array<{ id: number; body?: string; author?: { username?: string }; created_at?: string; system?: boolean }>>(`projects/${projectId(path)}/issues/${iid}/notes`, {
            host,
            fields: { per_page: 100, sort: "asc", order_by: "created_at" },
        })
        .catch(() => []);
    return Array.isArray(notes) ? notes : [];
}
