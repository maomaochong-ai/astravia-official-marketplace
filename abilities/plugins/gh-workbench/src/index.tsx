import { definePlugin } from "@astravia-org/plugin-sdk";
import { logger } from "@astravia-org/plugin-sdk/logger";
import { GhClient } from "./domain/gh-client";
import { WorkbenchStore, type TextStorage } from "./domain/workbench-store";
import { CurrentRepoPanel } from "./features/current-repo/components/current-repo-panel";
import { RepoProbeCache } from "./features/current-repo/services/repo-probe-cache";
import { keepRepoTabInTabBar } from "./features/current-repo/services/repo-tab-presence";
import { RepoDataCache } from "./features/repo-browser/services/repo-data-cache";
import { ItemPreviewHost } from "./features/item-preview/components/item-preview-host";
import { createHandoffService } from "./features/handoff/services/handoff-service";
import { WorkbenchView } from "./features/workbench/components/workbench-view";
import type { WorkbenchDeps } from "./shared/state/workbench-deps";
import { githubInboxTool } from "./tools/github-inbox";
// Tailwind pipeline only — business CSS here would leak into the host page.
import "./style.css";

const VIEW_ID = "workbench";
const log = logger.child("workbench");

/** Permissions the plugin cannot work without; anything else degrades one feature. */
const DECLARED = [
    "ui.slot.workspace-view",
    "ui.slot.activity-tab",
    "ui.slot.global",
    "agent.command.run",
    "agent.session.write",
    "agent.tools.register",
    "agent.toolHandler.execute",
    "storage.read",
    "storage.write",
    "shell.openExternal",
] as const;

/** Keeps data for this session only, used when storage was not granted. */
function memoryStorage(): TextStorage {
    const files = new Map<string, string>();
    return {
        readFile: async (path) => files.get(path) ?? null,
        writeFile: async (path, data) => {
            files.set(path, data);
        },
    };
}

export default definePlugin({
    activate(ctx) {
        const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params);
        const gh = new GhClient((file, args, options) => ctx.command.run(file, args, options));

        // A permission declared but not granted must not take the whole plugin down: say what is
        // missing once, and keep every feature that still works.
        const missing = DECLARED.filter((permission) => !ctx.permissions.has(permission));
        if (missing.length) {
            log.warn("Permissions not granted", { missing });
            ctx.ui.notify({ variant: "warning", durationMs: 0, message: t("permissions.missing", { list: missing.join(", ") }) });
        }
        const canStore = ctx.permissions.has("storage.read") && ctx.permissions.has("storage.write");

        const store = new WorkbenchStore(gh, canStore ? ctx.storage : memoryStorage(), {
            onAttentionCount: (count) =>
                ctx.ui.setWorkspaceViewBadge(VIEW_ID, count > 0 ? { kind: "count", count, tone: "accent" } : null),
            onNewAttention: (items) => {
                const first = items[0];
                if (!first) return;
                ctx.ui.notify({
                    variant: "info",
                    durationMs: 8000,
                    message:
                        items.length === 1
                            ? t("notify.newOne", { ref: `${first.item.repo}#${first.item.number}`, title: first.item.title })
                            : t("notify.newMany", { count: items.length }),
                });
            },
            // Background refreshes fail quietly (offline, rate limit); the page shows the error inline.
            onError: (message, error) => log.warn("GitHub refresh failed", { message, error }),
        });

        // Folders seen in conversations teach the workbench where each repository is cloned.
        const probes = new RepoProbeCache(gh, (repo, cwd) => {
            if (!store.repoPath(repo)) void store.setRepoPath(repo, cwd).catch((error: unknown) => log.warn("Could not save repo path", { error }));
        });

        const deps: WorkbenchDeps = {
            store,
            probes,
            repoCache: new RepoDataCache(),
            handoff: createHandoffService(store, ctx.conversation, () => ctx.i18n.locale),
            notify: (options) => ctx.ui.notify(options),
            openExternal: (url) => {
                void ctx.ui.openExternal(url).catch((error: unknown) => ctx.ui.notify({ message: t("error.openLink"), error }));
            },
            setHeader: (header) => ctx.ui.setWorkspaceViewHeader(VIEW_ID, header),
            openWorkbench: () => ctx.ui.openWorkspaceView(VIEW_ID),
            insertPrompt: (text) => ctx.conversation.insertText(text),
        };

		const disposables = [
			keepRepoTabInTabBar(ctx, probes),
			ctx.ui.registerWorkspaceView({
				id: VIEW_ID,
				label: "%view.label%",
				description: "%view.description%",
				/*
				 * 故意不传 icon：侧栏导航项由**宿主**渲染，它不在插件的 CSS scope 里，
				 * 而插件的 iconify 规则被 plugin-vite 包进
				 * `@scope ([data-astravia-plugin-root="gh-workbench"])`，挂到宿主侧栏的
				 * class 匹配不到。省略后宿主回落到 `plugin.json#icon`（品牌位图），
				 * 由它生成 mask class 并注入 <style>，不受 scope 限制且跟随主题。
				 */
				component: () => <WorkbenchView deps={deps} />,
			}),
			ctx.ui.registerActivityTab({
				id: "repo",
				label: "%tab.repo.label%",
				component: () => <CurrentRepoPanel deps={deps} />,
				scope_use: ["project", "conversation"],
				// 注册只入池：只在 GitHub 克隆目录里由 keepRepoTabInTabBar 显式上栏。
				initiallyVisible: false,
			}),
            // The side panel cannot open window-level dialogs; this global host shows its previews.
            ctx.ui.registerGlobalSlot({ id: "item-preview", component: () => <ItemPreviewHost deps={deps} /> }),
            ctx.agent.registerTool(githubInboxTool(store)),
        ];

        if (!ctx.permissions.has("agent.command.run")) store.block(t("permissions.command"));

        void store
            .load()
            .then(() => {
                store.startPolling();
                return store.refresh();
            })
            .catch((error: unknown) => ctx.ui.notify({ message: t("error.load"), error }));

        return () => {
            store.stopPolling();
            for (const disposable of disposables) disposable.dispose();
        };
    },
});
