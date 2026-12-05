#!/usr/bin/env node
/**
 * 把上游 open-ai-canvas 构建成插件能下载的 payload 包。
 *
 * 为什么需要这个脚本：插件本体只是加载器，侧栏里的目录来自 payload（web dist + Go 后端
 * 二进制）。上游只打 tag、不发 release 制品，所以「上游加了目录」这件事必须由我们自己
 * 编译成 zip，再上传到 `plugin-open-ai-canvas-payloads`。
 *
 * 用法（在能力市场仓库根执行）：
 *   node scripts/build-canvas-payload.mjs --upstream D:\path\to\open-ai-canvas [--platform win32-x64] [--skip-web]
 *
 * 前置：bun（上游用 bun@1.3.9）与 Go 工具链；两者缺一样脚本会直接说出缺什么。
 * 产物写到 <upstream>/.payload-out/payload-<version>-<platform>.zip，结构与现有
 * payload-1.7.3.7-<platform>.zip 一致（web/dist + yingce-backend 二进制）。
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const PLATFORM = option("--platform") ?? "win32-x64";
const UPSTREAM = resolve(option("--upstream") ?? ".");
// 产物写到 `<upstream>/.payload-out`，并在同目录写一条 .gitignore：
// 一次全平台构建会留下 600 MB 以上的中间产物（web dist + 150 MB 后端 + zip），
// 不该出现在上游仓库的 `git status` 里。
const OUT = join(UPSTREAM, ".payload-out");
const BINARY = PLATFORM.startsWith("win32") ? "yingce-backend.exe" : "yingce-backend";

function option(name) {
	const index = process.argv.indexOf(name);
	return index === -1 ? undefined : process.argv[index + 1];
}

function run(command, args, cwd, env) {
	console.log(`\n$ ${command} ${args.join(" ")}   (cwd ${cwd})${env ? `   env ${JSON.stringify(env)}` : ""}`);
	execFileSync(command, args, {
		cwd,
		stdio: "inherit",
		// 不用 shell：走 CreateProcess 时 Node 会为含空格的参数加引号。早先用 shell:true 时
		// `-ldflags "-s -w …"` 会被拆成 go 自己的 flag（`flag provided but not defined: -w`）。
		...(env ? { env: { ...process.env, ...env } } : {}),
	});
}

function have(command, args = ["--version"]) {
	try {
		execFileSync(command, args, { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

if (!existsSync(join(UPSTREAM, "web/package.json"))) throw new Error(`不是上游仓库：${UPSTREAM}`);
const version = readFileSync(join(UPSTREAM, "VERSION"), "utf8").trim().replace(/^v/, "");
const goArch = PLATFORM.endsWith("arm64") ? "arm64" : "amd64";
// 平台键用 `win32`，而 Go 的 GOOS 是 `windows`——直接取前缀会让 go 报
// `unsupported GOOS/GOARCH pair win32/amd64`。
const goOs = PLATFORM.startsWith("win32") ? "windows" : PLATFORM.split("-")[0];

/**
 * 上游用 `gorm.io/driver/sqlite` → 实际驱动是 `mattn/go-sqlite3`，**必须 CGO**。
 * 试过 CGO_ENABLED=0：后端能编出来，但一启动就是
 *   `Binary was compiled with 'CGO_ENABLED=0', go-sqlite3 requires cgo to work. This is a stub`
 * 所以跨平台构建需要对应的 C 交叉工具链，默认直接拒绝，不产出看起来能跑实则不能的包。
 */
const HOST_PLATFORM = `${process.platform === "win32" ? "win32" : process.platform}-${process.arch}`;
if (PLATFORM !== HOST_PLATFORM && !process.argv.includes("--allow-cgo-cross")) {
	throw new Error(
		`后端需要 CGO（go-sqlite3），在 ${HOST_PLATFORM} 上只能构建本平台；${PLATFORM} 请在对应机器上构建，` +
			`或提供交叉 C 工具链后加 --allow-cgo-cross。`,
	);
}

