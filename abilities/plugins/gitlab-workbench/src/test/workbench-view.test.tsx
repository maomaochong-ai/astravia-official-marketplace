import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { GlabClient } from "../domain/glab-client";
import { WorkbenchStore } from "../domain/workbench-store";
import { ProjectProbeCache } from "../features/current-project/services/project-probe-cache";
import type { WorkbenchDeps } from "../shared/state/workbench-deps";
import { createFakeGlab } from "./fake-glab";

const { translate } = vi.hoisted(() => ({
    translate: (key: string, params?: Record<string, string | number>) => {
        const text = (en as Record<string, string>)[key];
        if (text === undefined) throw new Error(`Missing locale key: ${key}`);
        return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ""));
    },
}));

vi.mock("@astravia-org/plugin-sdk", () => ({
    useTranslation: () => ({ locale: "en", t: translate }),
    useActivityTab: () => ({ cwd: "/code/proj", active: true }),
}));

const { WorkbenchView } = await import("../features/workbench/components/workbench-view");

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const memory = (files: Record<string, string>) => ({
    readFile: async (path: string) => files[path] ?? null,
    writeFile: async (path: string, data: string) => {
        files[path] = data;
    },
});

async function setup() {
    const fake = createFakeGlab();
    fake.projects["gitlab.com:group/proj"] = {
        todos: [
            {
                id: 1,
                action_name: "review_requested",
                state: "pending",
                target_type: "MergeRequest",
                project: { path_with_namespace: "group/proj" },
                target: { iid: 12, title: "Retry flaky spec" },
                target_url: "https://gitlab.com/group/proj/-/merge_requests/12",
                updated_at: "2026-12-01T00:00:00Z",
            },
        ],
        mergeRequests: [
            {
                iid: 12,
                title: "Retry flaky spec",
                description: "It flakes on CI.",
                state: "opened",
                source_branch: "fix/flaky",
                target_branch: "main",
                updated_at: "2026-11-30T00:00:00Z",
                web_url: "https://gitlab.com/group/proj/-/merge_requests/12",
                labels: [],
                author: { username: "lin" },
            },
        ],
        diffs: [
            {
                old_path: "src/spec.ts",
                new_path: "src/spec.ts",
                diff: "@@ -1,1 +1,2 @@\n-const retries = 1;\n+const retries = 3;\n+export { retries };",
            },
        ],
    };
    const client = new GlabClient(fake.run);
    const store = new WorkbenchStore(client, memory({}));
    await store.load();
    await store.refresh();
    const deps: WorkbenchDeps = {
        store,
        client,
        probes: new ProjectProbeCache(client, () => ["gitlab.com"]),
        notify: vi.fn(),
        openExternal: vi.fn(),
        setHeader: vi.fn(),
        openWorkbench: vi.fn(),
        openActivityTab: vi.fn(),
        insertPrompt: vi.fn(),
        openProject: vi.fn(),
        login: vi.fn(),
        version: "0.28.0",
    };
    return { deps, fake };
}

