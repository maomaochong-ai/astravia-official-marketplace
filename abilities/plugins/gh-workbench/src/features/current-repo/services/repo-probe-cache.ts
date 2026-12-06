import type { GhClient } from "../../../domain/gh-client";
import { type RepoFileReader, repoAtPath, repoFromGitFiles } from "../../../domain/repo-locator";

/**
 * What a folder turned out to be.
 *
 * `git-unavailable` exists so the panel can say the truth instead of "not a GitHub repository":
 * on macOS a `/usr/bin/git` that is still the Xcode shim is refused by the host, and no amount of
 * looking at the folder tells us anything until git (or `fs.read`) works again.
 */
export type ProbeResult =
    | { kind: "repo"; repo: string }
    | { kind: "none" }
    | { kind: "git-unavailable" };

/**
 * Remembers which folders are GitHub clones so the activity tab's `useMeta` can stay a pure
 * read during render; the probe itself runs outside render and notifies subscribers.
 *
 * Two sources, in this order:
 *  1. `git remote -v` — exact, and covers every case where git runs;
 *  2. the folder's own `.git/config` — for when git cannot run (macOS command-line tools, PATH),
 *     which is the only way a working clone would otherwise look like "not a repository".
 */
export class RepoProbeCache {
    private readonly results = new Map<string, ProbeResult>();
    private readonly running = new Set<string>();
    private readonly listeners = new Set<() => void>();
    private version = 0;

    constructor(
        private readonly gh: GhClient,
        private readonly onFound?: (repo: string, cwd: string) => void,
        private readonly files?: RepoFileReader,
    ) {}

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    getVersion = (): number => this.version;

    /** The cached answer, or `undefined` while unknown. */
    peek(cwd: string): ProbeResult | undefined {
        return this.results.get(cwd);
    }

    probe(cwd: string): void {
        if (this.results.has(cwd) || this.running.has(cwd)) return;
        this.running.add(cwd);
        void this.resolve(cwd)
            .catch((): ProbeResult => ({ kind: "none" }))
            .then((result) => {
                this.results.set(cwd, result);
                if (result.kind === "repo") this.onFound?.(result.repo, cwd);
            })
            .finally(() => {
                this.running.delete(cwd);
                this.version += 1;
                for (const listener of this.listeners) listener();
            });
    }

    /** Probes a folder again from scratch (after the user enabled `fs.read`, installed git, …). */
    retry(cwd: string): void {
        this.results.delete(cwd);
        this.running.delete(cwd);
        this.version += 1;
        for (const listener of this.listeners) listener();
        this.probe(cwd);
    }

    /** Forgets a folder so the next read probes again (e.g. after `git init` or adding a remote). */
    invalidate(cwd: string): void {
        this.results.delete(cwd);
        this.version += 1;
        for (const listener of this.listeners) listener();
    }

    private async resolve(cwd: string): Promise<ProbeResult> {
        const fromGit = await repoAtPath(this.gh, cwd);
        if (fromGit) return { kind: "repo", repo: fromGit };

        const gitStarted = this.gh.didGitStart(cwd);
        const fromDisk = this.files ? await repoFromGitFiles(this.files, cwd).catch(() => null) : null;
        if (fromDisk?.kind === "repo") return { kind: "repo", repo: fromDisk.repo };
        if (gitStarted) return { kind: "none" };
        // git never ran: without a readable `.git` we honestly do not know what this folder is.
        return { kind: "git-unavailable" };
    }
}
