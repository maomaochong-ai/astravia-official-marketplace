/**
 * 实例与项目路径：GitLab 的标识与「一个路径就是仓库」的模型不同，差别都收在这里。
 *
 * - 一份配置里可以同时有 gitlab.com 和自建主机，所有数据按 host 隔离；
 * - 项目路径允许两层以上命名空间（`group/subgroup/project`），不能像 `owner/name` 那样只切一刀；
 * - 自建实例常带端口（`gitlab.example.com:8443`），端口属于 host 的一部分。
 *
 * 这一层不做 IO，只把字符串变形成可比较的标识，好让缓存、凭据、远端探测共用同一套键。
 */

/** One GitLab deployment the user works with. */
export interface GitlabInstance {
    /** `gitlab.com` / `gitlab.example.com:8443`：小写、无协议、无路径、可带端口。 */
    host: string;
    /** 显示名，缺省等于 host。 */
    label: string;
}

/** 没有配置任何实例时的回落：官方 SaaS。 */
export const DEFAULT_HOST = "gitlab.com";

/**
 * 归一化主机名。
 *
 * 接受 `https://GitLab.Example.com:8443/group/proj`、`gitlab.com`、`git@host:g/p` 这些形态的
 * 前一段，输出 `host[:port]`。协议不影响标识：同一台机器 http 与 https 是同一个实例。
 *
 * `keepPort: false` 时丢端口——ssh 端口不是网站端口（见 `parseGitlabRemote`）。
 */
export function normalizeHost(raw: string, keepPort = true): string | null {
    let value = raw.trim();
    if (!value) return null;
    value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
    value = value.replace(/^[^@/]*@/, "");
    const host = value.split("/")[0]?.trim().toLowerCase();
    if (!host) return null;
    // 端口只在确实是数字时保留，避免把 `host:group` 这种 scp 写法误当端口。
    const [name, port] = host.split(":");
    if (!name) return null;
    return port && /^\d+$/.test(port) && keepPort ? `${name}:${port}` : name;
}

/** `host` without its port — what a URL is built from. */
export function hostName(host: string): string {
    return host.split(":")[0] ?? host;
}

/** `https://host/group/project` — the address a browser opens. */
export function webUrl(host: string, projectPath: string, suffix = ""): string {
    return `https://${host}/${projectPath.replace(/^\/+|\/+$/g, "")}${suffix}`;
}

export interface RemoteTarget {
    host: string;
    /** `group/subgroup/project`, 原样大小写（GitLab 显示用原文，比较时小写）。 */
    path: string;
}

/**
 * 解析一条 git remote 地址。
 *
 * 支持：`git@host:g/s/p.git`、`ssh://git@host:2222/g/s/p`、`https://host/g/s/p.git`、
 * `http://user:token@host/g/s/p`。`host` 参数给出时只接受该实例（同一个仓库在多个实例上同名是常态）。
 */
export function parseGitlabRemote(url: string, host?: string): RemoteTarget | null {
    const trimmed = url.trim();
    if (!trimmed) return null;

    // scp 形态：`git@host:path`（host 里没有 `/`）。先试它，否则 `ssh://` 会被下面的分支吃掉。
    // scp 写法的冒号后面是端口吗？不是——`git@host:group/proj` 的冒号就是路径分隔符。
    const scp = /^(?:[^@/]+@)?([^/:]+):(?!\/)(.+)$/.exec(trimmed);
    if (scp && !trimmed.includes("://")) {
        return buildTarget(scp[1]!, scp[2]!, host);
    }

    const scheme = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]+@)?([^/]+)\/(.+)$/i.exec(trimmed);
    if (!scheme) return null;
    const protocol = scheme[1]!.toLowerCase();
    return buildTarget(scheme[2]!, scheme[3]!, host, protocol === "http" || protocol === "https");
}

/**
 * `keepPort` 只对 http(s) 为真。
 *
 * 自建实例常用 `https://host:8443/…`，那里端口就是网站端口，必须留着；
 * 而 `ssh://git@host:2222/…` 的 2222 是 SSH 端口，网站仍然在 `https://host`，
 * 把它当实例标识会把同一台服务器裂成两个实例。
 */
function buildTarget(rawHost: string, rawPath: string, expectedHost?: string, keepPort = false): RemoteTarget | null {
    const parsedHost = normalizeHost(rawHost, keepPort);
    const path = normalizeProjectPath(rawPath);
    if (!parsedHost || !path) return null;
    if (expectedHost && parsedHost !== normalizeHost(expectedHost)) return null;
    return { host: parsedHost, path };
}

/** 去掉首尾斜杠、`.git` 后缀与重复分隔符；保留大小写。 */
export function normalizeProjectPath(raw: string): string {
    return raw
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .replace(/\.git$/i, "")
        .replace(/\/{2,}/g, "/");
}

/** `group/subgroup/project` → `{ namespace, name }`；命名空间可以有很多层。 */
export function splitProjectPath(path: string): { namespace: string | null; name: string } {
    const parts = normalizeProjectPath(path).split("/");
    const name = parts.pop() ?? "";
    return { namespace: parts.length ? parts.join("/") : null, name };
}

/** GitLab 的路径比较不区分大小写；同一路径必须以同一个键进缓存。 */
export function projectKey(host: string, path: string): string {
    return `${normalizeHost(host) ?? host}:${normalizeProjectPath(path).toLowerCase()}`;
}

/** 组（或用户命名空间）的键：`group` / `group/subgroup`。 */
export function namespaceKey(host: string, namespace: string): string {
    return `${normalizeHost(host) ?? host}:${namespace.toLowerCase()}`;
}

/**
 * URL 编码后的项目 ID，可直接拼进 `/projects/:id`。
 *
 * GitLab 接受数字 id 或 `group%2Fproject`；用路径更稳（数字 id 在同名克隆里会错位），
 * 且不必先查一次 id。
 */
export function projectId(projectPath: string): string {
    return encodeURIComponent(normalizeProjectPath(projectPath));
}
