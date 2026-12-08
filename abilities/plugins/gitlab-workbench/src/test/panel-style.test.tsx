import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { ProjectStatsCard } from "../features/current-project/components/project-stats-card";
import { compactNumber } from "../shared/formatters/compact-number";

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

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const project = {
    id: 1,
    name: "proj",
    path_with_namespace: "group/proj",
    web_url: "https://gitlab.com/group/proj",
    default_branch: "main",
    description: "Offline-first editor",
    star_count: 1250,
    forks_count: 42,
    open_issues_count: 7,
};

/**
 * 活动栏要长得像 GitHub 那份面板：统计塔（图标 + 标签 + 数字，可点进 GitLab）、
 * 列表行（图标 + 标题 + !编号 / 分支 / 作者 / 时间 + 右侧流水线状态）。
 */
describe("project stats card", () => {
    it("shows the four numbers GitLab actually has, with zero instead of a dash", () => {
        render(<ProjectStatsCard openIssues={7} openMergeRequests={12} assignedToMe={3} members={["zhaoyue", "liwei"]} stars={3} forks={1} locale="en" />);
        expect(screen.getByText("12")).toBeTruthy();
        expect(screen.getByText("7")).toBeTruthy();
        expect(screen.getByText("2")).toBeTruthy();
        expect(screen.queryByText("—")).toBeNull();
    });

    it("never renders a dash when a number is unknown", () => {
        render(<ProjectStatsCard openIssues={null} openMergeRequests={null} assignedToMe={null} members={[]} stars={null} forks={null} locale="en" />);
        expect(screen.queryByText("—")).toBeNull();
        expect(screen.getAllByText("0").length).toBeGreaterThanOrEqual(3);
    });
});
