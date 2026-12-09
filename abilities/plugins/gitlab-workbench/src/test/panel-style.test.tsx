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
    it("shows only the counts that are actually there", () => {
        render(<ProjectStatsCard openIssues={7} openMergeRequests={12} assignedToMe={3} members={["zhaoyue", "liwei"]} stars={0} forks={0} locale="en" />);
        expect(screen.getByText("12")).toBeTruthy();
        expect(screen.getByText("7")).toBeTruthy();
        // 星标与派生为 0 时不占位置——自建实例上它们恒为 0，摆出来只是噪音。
        expect(screen.queryByText(/星标|Stars/)).toBeNull();
    });

    it("renders nothing but the meta line when every count is zero", () => {
        render(<ProjectStatsCard openIssues={null} openMergeRequests={null} assignedToMe={null} members={[]} stars={null} forks={null} defaultBranch="main" locale="en" />);
        expect(screen.queryByText("—")).toBeNull();
        expect(screen.getByText("main")).toBeTruthy();
    });
});
