/**
 * 插件活动标签的默认位置，是一条内容规则，不是每个插件各写一遍的偏好。
 *
 * 宿主的 `initiallyVisible` 缺省为 `true`（见 `plugin-sdk/dist/ui.d.ts` 与
 * `resolve-activity-tabs.ts`：显式记录优先，否则 `def.initiallyVisible !== false`）。
 * 也就是说，**少写一个字段**就等于「在每一条会话的标签栏里常驻一张面板」。这个仓里装
 * 几十个插件，漏写一次就是一条会话先开一张没用过的面板。
 *
 * 所以：注册了活动标签的插件，必须显式声明 `initiallyVisible: false`，把上栏交给
 * 输入栏开关、工具调用（`openActivityTab`）或用户从面板「+」自己添加。
 * 先例与理由见 `docs/adr/todesk/adr-0009-dormant-panel-and-no-embedded-native-window.md`。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = join(ROOT, "abilities/plugins");

/** 插件源码里的 .ts/.tsx，跳过测试、构建产物与依赖。 */
function sources(directory) {
	const out = [];
	const walk = (current) => {
		for (const name of readdirSync(current)) {
			if (name === "node_modules" || name === "dist" || name === "release" || name === "web" || name.startsWith(".")) continue;
			const full = join(current, name);
			if (statSync(full).isDirectory()) {
				walk(full);
				continue;
			}
			if (!/\.(ts|tsx)$/.test(name)) continue;
			if (/\.test\.tsx?$/.test(name)) continue;
			out.push(full);
		}
	};
	walk(directory);
	return out;
}

test("every plugin that registers an activity tab keeps it out of the tab bar by default", () => {
	const offenders = [];
	for (const plugin of readdirSync(PLUGINS)) {
		const directory = join(PLUGINS, plugin);
		if (!statSync(directory).isDirectory()) continue;

		const registrations = [];
		for (const file of sources(directory)) {
			const text = readFileSync(file, "utf8");
			if (!text.includes("registerActivityTab")) continue;
			registrations.push({ file, text });
		}
		if (registrations.length === 0) continue;

		// 至少要有一处注册显式声明 false：最小载荷重试那条路径可以不带选项，但主注册不行。
		const declared = registrations.some(({ text }) => /initiallyVisible:\s*false/.test(text));
		if (!declared) {
			offenders.push(`${plugin} (${registrations.map(({ file }) => relative(ROOT, file)).join(", ")})`);
		}
	}

	assert.deepEqual(
		offenders,
		[],
		`这些插件注册了活动标签却没有 initiallyVisible: false，宿主会默认把它挂到每条会话的标签栏上：\n  ${offenders.join("\n  ")}`,
	);
});