/** 当前上游提交，写进 .payload.json 的 upstream.commit（boot 用它展示来源）。 */
function upstreamCommit() {
	try {
		return execFileSync("git", ["-C", UPSTREAM, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
	} catch {
		return "";
	}
}

const missing = [];
// 注意：`go --version` 是无效调用（Go 只认 `go version`），用 `--version` 探它会误报缺工具。
if (!have("bun")) missing.push("bun（上游 web 用 bun@1.3.9）");
if (!have("go", ["version"])) missing.push("go（后端是 Go 服务）");
if (missing.length) {
	console.error(`缺少构建工具：${missing.join("、")}`);
	console.error("装好后再跑一次；脚本不会伪造产物。");
	process.exit(1);
}

// 1) web：bun install + build（上游 build 脚本是 `tsc --noEmit && vite build`）
if (!process.argv.includes("--skip-web")) {
	run("bun", ["install", "--frozen-lockfile"], join(UPSTREAM, "web"));
	run("bun", ["run", "build"], join(UPSTREAM, "web"));
}

// 2) 后端：编出单文件二进制。ldflags 用 `-X=importpath.name=value` 这种**不带空格**的写法：
// Windows 上 execFileSync 把含空格的参数交给 CreateProcess 时会被重新分词，
// `-s -w` 会被当成 go 自己的 flag 并报 `flag provided but not defined: -w`。
// CGO 必须开：驱动是 mattn/go-sqlite3。
//
// `ecommerceskills/` 下的文本资源（licenses/*.txt、packages/*/SKILL.md、catalog.json）
// 都被 `//go:embed` 进了二进制，而后端启动时用 sha256 逐项比对。本机
// `core.autocrlf=true` 把它们转成了 CRLF，哈希对不上就直接
// `panic: 电商技能许可校验失败` / `电商技能离线快照校验失败`。
// 所以构建前归一到 LF，finally 里把原字节全部写回。
const skillAssetsDir = join(UPSTREAM, "backend/internal/ecommerceskills");
const normalizeTargets = [];
const collectAssets = (dir) => {
	for (const name of readdirSync(dir)) {
		const file = join(dir, name);
		if (statSync(file).isDirectory()) {
			collectAssets(file);
			continue;
		}
		if (/\.(txt|md|json)$/.test(name)) normalizeTargets.push(file);
	}
};
collectAssets(skillAssetsDir);

const textBackups = new Map();
let normalized = 0;
for (const file of normalizeTargets) {
	const raw = readFileSync(file);
	textBackups.set(file, raw);
	const lf = Buffer.from(raw.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
	if (raw.equals(lf)) continue;
	writeFileSync(file, lf);
	normalized += 1;
}
console.log(`  CRLF→LF 归一化 ${normalized} / ${normalizeTargets.length} 个文本资源`);

try {
	// 版本注入的 import path 取自上游 Dockerfile：`yingce/backend/internal/buildinfo`。
	// 写 `-X=main.version` 会静默无效 —— 二进制仍报 dev，/api/health 也就报 dev。
	const commit = upstreamCommit();
	const ldflags = [
		`-X=yingce/backend/internal/buildinfo.Version=v${version}`,
		`-X=yingce/backend/internal/buildinfo.Commit=${commit.slice(0, 12)}`,
		`-X=yingce/backend/internal/buildinfo.BuildTime=${new Date().toISOString()}`,
	].join(" ");
	run(
		"go",
		// `-ldflags` 与它的值分开传：值里有空格，由 Node 在 CreateProcess 时加引号。
		["build", "-trimpath", "-ldflags", ldflags, "-o", join(OUT, BINARY), "./cmd/server"],
		join(UPSTREAM, "backend"),
		{ GOOS: goOs, GOARCH: goArch, CGO_ENABLED: "1" },
	);
} finally {
	for (const [file, raw] of textBackups) writeFileSync(file, raw);
}

// 3) 组装成 payload 目录 + zip
const stage = join(OUT, `payload-${version}-${PLATFORM}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
writeFileSync(join(OUT, ".gitignore"), "# 构建中间产物，不要进上游仓库\n*\n");
// 布局必须与已发布制品一致（对照 data/runtime/1.7.3.7 的真实解包）：
//   .payload.json      版本标记（boot 用它读 payloadVersion / upstream）
//   yingce-backend     后端二进制
//   web-dist/          vite 产物**平铺**（不是 web/dist 嵌套）
//   plugin-packages/   上游打包好的 *.yingce-plugin
// 写成 `web/dist` 会让 boot 报 `web-bundle-missing`。
cpSync(join(UPSTREAM, "web/dist"), join(stage, "web-dist"), { recursive: true });
cpSync(join(OUT, BINARY), join(stage, BINARY));

// plugin-packages：只拷打包好的 *.yingce-plugin，源码子目录不进载荷。
const packagesSource = join(UPSTREAM, "plugin-packages");
const packagesTarget = join(stage, "plugin-packages");
mkdirSync(packagesTarget, { recursive: true });
let packed = 0;
for (const name of readdirSync(packagesSource)) {
	if (!name.endsWith(".yingce-plugin")) continue;
	cpSync(join(packagesSource, name), join(packagesTarget, name));
	packed += 1;
}
if (packed === 0) throw new Error(`plugin-packages 里没有 .yingce-plugin：${packagesSource}`);

writeFileSync(
	join(stage, ".payload.json"),
	`${JSON.stringify({ payloadVersion: version, upstream: { tag: `v${version}`, commit: upstreamCommit() }, platform: PLATFORM }, null, 2)}\n`,
);
console.log(`\n组装 ${stage}\n  web-dist / ${BINARY} / plugin-packages（${packed} 个）/ .payload.json`);

// `--no-zip`：只产出 stage 目录。本地想在不动下载链路的前提下验证一次启动时用它。
if (process.argv.includes("--no-zip")) {
	console.log(`\n只组装目录（--no-zip）：${stage}`);
	process.exit(0);
}

const zip = join(OUT, `payload-${version}-${PLATFORM}.zip`);
rmSync(zip, { force: true });
if (process.platform === "win32") {
	run("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${stage}\\*' -DestinationPath '${zip}' -Force`], OUT);
} else {
	run("zip", ["-r", "-q", zip, "."], stage);
}

// 4) 打印要写回 manifest 的那几项
const bytes = statSync(zip).size;
const sha256 = createHash("sha256").update(readFileSync(zip)).digest("hex");
console.log(`\n产物 ${zip}`);
console.log(`  bytes  ${bytes}`);
console.log(`  sha256 ${sha256}`);
console.log(`\n把它写进 payload-manifest.json 的 platforms["${PLATFORM}"].payload，然后：`);
console.log(`  gh release upload plugin-open-ai-canvas-payloads ${zip.split(/[\\/]/).pop()} --clobber`);
console.log("  gh release upload plugin-open-ai-canvas-payloads payload-manifest.json --clobber");
