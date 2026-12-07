import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { MergeRequestRow } from "../shared/components/merge-request-row";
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
    it("switches the list instead of opening a browser tab", async () => {
        const onAction = vi.fn();
        render(
            <ProjectStatsCard
                project={project}
                openMergeRequests={12}
                assignedToMe={3}
                openIssues={7}
                onAction={onAction}
                locale="en"
            />,
        );

        expect(screen.getByText("Offline-first editor")).toBeTruthy();
        expect(screen.getByText("12")).toBeTruthy();

        await userEvent.click(screen.getByTitle(/Open MRs/));
        expect(onAction).toHaveBeenCalledWith("mr");
        await userEvent.click(screen.getByTitle(/For you/));
        expect(onAction).toHaveBeenCalledWith("mine");
        // 点数字不再有「打开网页」这条路径。
        expect(screen.queryByTitle(/^Stars:/)).toBeNull();
    });

    it("shows zero rather than a dash when a number is unknown", () => {
        render(<ProjectStatsCard project={null} openMergeRequests={null} assignedToMe={null} openIssues={null} onAction={vi.fn()} locale="en" />);
        // 用户要的是「没有就是 0」：横杠读起来像「坏了」，0 读起来像「确实没有」。
        expect(screen.queryByText("—")).toBeNull();
        expect(screen.getAllByText("0").length).toBeGreaterThanOrEqual(3);
    });
});

describe("merge request row", () => {
    const mr = {
        iid: 128,
        title: "Add offline mode",
        state: "opened",
        source_branch: "feature/offline",
        target_branch: "main",
        updated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
        author: { username: "lin" },
        labels: ["frontend", "offline"],
        head_pipeline: { id: 1, status: "failed" },
    };

    it("shows the number, branch, author, age and pipeline state in one compact row", () => {
        render(<MergeRequestRow mr={mr as never} hideProject onOpen={vi.fn()} />);
        expect(screen.getByText("Add offline mode")).toBeTruthy();
        expect(screen.getByText("!128")).toBeTruthy();
        expect(screen.getByText("feature/offline")).toBeTruthy();
        expect(screen.getByText("· @lin")).toBeTruthy();
        expect(screen.getByText("Failed")).toBeTruthy();
        expect(screen.getByText("frontend")).toBeTruthy();
    });

    it("opens the merge request the row belongs to", async () => {
        const onOpen = vi.fn();
        render(<MergeRequestRow mr={mr as never} hideProject onOpen={onOpen} />);
        await userEvent.click(screen.getByText("Add offline mode"));
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ iid: 128 }));
    });

    it("marks a draft and keeps finished rows muted", () => {
        render(<MergeRequestRow mr={{ ...mr, draft: true, state: "merged", head_pipeline: null } as never} hideProject onOpen={vi.fn()} />);
        expect(screen.getByText(en["mr.draft"])).toBeTruthy();
        expect(screen.queryByText("Failed")).toBeNull();
    });
});

describe("compact numbers", () => {
    it("keeps small counts exact and compacts large ones", () => {
        expect(compactNumber(999, "en")).toBe("999");
        expect(compactNumber(1250, "en").toLowerCase()).toBe("1.3k");
    });
});
