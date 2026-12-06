import { DEFAULT_HOST, normalizeHost } from "./instance";

/** The slice of `ctx.command.run` the workbench needs; tests pass a fake. */
export type CommandRunner = (
    file: string,
    args: string[],
    options?: { cwd?: string; timeoutMs?: number; env?: Record<string, string> },
) => Promise<{ stdout: string; stderr: string; exitCode: number | null }>;

export type GlabErrorCode =
    | "not-installed"
    | "not-authenticated"
    /** 401 且 GitLab 明确说 token 失效 / 被撤销：重新登录即可，不用重装。 */
    | "token-invalid"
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
    // 令牌过期 / 被撤销是「重新登录」，不是「没装 CLI」，也不是「没登录过」。
    if (/invalid_token|Token was revoked|token.*(expired|revoked)/i.test(stderr)) return "token-invalid";
    if (/not logged in|no GitLab hosts|authentication required|initialise the CLI with|401|Unauthorized/i.test(stderr)) return "not-authenticated";
    if (/\b403\b|Forbidden|insufficient_scope/i.test(stderr)) return "forbidden";
    if (/\b404\b|Not Found|404 Not Found/i.test(stderr)) return "not-found";
    if (/\b429\b|Too Many Requests|rate limit/i.test(stderr)) return "rate-limited";
    return null;
}

/** 系统级安装位置；winget 的 per-user 安装写在 HOME 下面，见 candidatesFromHome()。 */
const WINDOWS_SYSTEM_CANDIDATES = [
    String.raw`C:\Program Files\GitLab CLI\bin\glab.exe`,
    String.raw`C:\Program Files\glab\glab.exe`,
    String.raw`C:\ProgramData\chocolatey\bin\glab.exe`,
];

const UNIX_CANDIDATES = ["/usr/local/bin/glab", "/opt/homebrew/bin/glab", "/usr/bin/glab"];

/**
 * 装完 glab 后，Astravia 进程的 PATH 还是启动时的快照，`glab` 与 `where glab` 都会失败。
 *
 * winget 默认把 glab 装到 `%LOCALAPPDATA%\Programs\glab\glab.exe`，那个目录只写在用户
 * 环境变量里，所以这里按 HOME 拼出真实路径。HOME 从 `git config --global --list
 * --show-origin` 的文件头拿——`git` 是本插件已声明的命令，这是唯一不依赖进程环境变量的来源。
 */
