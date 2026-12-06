import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../locales/en.json";
import { FileDiffView } from "../features/workbench/components/file-diff-view";

vi.mock("@astravia-org/plugin-sdk", () => ({
    useTranslation: () => ({
        locale: "en",
        t: (key: string) => {
            const text = (en as Record<string, string>)[key];
            if (text === undefined) throw new Error(`Missing locale key: ${key}`);
            return text;
        },
    }),
}));

afterEach(cleanup);

const file = {
    old_path: "src/a.ts",
    new_path: "src/a.ts",
    new_file: false,
    deleted_file: false,
    renamed_file: false,
    diff: "@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;\n const b = 3;\n",
};

describe("file diff", () => {
    it("opens the same diff in a wide dialog so a narrow pane is not the only view", async () => {
        render(<FileDiffView file={file} defaultOpen />);
        await userEvent.click(screen.getByRole("button", { name: /open this diff larger/i }));
        const dialog = screen.getByRole("dialog");
        expect(dialog.getAttribute("aria-label")).toContain("src/a.ts");
        expect(dialog.className).toContain("max-w-6xl");
        // 对话框里是同一份内容，不是一句「请看别处」。
        expect(screen.getAllByText(/const a = 2;/).length).toBeGreaterThan(0);
    });

    it("says so instead of rendering an empty box when a file has no textual diff", () => {
        render(<FileDiffView file={{ ...file, diff: "" }} defaultOpen />);
        expect(screen.getByText(/no textual changes/i)).toBeTruthy();
    });
});
