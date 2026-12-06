import type { GlabClient } from "../../domain/glab-client";
import type { WorkbenchStore } from "../../domain/workbench-store";
import type { RemoteTarget } from "../../domain/instance";
import type { ProjectProbeCache } from "../../features/current-project/services/project-probe-cache";

/** Everything the UI needs from the host, injected so components stay testable without `ctx`. */
export interface WorkbenchDeps {
    store: WorkbenchStore;
    /** Remembers which folders belong to which project (activity tab). */
    probes: ProjectProbeCache;
    /** Raw client, for reads that do not go through the store (detail, pipelines). */
    client: GlabClient;
    notify: (message: string, error?: unknown) => void;
    openExternal: (url: string) => void;
    setHeader: (header: { right?: React.ReactNode } | null) => void;
    openWorkbench: () => void;
    /** Puts text into the current conversation's input without sending it. */
    insertPrompt: (text: string) => void;
    /** Opens the workbench with one project selected. */
    openProject: (target: RemoteTarget) => void;
    /**
     * 把这个项目挂到宿主侧栏：本地已有克隆就直接开会话，没有就克隆到代码目录再开。
     * 抛错时 message 已经是可读文案（缺目录、克隆失败等）。
     */
    addToSidebar: (target: RemoteTarget) => Promise<void>;
    /** Asks the workbench to open the login dialog for an instance. */
    login: (host: string) => void;
    /** Plugin version, shown in the panels so a stale build is visible at a glance. */
    version: string;
}
