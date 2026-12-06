import type { GlabClient } from "./glab-client";

/** Repository browsing: the tree of one project at a ref, and a file's text. */
export interface TreeEntry {
    id: string;
    name: string;
    type: "tree" | "blob" | "commit";
    path: string;
    mode?: string;
}

export async function listTree(client: GlabClient, host: string, path: string, options: { path?: string; ref?: string; perPage?: number } = {}): Promise<TreeEntry[]> {
    const entries = await client.api<Array<Record<string, unknown>>>(
        `projects/${await client.projectRef(host, path)}/repository/tree`,
        { host, fields: { path: options.path || undefined, ref: options.ref || undefined, per_page: options.perPage ?? 100 } },
    );
    if (!Array.isArray(entries)) return [];
    return entries
        .map((entry) => ({
            id: String(entry.id ?? entry.path ?? ""),
            name: String(entry.name ?? ""),
            type: entry.type === "tree" ? ("tree" as const) : ("blob" as const),
            path: String(entry.path ?? ""),
            mode: typeof entry.mode === "string" ? entry.mode : undefined,
        }))
        .filter((entry) => entry.name)
        .sort((left, right) => (left.type === right.type ? left.name.localeCompare(right.name) : left.type === "tree" ? -1 : 1));
}

/** Above this the file is not worth showing in a panel; GitLab's blob endpoint has its own cap too. */
export const MAX_FILE_BYTES = 200_000;

/** Branch names of the project, most recently committed first. */
export async function listBranches(client: GlabClient, host: string, path: string, search?: string): Promise<string[]> {
    const body = await client
        .api<Array<Record<string, unknown>>>(`projects/${await client.projectRef(host, path)}/repository/branches`, {
            host,
            // 不要传 `order_by=updated`：实测本实例对它返回 500，整条请求被 catch 吞掉后会变成「没有分支」。
            fields: { search: search?.trim() || undefined, per_page: 100 },
        })
        .catch(() => []);
    return (Array.isArray(body) ? body : [])
        .map((entry) => (typeof entry.name === "string" ? entry.name : null))
        .filter((name): name is string => name !== null);
}

export interface FileText {
    content: string;
    truncated: boolean;
    binary: boolean;
}

export async function readRepositoryFile(client: GlabClient, host: string, path: string, filePath: string, ref?: string): Promise<FileText> {
    // `raw` returns the bytes as text; encode every segment so subfolders survive.
    const encoded = filePath.split("/").map(encodeURIComponent).join("%2F");
    const text = await client.raw(`projects/${await client.projectRef(host, path)}/repository/files/${encoded}/raw`, { host, fields: { ref: ref || "" } });
    const binary = /\u0000/.test(text.slice(0, 2000));
    if (binary) return { content: "", truncated: false, binary: true };
    if (text.length > MAX_FILE_BYTES) return { content: text.slice(0, MAX_FILE_BYTES), truncated: true, binary: false };
    return { content: text, truncated: false, binary: false };
}
