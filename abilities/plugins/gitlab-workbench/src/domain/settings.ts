import { z } from "zod";
import { DEFAULT_HOST, normalizeHost } from "./instance";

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
    codeRoots: z.array(z.string()).catch([]),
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
    glabPath: "",
};

export function parseSettings(raw: unknown): WorkbenchSettings {
    const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(typeof raw === "object" && raw !== null ? raw : {}) });
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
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