function candidatesFromHome(home: string, windows: boolean): string[] {
    if (windows) {
        // git 交回来的是正斜杠（`C:/Users/me`），Windows 路径要反斜杠。
        const root = home.replace(/\//g, "\\").replace(/\\+$/, "");
        const local = `${root}\\AppData\\Local`;
        return [
            `${local}\\Programs\\glab\\glab.exe`,
            `${local}\\Programs\\GitLab CLI\\glab.exe`,
            `${local}\\Programs\\GitLab CLI\\bin\\glab.exe`,
            `${local}\\Microsoft\\WinGet\\Links\\glab.exe`,
            `${root}\\scoop\\shims\\glab.exe`,
        ];
    }
    const root = home.replace(/\\/g, "/").replace(/\/+$/, "");
    return [`${root}/.local/bin/glab`, `${root}/bin/glab`];
}

/** 从 `file:C:/Users/me/.gitconfig<TAB>user.name=me` 这样的来源行里取出家目录。 */
function homeFromGitConfig(text: string): string | null {
    for (const raw of text.split(/\r?\n/)) {
        // 去掉来源标记后面的 `key=value`；路径本身不含制表符。
        const line = raw.split("\t")[0]?.trim() ?? "";
        const match = /^file:(.+?)\/?\.gitconfig$/i.exec(line);
        if (match?.[1]) return match[1].replace(/\\/g, "/");
    }
    return null;
}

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

    /** 用户在设置里手填的 glab 路径；填了就先试它。 */
    private preferredPath: string | null = null;

    /**
     * 上一次定位失败的原因（未声明 / 命令被关 / 到处都没有）。
     *
     * 三种情况的处置完全不同：重装插件、去设置里打开、或去装 CLI。界面必须能区分。
     */
    private lastFailure: string | null = null;

    /** 上一次探测失败的原因，用于把「未找到」讲清楚。 */
    describeLastFailure(): string | null {
        return this.lastFailure;
    }

    setPreferredPath(path: string | null): void {
        const next = path?.trim() || null;
        if (next === this.preferredPath) return;
        this.preferredPath = next;
        this.forgetExecutable();
    }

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
     * 找到能跑的 glab。
     *
     * 关键约束：宿主的 `command.run` 只放行 plugin.json 里声明过的**命令名**（glab / git / where /
     * which / cmd / sh），绝对路径不在白名单里，直接 `run("C:\\…\\glab.exe")` 会被拒绝。所以：
     *   - 名字（`glab`）直接跑；
     *   - 绝对路径经 shell 跑（`cmd /c "…\glab.exe" --version` / `sh -c '…/glab --version'`）。
     * 也只有 shell 能告诉用户环境里 `%LOCALAPPDATA%` 是什么——进程自己的 PATH 是启动快照。
     */
    async locate(): Promise<string | null> {
        if (this.executableResolved) return this.executable?.file ?? null;
        this.executableResolved = true;
        this.lastFailure = null;
        const cached = RESOLVE_CACHE.get(this.run as unknown as object);
        if (cached !== undefined) {
            this.executable = cached ? { file: cached } : null;
            return cached;
        }

        const tried = new Set<string>();
        let found: string | null = null;
        const attempt = async (file: string): Promise<void> => {
            if (found || !file || tried.has(file)) return;
            tried.add(file);
            if (await this.canRun(file)) found = file;
        };

        // 1. 用户手填的路径优先。
        if (this.preferredPath) await attempt(this.preferredPath);
        // 2. PATH 上的名字。用 `glab` 而不是 `glab.exe`：清单声明的是 `glab`，宿主门禁按字符串
        //    精确匹配；Windows 下 cross-spawn 会按 PATHEXT 找到 glab.exe。
        await attempt("glab");
        // 3. 问系统要路径（where / which 也是声明过的命令）。
        if (!found) {
            for (const file of await this.lookupOnPath()) await attempt(file);
        }
        // 4. 按环境变量拼出 per-user 安装位置：winget 装在 %LOCALAPPDATA%\Microsoft\WinGet\Links。
        if (!found) {
            const home = await this.environmentHome();
            if (home) {
                for (const windowsLayout of this.windowsShell ? [true, false] : [false, true]) {
                    for (const file of candidatesFromHome(home, windowsLayout)) await attempt(file);
                }
            }
        }
        // 5. 系统级目录。
        if (!found) {
            const order = this.windowsShell ? [...WINDOWS_SYSTEM_CANDIDATES, ...UNIX_CANDIDATES] : [...UNIX_CANDIDATES, ...WINDOWS_SYSTEM_CANDIDATES];
            for (const file of order) await attempt(file);
        }

        RESOLVE_CACHE.set(this.run as unknown as object, found);
        this.executable = found ? { file: found } : null;
        return found;
    }

    /** 这个名字/路径能不能跑起来（`--version` 退出码 0）。 */
    private async canRun(file: string): Promise<boolean> {
        try {
            return (await this.execFile(file, ["--version"], 8_000)).exitCode === 0;
        } catch (error) {
            // 保留第一条真实原因：它比后面一串 ENOENT 更有信息量。
            const message = error instanceof Error ? error.message : String(error);
            this.lastFailure = this.lastFailure ?? message;
            return false;
        }
    }

    /** `where glab.exe` / `which glab` 的输出。 */
    private async lookupOnPath(): Promise<string[]> {
        const finder = this.windowsShell ? "where" : "which";
        const target = this.windowsShell ? "glab.exe" : "glab";
        try {
            const result = await this.run(finder, [target], { timeoutMs: 8_000 });
            if (result.exitCode !== 0) return [];
            return result.stdout
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean);
        } catch {
            return [];
        }
    }

    /**
     * `%LOCALAPPDATA%` / `$HOME`。
     *
     * 只能问 shell 要：renderer 里没有 `process.env`，而进程的 PATH/环境都是启动快照。
     */
    private async environmentHome(): Promise<string | null> {
        try {
            const command = this.windowsShell ? "echo %LOCALAPPDATA%" : "printf %s \"$HOME\"";
            const result = await this.run(this.windowsShell ? "cmd" : "sh", [this.windowsShell ? "/c" : "-c", command], { timeoutMs: 8_000 });
            const value = result.stdout.trim();
            if (result.exitCode !== 0 || !value || value.includes("%LOCALAPPDATA%")) return null;
            // Windows 上拿到的是 `<home>\AppData\Local`，向上退一级就是 home。
            return this.windowsShell ? value.replace(/[\\/]AppData[\\/]Local$/i, "").replace(/\\/g, "/") : value;
        } catch {
            return null;
        }
    }

    /**
     * 跑一个可执行文件。
     *
     * 宿主的 `command.run` 只认声明过的**命令名**，绝对路径会被拒，所以三条路按顺序：
     *  1. 名字 → 直接跑（PATH 里就有它时最快）；
     *  2. 绝对路径 → 经 `cmd /c` / `sh -c`（需要用户允许运行 shell）；
     *  3. shell 被禁时 → 用名字跑，只把该目录放进子进程的 `PATH`（cross-spawn 按 env.PATH 查找）。
     */
    private async execFile(file: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
        const hasPath = file.includes("/") || file.includes("\\");
        if (!hasPath) return this.run(file, args, { timeoutMs });
        try {
            return await this.run(this.windowsShell ? "cmd" : "sh", shellArgs(file, args, this.windowsShell), { timeoutMs });
        } catch (error) {
            if (!isCommandDisabled(error)) throw error;
            // 用户没允许运行 cmd/sh：退回到「把目录塞进 PATH，按名字跑」。
            const dir = file.slice(0, Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")));
            if (!dir) throw error;
            // 用声明的名字 `glab` 跑，把所在目录放进 PATH，让 cross-spawn 按 PATHEXT 找到它。
            return this.run("glab", args, { env: { PATH: dir }, timeoutMs });
        }
    }

    /** 这次解析用的是不是 Windows 的 shell（cmd）而不是 POSIX sh。 */
    private get windowsShell(): boolean {
        return typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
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
            const result = await this.execFile((await this.locate()) ?? "glab", args, 20_000);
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
    async verifyAccess(host?: string): Promise<{ projects: number; exact: boolean; error?: GlabError }> {
        try {
            const { body, headers } = await this.apiWithHeaders<unknown[]>("projects", {
                host,
                fields: { membership: "true", per_page: 1, simple: "true" },
            });
            // gitlab.com 对大的集合不再发 X-Total（实测缺失），这时只有「这一页有几条」可用。
            // 报 0 会让「登录成功但显示 0 个项目」看上去像没登录。
            const total = headerNumber(headers, "x-total");
            return { projects: total ?? (Array.isArray(body) ? body.length : 0), exact: total !== null };
        } catch (error) {
            return { projects: 0, exact: false, error: error instanceof GlabError ? error : new GlabError("failed", String(error)) };
        }
    }

    /**
     * 用 Personal Access Token 登录一个实例。
     *
     * 为什么不让用户去终端跑 `glab auth login`：自建实例的浏览器 OAuth 回调常常走不通
     * （VPN、内网 DNS、issuer 与站点域名不一致），而 CLI 是交互式的，插件也没法替它回车。
     * 这里走 `--token`：插件给出授权页链接，用户建一个 token 粘进来，CLI 把它存进自己的配置，
     * 插件全程不保存它。
     *
     * 注意 token 会出现在命令行参数里（宿主把 argv 传给进程），但不会进日志、不进存储、
     * 也不回传给界面。
     */
    async loginWithToken(host: string, token: string): Promise<{ ok: boolean; message: string }> {
        const trimmed = token.trim();
        if (!trimmed) return { ok: false, message: "Empty token" };
        const normalized = normalizeHost(host) ?? DEFAULT_HOST;
        try {
            await this.exec(["auth", "login", "--hostname", normalized, "--token", trimmed], "LOGIN", 30_000);
        } catch (error) {
            // 带上 CLI 的原话：token 无效/缺 scope 时，是 stderr 说清了原因，而不是我们的分类名。
            const detail = error instanceof GlabError ? (error.stderr.trim() || error.message) : String(error);
            return { ok: false, message: detail };
        }
        // 登录成功也要真读一次：token 可能缺少 api scope，或账号在这个实例上没有项目。
        const access = await this.verifyAccess(normalized);
        if (access.error) return { ok: false, message: access.error.stderr.trim() || access.error.message };
        return { ok: true, message: `${access.projects} project(s)` };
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
            result = await this.execFile(file, args, timeoutMs);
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
                code === "token-invalid"
                    ? "The GitLab token for this instance is no longer valid"
                    : code === "not-authenticated"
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
/**
 * 一个数字响应头，缺失时返回 `null`。
 *
 * 直接 `Number(headers[name] ?? "")` 会把「没有这个头」算成 0 —— gitlab.com 对大的集合
 * 就不发 X-Total，于是「可见 0 个项目」看起来像没登录。缺与 0 必须分开。
 */
export function headerNumber(headers: Record<string, string>, name: string): number | null {
    const raw = headers[name.toLowerCase()];
    if (raw === undefined || raw.trim() === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
}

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

/**
 * 把「可执行文件 + 参数」翻译成 shell 的 argv。
 *
 * Windows 必须**逐个参数**传：`cmd /c <file> <args…>` 交给 libuv 去转义，带空格的路径
 * 会自动加引号。自己拼成一条带引号的字符串（`cmd /c "\"C:\a b\x.exe\" --version"`）反而
 * 会被 cmd 当成字面量 `\"C:…\"`，报「不是内部或外部命令」——实测过。
 *
 * POSIX 的 `sh -c` 只接受一条命令串，所以这里自己按单引号规则引用。
 */
function shellArgs(file: string, args: readonly string[], windows: boolean): string[] {
    if (windows) return ["/c", file, ...args];
    const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
    return ["-c", [file, ...args].map(quote).join(" ")];
}
