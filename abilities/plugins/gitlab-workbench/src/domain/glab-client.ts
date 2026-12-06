import { DEFAULT_HOST, normalizeHost } from "./instance";

/** The slice of `ctx.command.run` the workbench needs; tests pass a fake. */
export type CommandRunner = (
    file: string,
    args: string[],
    options?: { cwd?: string; timeoutMs?: number },
) => Promise<{ stdout: string; stderr: string; exitCode: number | null }>;

export type GlabErrorCode =
    | "not-installed"
    | "not-authenticated"
    | "not-found"
    | "forbidden"
    | "rate-limited"
    | "command-disabled"
    | "failed";

/** A `glab` / `git` failure the UI can explain: missing CLI, missing login, or an API error. */
export class GlabError extends Error {
    constructor(
        readonly code: GlabErrorCode,
        message: string,
        readonly stderr = "",
    ) {
        super(message);
        this.name = "GlabError";
    }
}

const TIMEOUT_MS = 60_000;
/** GitLab 的默认上限就是 100；再大也只会被截断。 */
export const PER_PAGE = 100;
/** 分页的硬上限：防止某个列表在误传滤条件时把整个实例都拉下来。 */
export const MAX_PAGES = 20;

function isMissingBinary(error: unknown): boolean {
    const text = error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ""}` : String(error);
    return /ENOENT|not found|no such file/i.test(text);
}

/** The host refuses commands the user switched off in the plugin's settings. */
function isCommandDisabled(error: unknown): boolean {
    return /command disabled|disabled by user|permission denied: agent\.command\.run/i.test(error instanceof Error ? error.message : String(error));
}

function classify(stderr: string): GlabErrorCode | null {
    if (/not logged in|no GitLab hosts|authentication required|initialise the CLI with|401|Unauthorized/i.test(stderr)) return "not-authenticated";
    if (/\b403\b|Forbidden|insufficient_scope/i.test(stderr)) return "forbidden";
    if (/\b404\b|Not Found|404 Not Found/i.test(stderr)) return "not-found";
    if (/\b429\b|Too Many Requests|rate limit/i.test(stderr)) return "rate-limited";
    return null;
}

/** 常见安装位置：装完 glab 后应用进程的 PATH 往往还没更新，只能自己找。 */
const WINDOWS_CANDIDATES = [
    "glab",
    String.raw`C:\Program Files\GitLab CLI\bin\glab.exe`,
    String.raw`C:\Program Files\glab\glab.exe`,
];

/**
 * 解析 `glab` 可执行文件。
 *
 * 用户在对话里让 AI 装好 glab 之后，Astravia 进程的 PATH 是启动时的快照，看不到新装的路径，
 * 于是 `glab` 仍然 ENOENT——面板一直说「没有安装」。这里先试 PATH 上的名字，再用 `where` /
 * `which` 问系统，最后看几个常见安装位置。解析结果缓存；重试时清缓存重新解析。
 */
/** 解析结果按 runner 身份缓存：测试与运行期各自独立，不会互相污染。 */
const RESOLVE_CACHE = new WeakMap<object, string | null>();

export interface ApiOptions {
    /** 实例主机名；缺省用客户端默认实例。 */
    host?: string;
    method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
    /** 查询参数（GET / DELETE）或请求体字段（其余方法）。值统一按字符串传。 */
    fields?: Record<string, string | number | boolean | undefined>;
    timeoutMs?: number;
}

/**
 * GitLab 客户端：所有网络访问都经用户自己的 `glab`。
 *
 * 插件不持有 token：登录由 `glab auth login` 完成，
 * 凭据留在 CLI 自己的配置里。多实例靠每次调用都带上 `--hostname`：不传时 `glab` 会按当前
 * 目录的 `git remote` 猜，猜错就会把 A 实例的数据读到 B 实例上。
 */
export class GlabClient {
    private readonly gitStarted = new Map<string, boolean>();

    constructor(
        private readonly run: CommandRunner,
        private readonly defaultHost: string = DEFAULT_HOST,
    ) {}

    /** 已经解析出的 glab 可执行文件；`null` 表示上次解析失败。 */
    private executable: { file: string } | null = null;
    private executableResolved = false;

    /** 强制重新解析（用户刚装好 glab 时调用）。 */
    forgetExecutable(): void {
        this.executable = null;
        this.executableResolved = false;
        RESOLVE_CACHE.delete(this.run as unknown as object);
    }

    /** Whether the previous `git` call in `cwd` got as far as starting the process. */
    didGitStart(cwd: string): boolean {
        return this.gitStarted.get(cwd) !== false;
    }

    /**
     * 找到能跑的 glab：PATH 名字 → 系统查找（where / which）→ 常见安装目录。
     *
     * 只有找到可执行文件才返回；都失败时返回 null，调用方按「未安装」处理。
     */
    async locate(): Promise<string | null> {
        if (this.executableResolved) return this.executable?.file ?? null;
        this.executableResolved = true;
        const cached = RESOLVE_CACHE.get(this.run as unknown as object);
        if (cached !== undefined) {
            this.executable = cached ? { file: cached } : null;
            return cached;
        }
        const works = async (file: string): Promise<boolean> => {
            try {
                return (await this.run(file, ["--version"], { timeoutMs: 8_000 })).exitCode === 0;
            } catch {
                return false;
            }
        };

        const candidates: string[] = [];
        if (await works("glab")) candidates.push("glab");
        if (!candidates.length) {
            const finder = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "where" : "which";
            try {
                const found = await this.run(finder, ["glab"], { timeoutMs: 8_000 });
                if (found.exitCode === 0) {
                    for (const line of found.stdout.split(/\r?\n/)) {
                        const file = line.trim();
                        if (file && !candidates.includes(file) && (await works(file))) candidates.push(file);
                    }
                }
            } catch {
                // `where` / `which` 不可用或未声明：继续用候选目录。
            }
        }
        for (const file of WINDOWS_CANDIDATES.slice(1)) {
            if (candidates.length) break;
            if (await works(file)) candidates.push(file);
        }
        const file = candidates[0] ?? null;
        RESOLVE_CACHE.set(this.run as unknown as object, file);
        this.executable = file ? { file } : null;
        return file;
    }

    /** `glab api <path>`（或 `glab api graphql`），返回解析后的 JSON。 */
    async api<T>(path: string, options: ApiOptions = {}): Promise<T> {
        const stdout = await this.invoke(path, options);
        return parseJson<T>(stdout);
    }

    /**
     * 翻页取全量。
     *
     * 不用 `--paginate`：它把多页 JSON 数组首尾相接输出，得到的不是一份合法 JSON；而 REST 的
     * `X-Total` 头要靠 `-i` 才有，`glab` 的参数在各版本间不稳。这里按 `page` 递增、直到某一页
     * 不满 `per_page` 为止——只依赖响应体，任何版本都成立。
     */
    async apiAll<T>(path: string, options: ApiOptions & { maxPages?: number } = {}): Promise<T[]> {
        const perPage = PER_PAGE;
        const limit = options.maxPages ?? MAX_PAGES;
        const all: T[] = [];
        for (let page = 1; page <= limit; page += 1) {
            const chunk = await this.api<T[]>(path, {
                ...options,
                fields: { ...options.fields, per_page: perPage, page },
            });
            if (!Array.isArray(chunk)) return all;
            all.push(...chunk);
            if (chunk.length < perPage) break;
        }
        return all;
    }

    /**
     * 同上，但把响应头一并返回。
     *
     * `-i` 让 GitLab 把状态行与 X-Total / X-Next-Page 一起输出：总数和「还有下一页」
     * 只能从这些头里拿，JSON 正文不含它们。按正文长度猜会让最后一页满页的列表多翻一次。
     */
    async apiWithHeaders<T>(path: string, options: ApiOptions = {}): Promise<{ body: T; headers: Record<string, string> }> {
        const args = this.argsFor(path, options);
        args.splice(2, 0, "-i");
        const text = await this.exec(args, "API", options.timeoutMs);
        const { headers, body } = splitHeaders(text);
        let parsed: T;
        try {
            parsed = JSON.parse(body) as T;
        } catch {
            throw new GlabError("failed", "GitLab returned a response that is not JSON");
        }
        return { body: parsed, headers };
    }

    /** 原样返回响应体：`/jobs/:id/trace` 这类端点返回纯文本，不是 JSON。 */
    async raw(path: string, options: ApiOptions = {}): Promise<string> {
        return this.invoke(path, options);
    }

    /**
     * 同上，但尽量解析成 JSON。
     *
     * 写操作的响应有的是对象、有的是空体（写完只给状态码），调用方只关心「没报错」，
     * 所以解析失败时返回原文而不是抛错。
     */
    async apiRaw(path: string, options: ApiOptions = {}): Promise<unknown> {
        const text = await this.invoke(path, options);
        try {
            return JSON.parse(text) as unknown;
        } catch {
            return text;
        }
    }


    /** 只取数量：拉一页就停。用于「有多少个打开的 MR」这类计数。 */
    async count(path: string, options: ApiOptions = {}): Promise<number> {
        const page = await this.api<unknown[]>(path, { ...options, fields: { ...options.fields, per_page: PER_PAGE, page: 1 } });
        return Array.isArray(page) ? page.length : 0;
    }

    /** `glab api graphql`：计数与跨资源查询走这里，REST 的列表接口不适合做汇总。 */
    async graphql<T>(query: string, variables: Record<string, string | number> = {}, options: { host?: string } = {}): Promise<T> {
        const args = ["api", "graphql", "-f", `query=${query}`];
        for (const [name, value] of Object.entries(variables)) {
            args.push(typeof value === "number" ? "-F" : "-f", `${name}=${value}`);
        }
        args.push("--hostname", normalizeHost(options.host ?? this.defaultHost) ?? DEFAULT_HOST);
        const parsed = parseJson<{ data?: T; errors?: Array<{ message: string }> }>(await this.exec(args, "API"));
        if (parsed.errors?.length) throw new GlabError("failed", parsed.errors.map((error) => error.message).join("; "));
        if (!parsed.data) throw new GlabError("failed", "GitLab returned no data");
        return parsed.data;
    }

    /** `glab auth status --hostname <host>`：这个实例是否登录过。 */
    async isAuthenticated(host?: string): Promise<boolean> {
        const args = ["auth", "status", "--hostname", normalizeHost(host ?? this.defaultHost) ?? DEFAULT_HOST];
        try {
            const result = await this.run((await this.locate()) ?? "glab", args, { timeoutMs: 20_000 });
            return result.exitCode === 0;
        } catch (error) {
            if (isCommandDisabled(error)) throw new GlabError("command-disabled", "Running glab is turned off for this plugin");
            // 没装 CLI 与没登录是两件事：前者要提示安装，后者要提示登录。
            if (isMissingBinary(error)) throw new GlabError("not-installed", "GitLab CLI (glab) is not installed");
            return false;
        }
    }

    /**
     * 登录之后的真实检查：这个账号能不能读到项目。
     *
     * `glab auth status` 只说明本地存了凭据，不说明凭据还有效、网络能通、账号有项目权限。
     * 自建实例常挂在 VPN 后面，这一步能立刻把「没登录」「token 过期」「网络不通」分开。
     */
    async verifyAccess(host?: string): Promise<{ projects: number; error?: GlabError }> {
        try {
            const { headers } = await this.apiWithHeaders<unknown[]>("projects", {
                host,
                fields: { membership: "true", per_page: 1, simple: "true" },
            });
            const total = Number(headers["x-total"] ?? "");
            return { projects: Number.isFinite(total) ? total : 0 };
        } catch (error) {
            return { projects: 0, error: error instanceof GlabError ? error : new GlabError("failed", String(error)) };
        }
    }

    /** `glab repo clone <path> <target> --hostname <host>`。宿主把单条命令限制在约两分钟。 */
    async cloneRepo(projectPath: string, target: string, host?: string): Promise<void> {
        const args = ["repo", "clone", projectPath, target, "--hostname", normalizeHost(host ?? this.defaultHost) ?? DEFAULT_HOST];
        await this.exec(args, "CLONE", 120_000);
    }

    /** Runs git; resolves stdout or `null` when git exits non-zero (e.g. not a repository). */
    async git(args: string[], cwd: string): Promise<string | null> {
        try {
            const result = await this.run("git", args, { cwd, timeoutMs: 15_000 });
            this.gitStarted.set(cwd, true);
            return result.exitCode === 0 ? result.stdout.trim() : null;
        } catch {
            this.gitStarted.set(cwd, false);
            return null;
        }
    }

    /** Whether `path` is an existing directory, on every platform. */
    async directoryExists(path: string): Promise<boolean> {
        const version = async (cwd?: string) => {
            try {
                return (await this.run("git", ["--version"], { cwd, timeoutMs: 10_000 })).exitCode === 0;
            } catch {
                return false;
            }
        };
        if (await version(path)) return true;
        if (!(await version())) throw new GlabError("failed", "Git is not installed or cannot run");
        return false;
    }

    private async invoke(path: string, options: ApiOptions): Promise<string> {
        return this.exec(this.argsFor(path, options), options.method ?? "GET", options.timeoutMs);
    }

    /** 一条 API 调用的命令行：路径、主机、方法、字段。 */
    private argsFor(path: string, options: ApiOptions): string[] {
        const args = ["api", path, "--hostname", normalizeHost(options.host ?? this.defaultHost) ?? DEFAULT_HOST];
        const method = options.method ?? "GET";
        if (method !== "GET") args.push("--method", method);
        for (const [key, value] of Object.entries(options.fields ?? {})) {
            if (value === undefined) continue;
            // GET / DELETE 的字段是查询串；其余方法进请求体。两者都用 `-f`：`-F` 会把
            // 形如 `true` / `1` 的字面量转成 JSON 类型，而 GitLab 的多数参数要的是字符串。
            args.push("-f", `${key}=${String(value)}`);
        }
        return args;
    }

    private async exec(args: string[], what: string, timeoutMs = TIMEOUT_MS): Promise<string> {
        const file = (await this.locate()) ?? "glab";
        let result: Awaited<ReturnType<CommandRunner>>;
        try {
            result = await this.run(file, args, { timeoutMs });
        } catch (error) {
            if (isCommandDisabled(error)) throw new GlabError("command-disabled", "Running glab is turned off for this plugin");
            if (isMissingBinary(error)) {
                this.forgetExecutable();
                throw new GlabError("not-installed", "GitLab CLI (glab) is not installed");
            }
            throw error;
        }
        if (result.exitCode === 0) return result.stdout;
        const stderr = result.stderr.trim();
        const code = classify(stderr);
        if (code) {
            const message =
                code === "not-authenticated"
                    ? "GitLab CLI is not logged in for this instance"
                    : code === "forbidden"
                        ? "This token cannot access that resource"
                        : code === "not-found"
                            ? `${what}: not found`
                            : "GitLab is rate limiting this plugin";
            throw new GlabError(code, message, stderr);
        }
        throw new GlabError("failed", stderr || `glab exited with code ${String(result.exitCode)} for ${what}`, stderr);
    }
}

function parseJson<T>(stdout: string): T {
    try {
        return JSON.parse(stdout) as T;
    } catch {
        throw new GlabError("failed", "GitLab returned a response that is not JSON");
    }
}

/**
 * `glab api -i` 的输出：状态行 + 响应头 + 空行 + 正文。
 *
 * JSON 正文里的换行是转义序列，不会出现真的空行，所以按第一个空行切分是安全的。
 */
export function splitHeaders(text: string): { headers: Record<string, string>; body: string } {
    const separator = /\r?\n\r?\n/.exec(text);
    if (!separator || separator.index === undefined) return { headers: {}, body: text };
    const headers: Record<string, string> = {};
    for (const line of text.slice(0, separator.index).split(/\r?\n/)) {
        const cut = line.indexOf(":");
        if (cut > 0) headers[line.slice(0, cut).trim().toLowerCase()] = line.slice(cut + 1).trim();
    }
    return { headers, body: text.slice(separator.index + separator[0].length) };
}