describe("GitLab workspace view", () => {
    it("pushes the header once per state change, not on every render", async () => {
        const { deps } = await setup();
        const view = render(<WorkbenchView deps={deps} />);
        expect(await screen.findByText("Retry flaky spec")).toBeTruthy();
        await waitFor(() => expect(deps.setHeader).toHaveBeenCalled());
        const calls = (deps.setHeader as unknown as { mock: { calls: unknown[] } }).mock.calls.length;

        view.rerender(<WorkbenchView deps={deps} />);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect((deps.setHeader as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(calls);
    });

    it("shows the real failure with a retry instead of an endless skeleton when no snapshot exists", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:group/proj"] = { todos: [], mergeRequests: [] };
        const client = new GlabClient(fake.run);
        const store = new WorkbenchStore(client, memory({}));
        await store.load();
        fake.fail = { stderr: 'Get "https://gitlab.com/api/v4/projects": EOF' };
        await store.refresh();
        const deps: WorkbenchDeps = {
            store,
            client,
            probes: new ProjectProbeCache(client, () => ["gitlab.com"]),
            notify: vi.fn(),
            openExternal: vi.fn(),
            setHeader: vi.fn(),
            openWorkbench: vi.fn(),
            openActivityTab: vi.fn(),
            insertPrompt: vi.fn(),
            openProject: vi.fn(),
            login: vi.fn(),
            version: "0.28.0",
        };
        render(<WorkbenchView deps={deps} />);
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.getByText(en["view.connectionError.title"]!)).toBeTruthy();
        expect(screen.getByText(/EOF/)).toBeTruthy();
        expect(screen.getByRole("button", { name: en["connect.retry"]! })).toBeTruthy();
    });

    it("keeps the cached inbox visible and labels it as stale when refresh fails", async () => {
        const { deps, fake } = await setup();
        fake.fail = { stderr: 'Get "https://gitlab.com/api/v4/projects": EOF' };
        await deps.store.refresh();
        render(<WorkbenchView deps={deps} />);
        expect(await screen.findByText("Retry flaky spec")).toBeTruthy();
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain(en["view.connectionError.inline"]!);
        expect(alert.textContent).toContain("EOF");
    });

    it("hides cached inbox items and recents that belong to a previous login instance", async () => {
        const fake = createFakeGlab();
        fake.projects["git.woliuai.com:data-sql-hub/loan-npl"] = { todos: [], mergeRequests: [] };
        const client = new GlabClient(fake.run);
        const files: Record<string, string> = {
            "settings.json": JSON.stringify({
                instances: ["git.woliuai.com"],
                recentProjects: ["git.rongshantech.com:data-sql-hub/loan-npl"],
                lastLoginHost: "git.rongshantech.com",
                pollMinutes: 0,
            }),
            "inbox.json": JSON.stringify({
                items: [
                    {
                        key: "git.rongshantech.com:data-sql-hub/loan-npl:mr:4",
                        host: "git.rongshantech.com",
                        project: "data-sql-hub/loan-npl",
                        kind: "mr",
                        iid: 4,
                        title: "Old instance item",
                        action: "review_requested",
                        group: "review",
                        author: "lin",
                        url: "https://git.rongshantech.com/data-sql-hub/loan-npl/-/merge_requests/4",
                        since: "2026-12-01T00:00:00Z",
                        body: "",
                        reminders: 1,
                        todoIds: [1],
                    },
                ],
                fetchedAt: Date.now(),
                failures: [],
            }),
        };
        const store = new WorkbenchStore(client, memory(files));
        await store.load();
        expect(store.getSettings().recentProjects).toEqual([]);
        expect(store.getSettings().lastLoginHost).toBe("git.woliuai.com");
        const deps: WorkbenchDeps = {
            store,
            client,
            probes: new ProjectProbeCache(client, () => ["git.woliuai.com"]),
            notify: vi.fn(),
            openExternal: vi.fn(),
            setHeader: vi.fn(),
            openWorkbench: vi.fn(),
            openActivityTab: vi.fn(),
            insertPrompt: vi.fn(),
            openProject: vi.fn(),
            login: vi.fn(),
            version: "0.28.8",
        };
        render(<WorkbenchView deps={deps} />);
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(screen.queryByText("Old instance item")).toBeNull();
    });

    it("opens the detail pane when a row is clicked", async () => {
        const { deps } = await setup();
        render(<WorkbenchView deps={deps} />);
        const row = await screen.findByRole("button", { name: /Retry flaky spec/ });
        await userEvent.click(row);
        expect(await screen.findByLabelText(en["view.detail"]!)).toBeTruthy();
        // 详情栏里的变更文件用清晰的增删行渲染，而不是一段裸 diff 文本。
        expect(screen.getByText(en["dialog.tab.changes"]!)).toBeTruthy();
    });
});
