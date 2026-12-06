import type { GlabClient } from "../../../domain/glab-client";
import type { RemoteTarget } from "../../../domain/instance";
import { type RepoFileReader, projectAtPath, projectFromGitFiles } from "../../../domain/project-locator";

/**
 * What a folder turned out to be.
 *
 * `git-unavailable` 存在是因为：macOS 上 `/usr/bin/git` 还是 Xcode shim 时宿主会拒绝启动它，
 * 此时「读不出来」不等于「不是克隆」，面板要说真话。
 */
export type ProjectProbeResult =
    | { kind: "project"; target: RemoteTarget }
    | { kind: "none" }
    | { kind: "git-unavailable" };

/**
 * 结论的有效期。
 *
 * 目录不是既定事实：用户会在会话开着的时候 clone、加 origin、装命令行工具、授权 `fs.read`。
 * 把「不是仓库」永久缓存下来，用户会以为修好了也得重启。
 */
export const FRESH_MS: Record<ProjectProbeResult["kind"], number> = {
    project: 5 * 60_000,
    none: 20_000,
    "git-unavailable": 10_000,
};

/** 一个长会话里最多记多少个目录（每个条目还带一个定时器）。 */
const MAX_ENTRIES = 32;

interface Entry {
    result: ProjectProbeResult;
    at: number;
}

/**
 * 记住每个目录属于哪个 GitLab 项目，让活动面板在渲染期只做一次纯读。
 *
 * 两个来源，顺序固定：`git remote -v` → 目录自己的 `.git/config`。后者是 git 跑不起来时
 * 唯一能认出克隆的路径。结论会过期并原地重探，会话不换目录也能跟上用户的修复。
 */
export class ProjectProbeCache {
    private readonly entries = new Map<string, Entry>();
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    private readonly running = new Set<string>();
    private readonly listeners = new Set<() => void>();
    private version = 0;
    private disposed = false;

    constructor(
        private readonly glab: GlabClient,
        private readonly hosts: () => readonly string[],
        private readonly onFound?: (target: RemoteTarget, cwd: string) => void,
        private readonly files?: RepoFileReader,
    ) {}

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    getVersion = (): number => this.version;

    /** 缓存里的结论（可能已过期，直到后台重探落地）。 */
    peek(cwd: string): ProjectProbeResult | undefined {
        return this.entries.get(cwd)?.result;
    }

    /** 没有结论或结论已过期时才探。 */
    probe(cwd: string): void {
        if (this.disposed || this.running.has(cwd)) return;
        const entry = this.entries.get(cwd);
        if (entry && Date.now() - entry.at < FRESH_MS[entry.result.kind]) return;
        this.start(cwd);
    }

    /** 强制重探，旧结论留在屏幕上直到新的落地。 */
    refresh(cwd: string): void {
        if (this.disposed) return;
        this.running.delete(cwd);
        this.start(cwd);
    }

    /** 结论不是项目时立刻重探（面板重新可见、窗口重新获得焦点时调用）。 */
    recheck(cwd: string): void {
        const entry = this.entries.get(cwd);
        if (!entry || entry.result.kind !== "project") {
            this.refresh(cwd);
            return;
        }
        if (Date.now() - entry.at >= FRESH_MS.project) this.refresh(cwd);
    }

    /** 从头重探一个目录（用户刚授权 `fs.read`、刚装好 git 之后）。 */
    retry(cwd: string): void {
        this.refresh(cwd);
    }

    /** 忘记一个目录（`git init`、加 remote、换实例之后）。 */
    invalidate(cwd: string): void {
        this.clearTimer(cwd);
        this.entries.delete(cwd);
        this.bump();
    }

    /** 插件停用：清掉所有定时器。 */
    dispose(): void {
        this.disposed = true;
        for (const timer of this.timers.values()) clearTimeout(timer);
        this.timers.clear();
        this.entries.clear();
        this.listeners.clear();
    }

    private start(cwd: string): void {
        this.running.add(cwd);
        void this.resolve(cwd)
            .catch((): ProjectProbeResult => ({ kind: "none" }))
            .then((result) => {
                if (this.disposed) return;
                this.store(cwd, result);
                if (result.kind === "project") this.onFound?.(result.target, cwd);
            })
            .finally(() => {
                this.running.delete(cwd);
                this.bump();
            });
    }

    private store(cwd: string, result: ProjectProbeResult): void {
        this.entries.delete(cwd);
        this.entries.set(cwd, { result, at: Date.now() });
        while (this.entries.size > MAX_ENTRIES) {
            const oldest = this.entries.keys().next().value;
            if (oldest === undefined) break;
            this.invalidate(oldest);
        }
        this.scheduleRefresh(cwd, FRESH_MS[result.kind]);
    }

    private scheduleRefresh(cwd: string, delayMs: number): void {
        this.clearTimer(cwd);
        const timer = setTimeout(() => {
            this.timers.delete(cwd);
            if (this.disposed) return;
            this.refresh(cwd);
        }, delayMs);
        (timer as { unref?: () => void }).unref?.();
        this.timers.set(cwd, timer);
    }

    private clearTimer(cwd: string): void {
        const timer = this.timers.get(cwd);
        if (timer !== undefined) clearTimeout(timer);
        this.timers.delete(cwd);
    }

    private bump(): void {
        this.version += 1;
        for (const listener of this.listeners) listener();
    }

    private async resolve(cwd: string): Promise<ProjectProbeResult> {
        const hosts = this.hosts();
        const fromGit = await projectAtPath(this.glab, cwd, hosts);
        if (fromGit) return { kind: "project", target: fromGit };

        const gitStarted = this.glab.didGitStart(cwd);
        const fromDisk = this.files ? await projectFromGitFiles(this.files, cwd, hosts).catch(() => null) : null;
        if (fromDisk?.kind === "project") return { kind: "project", target: fromDisk.target };
        if (gitStarted) return { kind: "none" };
        return { kind: "git-unavailable" };
    }
}
