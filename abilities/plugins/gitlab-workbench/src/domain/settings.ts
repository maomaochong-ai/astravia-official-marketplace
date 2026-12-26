import { z } from "zod";
import { DEFAULT_HOST, canonicalProjectKey, isForeignForgeHost, isHostLike, looksLikeMirroredPath, normalizeHost, parseProjectKey } from "./instance";

export const RECENT_PROJECT_LIMIT = 8;

/**
 * User settings.
 *
 * `instances` is the only place a host is configured: everything else (cache keys, credentials,
 * request namespaces) derives from it, so an empty list means "gitlab.com only".
 */
export const SettingsSchema = z.object({
    /** Hosts the user works with, most recently used first. */
    instances: z.array(z.string()).catch([]),
    /** Group or group/project paths the inbox is limited to. Empty = whatever GitLab reports. */
    scopes: z.array(z.string()).catch([]),
    /** `host:path` (lower-case) → local clone path. */
    projectPaths: z.record(z.string(), z.string()).catch({}),
    /** Background refresh interval in minutes; 0 turns it off. */
    pollMinutes: z.number().int().min(0).max(120).catch(5),
    staleDays: z.number().int().min(1).max(365).catch(7),
    /** Toast when new to-dos arrive. */
    notifyNew: z.boolean().catch(true),
    /** Projects opened in the repository tab, most recent first (`host:path`). */
    recentProjects: z.array(z.string()).max(RECENT_PROJECT_LIMIT).catch([]),
    /** Last instance the user signed in to, so the next dialog opens on it. */
    lastLoginHost: z.string().catch(""),
    /** 普通对话（非项目克隆）的 cwd：从项目会话里交棒时回到这里。 */
    chatCwd: z.string().catch(""),
    /** 「交给 AI」默认落到普通对话，还是就地插入当前会话。 */
    handoffTarget: z.enum(["chat", "current"]).catch("chat"),
    /** Parent folders scanned for local clones. */
    /** 本地克隆的上级目录：扫描时在这些目录下找 GitLab 克隆。 */
    codeRoots: z.array(z.string()).catch([]),
    /** 每日早报：几点、只工作日。空串表示没开。 */
    digestTime: z.string().catch(""),
    digestWeekdaysOnly: z.boolean().catch(true),
    /**
     * 手填的 glab 可执行文件路径。
     *
     * 装完 glab 后应用进程的 PATH 不会更新，自动查找又只能靠已知目录猜；留空表示自动。
     */
    glabPath: z.string().catch(""),
});

export type WorkbenchSettings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: WorkbenchSettings = {
    instances: [],
    scopes: [],
    projectPaths: {},
    pollMinutes: 5,
    staleDays: 7,
    notifyNew: true,
    recentProjects: [],
    lastLoginHost: "",
    chatCwd: "",
    handoffTarget: "chat",
    codeRoots: [],
    digestTime: "",
    digestWeekdaysOnly: true,
    glabPath: "",
};

export function parseSettings(raw: unknown): WorkbenchSettings {
    const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(typeof raw === "object" && raw !== null ? raw : {}) });
    return parsed.success ? healSettings(parsed.data) : DEFAULT_SETTINGS;
}

/**
 * 把历史写坏的设置修正回可用形态。
 *
 * 用户磁盘上的配置是一次性写入、长期读出的，所以修在这里：实例名去掉协议与路径、丢弃空值；
 * 最近项目与项目目录的键统一成 `host:path`（旧版本写进过整条 URL，会让界面上出现名为
 * 「https」的实例、路径以 `//` 开头）。
 */
export function healSettings(settings: WorkbenchSettings): WorkbenchSettings {
    const seen = new Set<string>();
    const instances: string[] = [];
    for (const entry of settings.instances) {
        const host = normalizeHost(entry);
        if (host && isHostLike(host) && !seen.has(host)) {
            seen.add(host);
            instances.push(host);
        }
    }

    // 配置了实例后，只保留这些实例下的项目：换过登录域名后，旧域名留下的最近项目、
    // 本地映射与 lastLoginHost 会继续被工作区/活动栏捡起来，看起来像「旧账号还在」。
    const hostAllowed = (host: string): boolean => instances.length === 0 || instances.includes(host);
    const instanceRank = (host: string): number => {
        const index = instances.indexOf(host);
        return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    const isUsableProjectKey = (key: string): boolean => {
        const target = parseProjectKey(key);
        return Boolean(target && !isForeignForgeHost(target.host) && !looksLikeMirroredPath(target.path) && hostAllowed(target.host));
    };
    const recents: string[] = [];
    const seenPaths = new Set<string>();
    const recentKeys = settings.recentProjects
        .map((key) => ({ key, target: parseProjectKey(key) }))
        .filter((entry): entry is { key: string; target: NonNullable<ReturnType<typeof parseProjectKey>> } => Boolean(entry.target && isUsableProjectKey(entry.key)))
        .sort((a, b) => instanceRank(a.target.host) - instanceRank(b.target.host));
    for (const { key, target } of recentKeys) {
        const canonical = canonicalProjectKey(key);
        // 同一项目路径在域名与 IP:端口 两种地址下是同一个仓库；只留当前实例优先的一条。
        const pathKey = target.path.toLowerCase();
        if (!canonical || seenPaths.has(pathKey)) continue;
        seenPaths.add(pathKey);
        recents.push(canonical);
    }

    const paths: Record<string, string> = {};
    const seenFolders = new Set<string>();
    const pathEntries = Object.entries(settings.projectPaths)
        .map(([key, folder]) => ({ key, folder, target: parseProjectKey(key) }))
        .filter((entry): entry is { key: string; folder: string; target: NonNullable<ReturnType<typeof parseProjectKey>> } => Boolean(entry.folder && entry.target && isUsableProjectKey(entry.key)))
        .sort((a, b) => instanceRank(a.target.host) - instanceRank(b.target.host));
    for (const { key, folder, target } of pathEntries) {
        const canonical = canonicalProjectKey(key);
        const folderKey = folder.trim().replace(/[\\/]+$/, "");
        if (!canonical || !folderKey || seenFolders.has(folderKey)) continue;
        seenFolders.add(folderKey);
        paths[canonical] = folder;
    }

    const chatCwd = settings.chatCwd.trim();
    const lastLoginHost = normalizeHost(settings.lastLoginHost);
    const nextLastLoginHost = lastLoginHost && hostAllowed(lastLoginHost) ? lastLoginHost : (instances[0] ?? "");
    return {
        ...settings,
        instances,
        recentProjects: recents.slice(0, RECENT_PROJECT_LIMIT),
        projectPaths: paths,
        lastLoginHost: nextLastLoginHost,
        chatCwd,
    };
}

/** Hosts to talk to: the configured ones, or the default instance when nothing is configured. */
export function configuredHosts(settings: WorkbenchSettings): string[] {
    const hosts = settings.instances
        .map((host) => normalizeHost(host))
        .filter((host): host is string => Boolean(host));
    return hosts.length ? [...new Set(hosts)] : [DEFAULT_HOST];
}

/** One folder path per line (or comma-separated); spaces inside a path are kept. */
export function parsePathList(text: string): string[] {
    return [...new Set(text.split(/[\n,]+/).map((entry) => entry.trim()).filter(Boolean))];
}

/** Whitespace- or comma-separated scopes. */
export function parseList(text: string): string[] {
    return [...new Set(text.split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean))];
}
