import { headerNumber } from "./glab-client";
import type { GlabClient } from "./glab-client";

export interface ProjectRow {
    id: number;
    /** Full `group/sub/project` path — what every project-scoped call needs. */
    path: string;
    name: string;
    namespace: string | null;
    webUrl?: string;
    lastActivityAt?: string;
    visibility?: string;
    archived: boolean;
}

export interface ProjectPage {
    items: ProjectRow[];
    /** True when the instance has more rows than this page. */
    hasMore: boolean;
    /** `X-Total` when the instance sends it. */
    total: number | null;
}

function toRow(raw: Record<string, unknown>): ProjectRow | null {
    const path = typeof raw.path_with_namespace === "string" ? raw.path_with_namespace : "";
    if (!path) return null;
    const namespace = typeof raw.namespace === "object" && raw.namespace ? (raw.namespace as { full_path?: string }).full_path : undefined;
    return {
        id: typeof raw.id === "number" ? raw.id : 0,
        path,
        name: typeof raw.name === "string" ? raw.name : (path.split("/").pop() ?? path),
        namespace: namespace ?? (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null),
        webUrl: typeof raw.web_url === "string" ? raw.web_url : undefined,
        lastActivityAt: typeof raw.last_activity_at === "string" ? raw.last_activity_at : undefined,
        visibility: typeof raw.visibility === "string" ? raw.visibility : undefined,
        archived: raw.archived === true,
    };
}

/**
 * The projects this account can see on one instance.
 *
 * The picker needs a real list, not just the folders someone happened to open before: on a fresh
 * install "recent" is empty, which reads as "no repositories found".
 */
export async function listProjects(
    client: GlabClient,
    host: string,
    options: { search?: string; page?: number; perPage?: number; membershipOnly?: boolean } = {},
): Promise<ProjectPage> {
    const perPage = options.perPage ?? 30;
    const page = options.page ?? 1;
    const fields: Record<string, string | number | undefined> = {
        search: options.search?.trim() || undefined,
        order_by: "last_activity_at",
        sort: "desc",
        per_page: perPage,
        page,
        simple: "true",
    };
    if (options.membershipOnly !== false) fields.membership = "true";
    const { body, headers } = await client.apiWithHeaders<Record<string, unknown>[]>("projects", { host, fields });
    const items = (Array.isArray(body) ? body : [])
        .map((raw) => toRow(raw))
        .filter((row): row is ProjectRow => row !== null);
    return { items, hasMore: items.length >= perPage, total: headerNumber(headers, "x-total") };
}
