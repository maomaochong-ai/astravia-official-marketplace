#!/usr/bin/env node
/**
 * 核对画布插件的「壳」与「服务 payload」是否落后于上游。
 *
 * 插件本身只是加载器：真正的侧栏目录来自 `plugin-open-ai-canvas-payloads` 这个 Release
 * 里的 payload zip（web + backend）。改插件代码不会让新目录出现，只有换 payload 才会。
 *
 * 用法：
 *   node scripts/check-canvas-payload-drift.mjs [--upstream <open-ai-canvas 仓库路径>]
 *
 * 输出：
 *   · 远端 payload 的版本 / 对应的上游 commit
 *   · 本地上游仓库的 VERSION / HEAD
 *   · 两点之间 web 侧的提交数
 *   · 侧栏里只在最新版存在、payload 版本里根本没有的条目
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const MANIFEST_URL =
	"https://github.com/maomaochong-ai/astravia-official-marketplace/releases/download/plugin-open-ai-canvas-payloads/payload-manifest.json";
const SIDEBAR_FILE = "web/src/components/layout/workspace-sidebar-nav.tsx";

function option(name) {
	const index = process.argv.indexOf(name);
	return index === -1 ? undefined : process.argv[index + 1];
}

function git(repo, args) {
	return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
}

/**
 * 读远端 payload manifest。
 *
 * 直连 github.com 在部分网络下会连超时（10s 无应答），所以优先用 gh（它自己管凭据与代理），
 * 失败再退回 fetch。
 */
async function readManifest() {
	try {
		const { execFileSync } = await import("node:child_process");
		const out = execFileSync(
			"gh",
			[
				"release",
				"download",
				"plugin-open-ai-canvas-payloads",
				"--repo",
				"maomaochong-ai/astravia-official-marketplace",
				"--pattern",
				"payload-manifest.json",
				"--output",
				"-",
			],
			{ encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
		);
		return JSON.parse(out);
	} catch {
		const response = await fetch(MANIFEST_URL, { redirect: "follow" });
		if (!response.ok) throw new Error(`payload manifest ${response.status}`);
		return response.json();
	}
}

const manifest = await readManifest();

console.log(`远端 payloadVersion : ${manifest.payloadVersion}`);
console.log(`远端上游 tag       : ${manifest.upstream?.tag ?? "?"}`);
console.log(`远端上游 commit    : ${manifest.upstream?.commit ?? "?"}`);
console.log(`构建时间            : ${manifest.builtAt ?? "?"}`);

const upstreamOption = option("--upstream");
if (!upstreamOption) {
	console.log("\n未提供 --upstream，跳过与本地仓库的对比。");
	process.exit(0);
}

const upstream = resolve(upstreamOption);
if (!existsSync(join(upstream, ".git"))) throw new Error(`不是 git 仓库：${upstream}`);

const head = git(upstream, ["rev-parse", "HEAD"]);
const version = readFileSync(join(upstream, "VERSION"), "utf8").trim();
const payloadCommit = manifest.upstream?.commit;

console.log(`\n本地上游 VERSION    : ${version}`);
console.log(`本地上游 HEAD       : ${head}  ${git(upstream, ["log", "-1", "--format=%ad", "--date=short"])}`);

if (!payloadCommit) process.exit(0);
const behind = git(upstream, ["rev-list", "--count", `${payloadCommit}..HEAD`, "--", "web"]);
console.log(`payload 之后 web 侧 : ${behind} 个提交`);

// 侧栏条目：只在最新版存在、payload 那一版还没有的
const entries = (rev) => {
	const source = git(upstream, ["show", `${rev}:${SIDEBAR_FILE}`]);
	const ids = new Set();
	for (const line of source.split("\n")) {
		for (const match of line.matchAll(/toolItem\("([a-z-]+)"/g)) ids.add(match[1]);
		for (const match of line.matchAll(/id: "([a-z-]+)"/g)) ids.add(match[1]);
	}
	return ids;
};

const headIds = entries("HEAD");
const payloadIds = entries(payloadCommit);
const missing = [...headIds].filter((id) => !payloadIds.has(id));

console.log(`\n侧栏条目：最新版 ${headIds.size} 个，payload 版 ${payloadIds.size} 个`);
console.log(missing.length ? `只在最新版存在：${missing.join(", ")}` : "两者条目一致");
if (missing.length) {
	console.log(
		`\n→ 这些目录要先换 payload 才会出现：用上游 ${version} 重新构建各平台 payload zip，` +
			`上传到 plugin-open-ai-canvas-payloads 并覆盖 payload-manifest.json（payloadVersion / sha256 / bytes 同步）。`,
	);
}
