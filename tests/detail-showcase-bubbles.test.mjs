/**
 * 详情页气泡不许被裁切。
 *
 * 宿主把 showcase 的气泡按 `line-clamp-2` 硬裁（`showcase-templates.tsx`：chat-thread 的 compact
 * 气泡是 `line-clamp-2 px-2.5 text-[11px]`，窗口 `max-w-[22rem]`）。文案超了不会把气泡撑高，
 * 而是被圆角容器切掉半句——读者看到的是一句没说完的话。
 *
 * 这条检查用 `scripts/detail-showcase-budget.mjs`，与人工排查用的是同一个度量：
 * 拉丁 ~5.9px/字、中日韩 ~11px/字，两行预算 ≈ 520px。脚本是唯一真源，测试只负责钉住它。
 */
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function run(args) {
    return execFileSync(process.execPath, ["scripts/detail-showcase-budget.mjs", ...args], {
        cwd: ROOT,
        encoding: "utf8",
    });
}

describe("detail showcase bubbles", () => {
    it("每一条都装得进气泡的两行，不会被圆角容器裁掉", () => {
        let output;
        try {
            output = run(["--strict"]);
        } catch (error) {
            assert.fail(`存在被裁切的气泡:\n${error.stdout ?? error.message}`);
        }
        assert.match(output, /every bubble fits 2 lines/);
    });

    it("没有被人用超长单行文案绕过（每条都在）", () => {
        const report = run(["--all"]);
        const counted = Number(/^(\d+) showcase\(s\)/m.exec(report)?.[1] ?? "0");
        assert.ok(counted >= 100, `只扫到 ${counted} 条 showcase，遍历大概坏了`);
    });
});
