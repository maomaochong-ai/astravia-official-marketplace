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
    /**
     * 回到这个会话的活动面板。工作台是整页路由、没有「当前工作区」，所以由调用方补上 cwd；
     * 不传时用 `panelReturnCwd()` 里记下的最后一次前台会话目录。
     */
    openActivityTab: (cwd?: string | null) => void;
    /** Puts text into the current conversation's input without sending it. */
    insertPrompt: (text: string) => void;
    /** Opens the workbench with one project selected. */
    openProject: (target: RemoteTarget) => void;
    /** Asks the workbench to open the login dialog for an instance. */
    login: (host: string) => void;
    /** Plugin version, shown in the panels so a stale build is visible at a glance. */
    version: string;
}
