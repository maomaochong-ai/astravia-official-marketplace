/**
 * 能力页的演示对话渲染在固定尺寸舞台里，不是自由排版。两层约束都来自宿主
 * `showcase-templates.tsx` + `showcase-canvas.tsx`（本仓 `.tooling/open-astravia`）。
 *
 * 一、气泡会不会被圆角框裁掉
 *
 *   chat-thread 把窗口宽度锁死在 `max-w-[22rem]`（352px，居中），所以它的容量可以
 *   精确算出来：
 *     正文区        h-52(208px) − 头部≈40 − 输入条≈44 = 124px，再减 py-2.5(20) = 104px
 *     气泡          text-[11px] leading-snug(1.375) → 15.125px/行，`line-clamp-2`
 *                   两枚 2 行 + gap-2 = 92.5px ≤ 104px ✅ / 三行 107px 起跳 → 顶部被切 ❌
 *     内容宽        用户 352−24(px-3)−20(px-2.5) = 308px → 56 个西文宽度/行
 *                   助手 308−32(头像24+gap8)−20   = 276px → 50 个西文宽度/行
 *
 *   其余模板（chat-over-canvas / workbench / prompt-result …）的舞台宽度取决于能力
 *   面板宽度，浮动在 300–900px，没有可断言的固定值。对它们只做「明显放不下」的兜底：
 *   单条超过 144 个西文宽度，在任何面板宽度下都会溢出 clamp。
 *
 * 二、读起来像不像对话
 *
 *   只有 chat-thread 有确定的「两行」容量，所以「不许写成一行标语」这条只在它有依据；
 *   宽度浮动的模板上无法断言行数，不在这里假装能。
 *
 * 不用显式换行：`line-clamp` 与自然折行叠加时行数不可预判；代码块必然超行。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = join(ROOT, "abilities/plugins");

/** 11px 字号下一个西文字符的平均显示宽度。 */
const ASCII_UNIT_PX = 5.5;

/** chat-thread 的精确容量（窗口宽度锁定 352px）。 */
const CHAT_THREAD = {
	lines: 2,
	userPerLine: Math.floor(308 / ASCII_UNIT_PX), // 56
	replyPerLine: Math.floor(276 / ASCII_UNIT_PX), // 50
};

/** 宽浮动模板的兜底上限：超过它意味着任何面板宽度都装不下。 */
const HARD_UNITS = 144;

const HARD_TEMPLATES = new Set([
	"chat-over-canvas",
	"workbench",
	"prompt-result",
	"canvas-hero",
	"spotlight",
]);

/** 显示宽度：CJK / 全角按 2 个西文单位计。 */
function displayUnits(text) {
	let units = 0;
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		units += code > 0x2e7f ? 2 : 1;
	}
	return units;
}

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

function showcases() {
	const found = [];
	for (const plugin of readdirSync(PLUGINS)) {
		const directory = join(PLUGINS, plugin);
		if (!statSync(directory).isDirectory()) continue;
		for (const file of detailFiles(directory)) {
			const detail = JSON.parse(readFileSync(file, "utf8"));
			for (const block of detail.blocks ?? []) {
				if (block.type !== "showcase") continue;
				found.push({
					where: relative(PLUGINS, file).split("\\").join("/"),
					template: block.showcase?.template ?? "chat-thread",
					prompt: block.showcase?.user_prompt ?? "",
					reply: block.showcase?.assistant_reply ?? "",
				});
			}
		}
	}
	return found;
}

test("every showcase bubble fits its stage, so nothing is clipped by the rounded frame", () => {
	const offenders = [];

	for (const item of showcases()) {
		const promptUnits = displayUnits(item.prompt);
		const replyUnits = displayUnits(item.reply);

		if (item.template === "chat-thread") {
			const maxPrompt = CHAT_THREAD.userPerLine * CHAT_THREAD.lines;
			const maxReply = CHAT_THREAD.replyPerLine * CHAT_THREAD.lines;
			if (promptUnits > maxPrompt) {
				offenders.push(`${item.where}: prompt ${promptUnits} > ${maxPrompt} units — needs a 3rd line, gets clipped`);
			}
			if (replyUnits > maxReply) {
				offenders.push(`${item.where}: reply ${replyUnits} > ${maxReply} units — needs a 3rd line, gets clipped`);
			}
		} else if (HARD_TEMPLATES.has(item.template)) {
			if (promptUnits > HARD_UNITS) offenders.push(`${item.where}: prompt ${promptUnits} > ${HARD_UNITS} units`);
			if (replyUnits > HARD_UNITS) offenders.push(`${item.where}: reply ${replyUnits} > ${HARD_UNITS} units`);
		}

		if (/[\r\n]/.test(item.prompt) || /[\r\n]/.test(item.reply)) {
			offenders.push(`${item.where}: explicit line breaks make the wrapped line count unpredictable`);
		}
		if (item.prompt.includes("```") || item.reply.includes("```")) {
			offenders.push(`${item.where}: code fences never fit the stage`);
		}
	}

	assert.deepEqual(offenders, [], `演示气泡放不下（会被圆角舞台裁掉）：\n  ${offenders.join("\n  ")}`);
});

// 一行回复读起来像标语，不像对话。chat-thread 有两行可用的容量，就该真的用上它。
test("a chat-thread showcase uses its second line instead of a one-line slogan", () => {
	const offenders = [];

	for (const item of showcases()) {
		if (item.template !== "chat-thread") continue;
		const replyUnits = displayUnits(item.reply);
		if (replyUnits <= CHAT_THREAD.replyPerLine) {
			offenders.push(
				`${item.where}: reply is ${replyUnits} units, one line — ${CHAT_THREAD.replyPerLine}–${
					CHAT_THREAD.replyPerLine * CHAT_THREAD.lines
				} fills the two lines it has`,
			);
		}
	}

	assert.deepEqual(offenders, [], `这些演示回复只写了一行，浪费了舞台给的两行：\n  ${offenders.join("\n  ")}`);
});
