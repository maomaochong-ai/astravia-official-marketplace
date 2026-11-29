/**
 * 能力页的演示对话是渲染在固定尺寸舞台里的，不是自由排版。
 *
 * 宿主 `showcase-templates.tsx` 把两枚气泡画在 `h-44`（chat-over-canvas）或 `h-52`
 * 窗口（chat-thread）里，外层 `overflow-hidden` + 圆角，气泡本身 `line-clamp-2`
 * （11px / leading-snug）。于是：
 *   · 正文一超过两行，就被舞台边缘切掉半句；
 *   · 带换行、带代码块、带三四段解释的示例，必然被裁。
 * 用户看到的是「气泡被圆角容器遮住了」，不是「文案有点长」。
 *
 * 这里对所有插件的 detail*.json 做长度与形态检查，把这条排版约束变成可回归的规则。
 * 数字取自模板本身：提问单行 ≤48 字符、回复单行 ≤64 字符；中文按等宽视觉折算，
 * 沿用同一上限即可（中文一个字符占两个西文宽度，因此实际更紧）。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = join(ROOT, "abilities/plugins");
const MAX_PROMPT = 48;
const MAX_REPLY = 64;

function detailFiles(directory) {
	const out = [];
	const walk = (current) => {
		for (const name of readdirSync(current)) {
			if (name === "node_modules" || name === "dist" || name === "release") continue;
			const full = join(current, name);
			if (statSync(full).isDirectory()) walk(full);
			else if (/^detail(\.[a-z]{2})?\.json$/.test(name)) out.push(full);
		}
	};
	walk(directory);
	return out;
}

test("every showcase bubble fits the fixed-height stage without being clipped", () => {
	const offenders = [];

	for (const plugin of readdirSync(PLUGINS)) {
		const directory = join(PLUGINS, plugin);
		if (!statSync(directory).isDirectory()) continue;

		for (const file of detailFiles(directory)) {
			const detail = JSON.parse(readFileSync(file, "utf8"));
			for (const block of detail.blocks ?? []) {
				if (block.type !== "showcase") continue;
				const { user_prompt: prompt = "", assistant_reply: reply = "" } = block.showcase ?? {};
				const where = relative(PLUGINS, file).split("\\").join("/");
				if (prompt.length > MAX_PROMPT) offenders.push(`${where}: prompt ${prompt.length} > ${MAX_PROMPT}`);
				if (reply.length > MAX_REPLY) offenders.push(`${where}: reply ${reply.length} > ${MAX_REPLY}`);
				if (/[\r\n]/.test(prompt)) offenders.push(`${where}: prompt spans ${prompt.split(/\r?\n/).length} lines`);
				if (/[\r\n]/.test(reply)) offenders.push(`${where}: reply spans ${reply.split(/\r?\n/).length} lines`);
				if (reply.includes("```")) offenders.push(`${where}: reply contains a code fence`);
			}
		}
	}

	assert.deepEqual(
		offenders,
		[],
		`这些演示气泡会被圆角舞台裁掉（单行 ≤${MAX_PROMPT} / ≤${MAX_REPLY}，不要换行与代码块）：\n  ${offenders.join("\n  ")}`,
	);
});
