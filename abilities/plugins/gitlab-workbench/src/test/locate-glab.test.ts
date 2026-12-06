import { describe, expect, it, vi } from "vitest";
import { GlabClient } from "../domain/glab-client";

/**
 * 用户在对话里让 AI 装好 glab 之后，Astravia 进程的 PATH 还是启动时的快照。
 * 直接跑 `glab` 会 ENOENT，插件必须自己找到真正的可执行文件，否则「重试」永远没有效果。
 */
describe("locating glab", () => {
    const installedAt = "C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\glab.exe";

    function runner() {
        return vi.fn(async (file: string, args: string[]) => {
            if (file === "glab") throw Object.assign(new Error("spawn glab ENOENT"), { code: "ENOENT" });
            if ((file === "where" || file === "which") && args[0] === "glab") return { stdout: `${installedAt}\r\n`, stderr: "", exitCode: 0 };
            if (file === installedAt && args[0] === "--version") return { stdout: "glab version 1.64.0", stderr: "", exitCode: 0 };
            if (file === installedAt) return { stdout: '{"path_with_namespace":"group/proj"}', stderr: "", exitCode: 0 };
            return { stdout: "", stderr: "not found", exitCode: 1 };
        });
    }

    it("falls back to the system lookup and uses the absolute path afterwards", async () => {
        const run = runner();
        const client = new GlabClient(run);
        await client.locate();
        await client.api("projects/group%2Fproj").catch(() => null);
        const used = run.mock.calls.map((call) => call[0]);
        expect(used).toContain(installedAt);
        // 找到之后不再每次都跑一遍 PATH 探测。
        const lookups = used.filter((file) => file === "where" || file === "which").length;
        expect(lookups).toBe(1);
    });

    it("forgets the answer so a retry after installing can succeed", async () => {
        let present = false;
        const run = vi.fn(async (file: string, args: string[]) => {
            if (file === "glab") {
                if (!present) throw Object.assign(new Error("spawn glab ENOENT"), { code: "ENOENT" });
                return { stdout: "glab version 1.64.0", stderr: "", exitCode: 0 };
            }
            return { stdout: "", stderr: "not found", exitCode: 1 };
        });
        const client = new GlabClient(run);
        expect(await client.locate()).toBeNull();
        // 用户装好了：重试前必须清缓存，否则仍然是「未安装」。
        present = true;
        client.forgetExecutable();
        expect(await client.locate()).toBe("glab");
    });

    it("reports not-installed only when nothing works", async () => {
        const client = new GlabClient(async () => {
            throw Object.assign(new Error("spawn glab ENOENT"), { code: "ENOENT" });
        });
        await expect(client.api("todos")).rejects.toMatchObject({ code: "not-installed" });
    });
});
