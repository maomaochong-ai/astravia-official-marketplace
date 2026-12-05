/**
 * 侧栏 / 标签卡 / 顶栏动作的图标跨越了「宿主渲染」这道边界。
 *
 * 宿主只是把插件给的 iconify class 原样挂到自己的导航按钮上（`SidebarNavItem.icon`
 * 就是一段 class 字符串），而 **Tailwind 只生成它扫得到的字面量**：插件源码不在宿主的
 * 扫描范围内。宿主 `styles.css` 里为此留了一份 `@source inline(...)` 清单，注释也写明
 * 「新插件不要再往这里加」——但那条路只对**宿主已安装的图标集**成立。
 *
 * 所以真正的红线是：**图标集必须是宿主装了的那些**。写成宿主没装的集合（例如
 * `icon-[octicon--mark-github-16]`）时，class 永远不会被任何样式表定义，导航项图标
 * 是空的——看起来就像「插件装上了但侧栏没有它」。
 *
 * 插件自己 CSS 里 `@plugin "@iconify/tailwind4"` 生成的规则不救这一类：它被
 * `@scope ([data-astravia-plugin-root="…"])` 包住，而侧栏按钮不在那个 scope 里。
 *
 * 品牌图标永远是最稳的选择：省略 `icon`，宿主回落到 `plugin.json#icon` 并自己注入
 * mask class。
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = join(ROOT, "abilities/plugins");
const TOOLING = join(ROOT, ".tooling/open-astravia");

/** 宿主的图标集安装位置（bun 隔离布局与 npm 扁平布局都看）。 */
const HOST_ICON_DIRS = [join(TOOLING, "apps/desktop/node_modules/@iconify-json"), join(TOOLING, "node_modules/@iconify-json")];

function hostIconSets() {
	const sets = new Set();
	for (const dir of HOST_ICON_DIRS) {
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir)) {
			if (statSync(join(dir, name)).isDirectory()) sets.add(name);
		}
	}
	return sets;
}

function sourceFiles(directory) {
	const out = [];
	const walk = (current) => {
		for (const name of readdirSync(current)) {
			if (name === "node_modules" || name === "dist" || name === "release") continue;
			const full = join(current, name);
			if (statSync(full).isDirectory()) walk(full);
			else if (/\.(ts|tsx)$/.test(name)) out.push(full);
		}
	};
	if (existsSync(directory)) walk(directory);
	return out;
}

/** `icon: "icon-[set--name]"` 出现在跨边界的注册块里。 */
function hostScopedIcons() {
	const found = [];
	for (const plugin of readdirSync(PLUGINS)) {
		const directory = join(PLUGINS, plugin);
		if (!statSync(directory).isDirectory()) continue;
		for (const file of sourceFiles(join(directory, "src"))) {
			const text = readFileSync(file, "utf8");
			for (const match of text.matchAll(/register(WorkspaceView|ActivityTab|HeaderAction)\(\{/g)) {
				// 只看这一次调用的前 900 字符：一个注册块足够装下它的 icon 声明。
				const chunk = text.slice(match.index, match.index + 900);
				const icon = /icon:\s*["']([^"']*)["']/.exec(chunk);
				if (!icon) continue;
				const collection = /^icon-\[([a-z0-9-]+?)--/.exec(icon[1]);
				if (!collection) continue;
				found.push({
					where: `${relative(PLUGINS, file).split("\\").join("/")} (${match[1]})`,
					icon: icon[1],
					collection: collection[1],
				});
			}
		}
	}
	return found;
}

const HOST_SETS = hostIconSets();

test("nav icons only use icon sets the host actually ships", { skip: HOST_SETS.size === 0 ? "no .tooling checkout to read host icon sets from" : false }, () => {
	const offenders = [];
	for (const item of hostScopedIcons()) {
		if (!HOST_SETS.has(item.collection)) {
			offenders.push(
				`${item.where}: ${item.icon} — host does not install @iconify-json/${item.collection} (has: ${[...HOST_SETS].sort().join(", ")}); drop the icon and inherit plugin.json#icon`,
			);
		}
	}
	assert.deepEqual(offenders, [], `这些图标在宿主侧栏里永远画不出来：\n  ${offenders.join("\n  ")}`);
});
