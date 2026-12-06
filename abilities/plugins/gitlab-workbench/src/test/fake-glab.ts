import type { CommandRunner } from "../domain/glab-client";

type Json = unknown;

export interface FakeGlab {
    run: CommandRunner;
    calls: Array<{ file: string; args: string[]; cwd?: string }>;
    /** `host:path`（小写）→ 该项目的假数据；没有的项目按 404 处理。 */
    projects: Record<string, FakeProject>;
    /** 每个实例的登录状态。 */
    authenticated: Record<string, boolean>;
    /** 让下一次 API 调用以这个 stderr 失败（模拟 401 / 403 / 429 / 500）。 */
    fail?: { stderr: string };
    /** 只让某一个实例失败：stderr 可以直接写 `401 Unauthorized` 这类状态行。 */
    failByHost?: Record<string, string>;
    /** `git remote -v` 的输出，按目录。 */
    remotes: Record<string, string>;
}

export interface FakeProject {
    /** `/todos` 返回的待办。 */
    todos: Json[];
    /** `/merge_requests` 的条目，按 `state` / `scope` / `source_branch` 过滤。 */
    mergeRequests: Json[];
    /** `/merge_requests/:iid` 的详情，缺省用列表里的那条。 */
    details?: Record<number, Json>;
    /** `/merge_requests/:iid/pipelines`。 */
    pipelines?: Record<number, Json[]>;
    /** `/pipelines/:id/jobs`。 */
    jobs?: Record<number, Json[]>;
    /** `/pipelines/:id` 的详情。 */
    pipelineDetail?: Record<number, Json>;
    /** `gitlab_inbox` 等需要项目自身统计时用。 */
    project?: Json;
}

const ok = (stdout: unknown) => ({ stdout: JSON.stringify(stdout), stderr: "", exitCode: 0 });

function value(args: string[], name: string): string | undefined {
    const index = args.findIndex((arg) => arg === `-f` || arg === `-F`);
    for (let i = index; i >= 0 && i < args.length; i += 1) {
        const arg = args[i];
        if (arg !== "-f" && arg !== "-F") continue;
        const pair = args[i + 1] ?? "";
        const [key, ...rest] = pair.split("=");
        if (key === name) return rest.join("=");
    }
    // 后面的 -f 覆盖前面的：倒着找更接近 glab 的行为。
    const fields: Record<string, string> = {};
    for (let i = 0; i < args.length - 1; i += 1) {
        if (args[i] !== "-f" && args[i] !== "-F") continue;
        const [key, ...rest] = (args[i + 1] ?? "").split("=");
        if (key) fields[key] = rest.join("=");
    }
    return fields[name];
}

function flag(args: string[], name: string): string | undefined {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
}

/** 按 `state` / `scope` / `source_branch` 过滤列表，与 GitLab 语义一致的最小实现。 */
function filterMergeRequests(items: Json[], args: string[], viewer: string): Json[] {
    const state = value(args, "state");
    const scope = value(args, "scope");
    const sourceBranch = value(args, "source_branch");
    return items.filter((item) => {
        const mr = item as Record<string, unknown>;
        if (state && mr.state !== state) return false;
        if (sourceBranch && mr.source_branch !== sourceBranch) return false;
        if (scope === "assigned_to_me" && (mr.assignees as Array<{ username: string }> | undefined)?.every((a) => a.username !== viewer)) return false;
        if (scope === "reviews_for_me" && (mr.reviewers as Array<{ username: string }> | undefined)?.every((r) => r.username !== viewer)) return false;
        if (scope === "created_by_me" && (mr.author as { username?: string } | undefined)?.username !== viewer) return false;
        return true;
    });
}

function paginate(items: Json[], args: string[]): Json[] {
    const perPage = Number(value(args, "per_page") ?? 20);
    const page = Number(value(args, "page") ?? 1);
    const start = (page - 1) * perPage;
    return items.slice(start, start + perPage);
}

/**
 * A scripted `glab` that answers the endpoints this plugin uses.
 *
 * 存在的理由：`domain/` 那十几个文件全部是对 GitLab 的方言映射，没有这一层，任何端点的
 * 改动都只能靠真机验证。它按真实 REST 的形状返回（分页、状态过滤、404），所以「忘了传
 * `scope` 却以为过滤生效了」这类错误会在这里红。
 */
