import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { GlabClient } from "../domain/glab-client";
import { listProjects } from "../domain/projects";
import { WorkbenchStore } from "../domain/workbench-store";
import { ProjectPicker } from "../features/workbench/components/project-picker";
import { ProjectProbeCache } from "../features/current-project/services/project-probe-cache";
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
}));

afterEach(cleanup);

function depsFor(fake: ReturnType<typeof createFakeGlab>): WorkbenchDeps {
    const client = new GlabClient(fake.run);
    const store = new WorkbenchStore(client, { readFile: async () => null, writeFile: async () => ({}) });
    return {
        store,
        client,
        probes: new ProjectProbeCache(client, () => ["gitlab.com"]),
        notify: () => undefined,
        openExternal: () => undefined,
        setHeader: () => undefined,
        openWorkbench: () => undefined,
        insertPrompt: () => undefined,
        addToSidebar: async () => undefined,
        openProject: () => undefined,
        login: () => undefined,
        version: "test",
    };
}

describe("project list", () => {
    it("maps the API rows and keeps the group path", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:group/sub/proj"] = { todos: [], mergeRequests: [] };
        const page = await listProjects(new GlabClient(fake.run), "gitlab.com");
        expect(page.items).toHaveLength(1);
        expect(page.items[0]).toMatchObject({ path: "group/sub/proj", name: "proj", namespace: "group/sub" });
    });

    it("asks the instance for a filtered page and reads the total", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:group/proj"] = { todos: [], mergeRequests: [] };
        const client = new GlabClient(fake.run);
        const page = await listProjects(client, "gitlab.com", { search: "proj" });
        expect(page.items.map((row) => row.path)).toEqual(["group/proj"]);
        const args = fake.calls.at(-1)!.args;
        expect(args.join(" ")).toContain("search=proj");
        expect(args.join(" ")).toContain("membership=true");
    });
});

describe("project picker", () => {
    it("lists the instance's projects so a fresh install is not empty", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:acme/checkout"] = { todos: [], mergeRequests: [] };
        render(<ProjectPicker deps={depsFor(fake)} project={null} hosts={["gitlab.com"]} onPick={() => undefined} />);

        await userEvent.click(screen.getByRole("button", { name: /choose a project/i }));
        await waitFor(() => expect(screen.getByText("checkout")).toBeTruthy());
        expect(screen.getByText("acme")).toBeTruthy();
    });

    it("hands the picked project back to the view", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:acme/checkout"] = { todos: [], mergeRequests: [] };
        const onPick = vi.fn();
        render(<ProjectPicker deps={depsFor(fake)} project={null} hosts={["gitlab.com"]} onPick={onPick} />);

        await userEvent.click(screen.getByRole("button", { name: /choose a project/i }));
        await waitFor(() => expect(screen.getByText("checkout")).toBeTruthy());
        await userEvent.click(screen.getByText("checkout"));
        expect(onPick).toHaveBeenCalledWith({ host: "gitlab.com", path: "acme/checkout" });
    });
});

describe("project picker across instances", () => {
    it("still lists the projects of a working instance when another one fails", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:acme/checkout"] = { todos: [], mergeRequests: [] };
        // 第一台（当前项目所在）没有任何项目：不能因此把第二台也藏起来。
        render(<ProjectPicker deps={depsFor(fake)} project={{ host: "broken.example.com", path: "x/y" }} hosts={["broken.example.com", "gitlab.com"]} onPick={() => undefined} />);

        await userEvent.click(screen.getByRole("button", { name: /x\/y|choose a project/i }));
        await waitFor(() => expect(screen.getByText("checkout")).toBeTruthy());
    });
});

describe("adding a project to the sidebar", () => {
    it("offers one button per row that hands the project to the host", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:acme/checkout"] = { todos: [], mergeRequests: [] };
        const addToSidebar = vi.fn(async () => undefined);
        const deps = { ...depsFor(fake), addToSidebar };
        render(<ProjectPicker deps={deps} project={null} hosts={["gitlab.com"]} onPick={() => undefined} />);

        await userEvent.click(screen.getByRole("button", { name: /choose a project/i }));
        await waitFor(() => expect(screen.getByText("checkout")).toBeTruthy());
        await userEvent.click(screen.getByRole("button", { name: /add acme\/checkout to the sidebar/i }));
        await waitFor(() => expect(addToSidebar).toHaveBeenCalledWith({ host: "gitlab.com", path: "acme/checkout" }));
    });
});

describe("project picker request behaviour", () => {
    it("does not re-request every time the parent re-renders with a fresh hosts array", async () => {
        const fake = createFakeGlab();
        fake.projects["gitlab.com:acme/checkout"] = { todos: [], mergeRequests: [] };
        const deps = depsFor(fake);

        function Parent() {
            const [tick, setTick] = useState(0);
            return (
                <div>
                    <button type="button" onClick={() => setTick((value) => value + 1)}>
                        rerender {tick}
                    </button>
                    {/* 每次渲染都给一个新数组：真实视图里 hosts 就是这么来的。 */}
                    <ProjectPicker deps={deps} project={null} hosts={["gitlab.com"]} onPick={() => undefined} />
                </div>
            );
        }

        render(<Parent />);
        await userEvent.click(screen.getByRole("button", { name: /choose a project/i }));
        await waitFor(() => expect(screen.getByText("checkout")).toBeTruthy());
        const afterOpen = fake.calls.length;

        await userEvent.click(screen.getByRole("button", { name: /rerender/i }));
        await userEvent.click(screen.getByRole("button", { name: /rerender/i }));
        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(fake.calls.length).toBe(afterOpen);
    });
});
