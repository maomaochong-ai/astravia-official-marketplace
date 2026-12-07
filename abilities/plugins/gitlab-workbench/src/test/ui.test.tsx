import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { buildInbox } from "../domain/inbox";
import { GlabClient } from "../domain/glab-client";
import { WorkbenchStore } from "../domain/workbench-store";
import { ProjectProbeCache } from "../features/current-project/services/project-probe-cache";
import { InboxList } from "../features/workbench/components/inbox-list";
import type { WorkbenchDeps } from "../shared/state/workbench-deps";
import { createFakeGlab } from "./fake-glab";

vi.mock("@astravia-org/plugin-sdk", () => ({
    useTranslation: () => ({
        locale: "en",
        t: (key: string, params?: Record<string, string | number>) => {
            const text = (en as Record<string, string>)[key];
            if (text === undefined) throw new Error(`Missing locale key: ${key}`);
            return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params?.[name] ?? ""));
        },
    }),
    useActivityTab: () => ({ cwd: "/code/proj", active: true }),
}));

const { ProjectPanel } = await import("../features/current-project/components/project-panel");

afterEach(cleanup);

const todo = (id: number, iid: number, title: string, action = "review_requested") => ({
    id,
    action_name: action,
    state: "pending",
    target_type: "MergeRequest",
    project: { path_with_namespace: "group/proj" },
    author: { username: "lin" },
    target: { iid, title },
    target_url: `https://gitlab.com/group/proj/-/merge_requests/${iid}`,
    updated_at: "2026-12-01T10:00:00Z",
});

describe("inbox list", () => {
    it("shows one row per merge request with its reminder count and why it is there", () => {
        const items = buildInbox([todo(1, 12, "Add offline mode"), todo(2, 12, "Add offline mode", "mentioned")], "gitlab.com");
        const onSelect = vi.fn();
        render(<InboxList items={items} selectedKey={null} onSelect={onSelect} />);

        expect(screen.getByText("Add offline mode")).toBeTruthy();
        expect(screen.getByText("×2")).toBeTruthy();
        expect(screen.getByText("Review")).toBeTruthy();
        expect(screen.getByText("group/proj!12")).toBeTruthy();
    });

    it("filters once the list is long enough to need it", async () => {
        const items = buildInbox(
            [todo(1, 1, "Fix the flaky spec"), todo(2, 2, "Add offline mode"), todo(3, 3, "Bump dependency"), todo(4, 4, "Drop the legacy flag")],
            "gitlab.com",
        );
        render(<InboxList items={items} selectedKey={null} onSelect={vi.fn()} />);
        const search = screen.getByRole("searchbox");
        await userEvent.type(search, "offline");
        expect(screen.getByText("Add offline mode")).toBeTruthy();
        expect(screen.queryByText("Bump dependency")).toBeNull();
    });

    it("reports the selected row to assistive tech", () => {
        const items = buildInbox([todo(1, 1, "Fix the flaky spec")], "gitlab.com");
        render(<InboxList items={items} selectedKey={items[0]!.key} onSelect={vi.fn()} />);
        expect(screen.getByRole("button").getAttribute("aria-current")).toBe("true");
    });
});

describe("project activity tab", () => {
    function setup() {
        const fake = createFakeGlab();
        fake.remotes["/code/proj"] = "origin\tgit@gitlab.com:group/proj.git (fetch)\n";
        fake.projects["gitlab.com:group/proj"] = {
            todos: [],
            mergeRequests: [
                { iid: 7, title: "Speed up startup", state: "opened", source_branch: "perf", target_branch: "main", updated_at: "2026-11-30T00:00:00Z", head_pipeline: { id: 1, status: "success" } },
                { iid: 8, title: "Crash on resume", state: "opened", source_branch: "fix", target_branch: "main", updated_at: "2026-11-29T00:00:00Z", head_pipeline: { id: 2, status: "failed" } },
            ],
            project: { id: 1, name: "proj", path_with_namespace: "group/proj", web_url: "https://gitlab.com/group/proj", star_count: 12, forks_count: 3, open_issues_count: 5 },
        };
        const client = new GlabClient(fake.run);
        const store = new WorkbenchStore(client, { readFile: async () => null, writeFile: async () => ({}) });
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
            version: "0.1.2",
        };
        render(<ProjectPanel deps={deps} />);
        return { deps, fake };
    }

    it("lists the open merge requests with their pipeline state", async () => {
        setup();
        expect(await screen.findByText("Speed up startup")).toBeTruthy();
        expect(screen.getByText("Crash on resume")).toBeTruthy();
        expect(screen.getByText("Failed")).toBeTruthy();
        expect(screen.getByText("Passed")).toBeTruthy();
    });

    it("opens the workbench on the project when asked", async () => {
        const { deps } = setup();
        const button = await screen.findByRole("button", { name: en["project.openInWorkbench"] });
        await userEvent.click(button);
        expect(deps.openProject).toHaveBeenCalledWith({ host: "gitlab.com", path: "group/proj" });
    });

    it("says the folder could not be read instead of claiming it is not a project", async () => {
        const client = new GlabClient(async (file, args, options) => {
            if (file === "git") {
                if (args[0] === "--version") return { stdout: "git version 2.47.0", stderr: "", exitCode: 0 };
                throw Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" });
            }
            const fake = createFakeGlab();
            return fake.run(file, args, options);
        });
        const deps: WorkbenchDeps = {
            store: new WorkbenchStore(client, { readFile: async () => null, writeFile: async () => ({}) }),
            client,
            probes: new ProjectProbeCache(client, () => []),
            notify: vi.fn(),
            openExternal: vi.fn(),
            setHeader: vi.fn(),
            openWorkbench: vi.fn(),
            openActivityTab: vi.fn(),
            insertPrompt: vi.fn(),
            openProject: vi.fn(),
            login: vi.fn(),
            version: "0.1.2",
        };
        render(<ProjectPanel deps={deps} />);
        const status = await screen.findByRole("status");
        expect(within(status).getByText(en["project.noGit.title"])).toBeTruthy();
        expect(screen.queryByText(en["project.notProject.title"])).toBeNull();
    });
});