export function createFakeGlab(viewer = "octo"): FakeGlab {
    const fake: FakeGlab = {
        calls: [],
        projects: {},
        authenticated: { "gitlab.com": true },
        remotes: {},
        run: async (file, args, options) => {
            fake.calls.push({ file, args, cwd: options?.cwd });

            if (file === "git") {
                if (args[0] === "--version") {
                    const cwd = options?.cwd;
                    if (cwd && !fake.remotes[cwd]) throw Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" });
                    return ok("git version 2.47.0\n".trim());
                }
                if (args[0] === "remote") {
                    const remotes = options?.cwd ? fake.remotes[options.cwd] : undefined;
                    return remotes
                        ? { stdout: remotes, stderr: "", exitCode: 0 }
                        : { stdout: "", stderr: "not a git repo", exitCode: 128 };
                }
                return { stdout: "", stderr: "", exitCode: 0 };
            }

            if (file !== "glab") return { stdout: "", stderr: "", exitCode: 1 };

            if (args[0] === "auth" && args[1] === "status") {
                const host = flag(args, "--hostname") ?? "gitlab.com";
                return fake.authenticated[host]
                    ? { stdout: `${host}\n  ✓ Logged in\n`, stderr: "", exitCode: 0 }
                    : { stdout: "", stderr: "not logged in to this host", exitCode: 1 };
            }

            if (args[0] === "repo" && args[1] === "clone") return { stdout: "", stderr: "", exitCode: 0 };

            if (args[0] === "api" && args[1] === "graphql") {
                const query = args.find((arg) => arg.startsWith("query=")) ?? "";
                if (query.includes("mergeRequests")) {
                    const project = Object.values(fake.projects)[0];
                    return ok({ data: { project: { mergeRequests: { count: project?.mergeRequests.length ?? 0 } } } });
                }
                return ok({ data: {} });
            }

            if (args[0] !== "api") return { stdout: "", stderr: "", exitCode: 1 };

            const host = flag(args, "--hostname") ?? "gitlab.com";
            // 单个实例挂在（未登录 / 403 / 429），其余实例照常——这是多实例下最常见的一种失败。
            const hostFailure = fake.failByHost?.[host];
            if (hostFailure) return { stdout: "", stderr: hostFailure, exitCode: 1 };
            if (fake.fail) return { stdout: "", stderr: fake.fail.stderr, exitCode: 1 };

            const rawPath = (args[1] ?? "").split("?")[0] ?? "";
            const segments = rawPath.split("/").filter(Boolean).map((segment) => decodeURIComponent(segment));

            // `/todos`：跨项目，但**按实例**——不同 host 的凭据看到的是不同的待办。
            if (segments[0] === "todos") {
                const all = Object.entries(fake.projects)
                    .filter(([key]) => key.startsWith(`${host}:`))
                    .flatMap(([, project]) => project.todos);
                return ok(paginate(all, args));
            }

            // `/projects/<id>/...`
            if (segments[0] !== "projects") return { stdout: "", stderr: "404 Not Found", exitCode: 1 };
            const projectPath = (segments[1] ?? "").toLowerCase();
            const project = fake.projects[`${host}:${projectPath}`];
            if (!project) return { stdout: "", stderr: `404 Not Found`, exitCode: 1 };

            if (segments[2] === undefined) return ok(project.project ?? { path_with_namespace: projectPath, default_branch: "main" });

            if (segments[2] === "merge_requests" && segments[3] === undefined) {
                return ok(paginate(filterMergeRequests(project.mergeRequests, args, viewer), args));
            }
            if (segments[2] === "merge_requests" && segments[3] !== undefined) {
                const iid = Number(segments[3]);
                const base = project.mergeRequests.find((item) => (item as { iid?: number }).iid === iid);
                if (segments[4] === "pipelines") return ok(project.pipelines?.[iid] ?? []);
                const detail = project.details?.[iid] ?? base;
                return detail ? ok(detail) : { stdout: "", stderr: "404 Not Found", exitCode: 1 };
            }
            if (segments[2] === "pipelines" && segments[3] !== undefined) {
                const id = Number(segments[3]);
                if (segments[4] === "jobs") return ok(project.jobs?.[id] ?? []);
                return ok(project.pipelineDetail?.[id] ?? { id, status: "success" });
            }

            return ok([]);
        },
    };
    return fake;
}
