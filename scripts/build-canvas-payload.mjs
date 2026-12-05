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
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

function run(command, args, cwd) {
	console.log(`\n$ ${command} ${args.join(" ")}   (cwd ${cwd})`);
	execFileSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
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
const goOs = PLATFORM.split("-")[0];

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

// 2) 后端：交叉编译出单文件二进制。
// ldflags 用 `-X=importpath.name=value` 这种**不带空格**的写法：Windows 上
// execFileSync 把含空格的参数交给 CreateProcess 时会被重新分词，`-s -w` 会被当成
// go 自己的 flag 并报 `flag provided but not defined: -w`。
run(
	"go",
	["build", "-trimpath", `-ldflags=-X=main.version=v${version}`, "-o", join(OUT, BINARY), "./cmd/server"],
	join(UPSTREAM, "backend"),
);

// 3) 组装成 payload 目录 + zip
const stage = join(OUT, `payload-${version}-${PLATFORM}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
writeFileSync(join(OUT, ".gitignore"), "# 构建中间产物，不要进上游仓库\n*\n");
cpSync(join(UPSTREAM, "web/dist"), join(stage, "web/dist"), { recursive: true });
cpSync(join(OUT, BINARY), join(stage, BINARY));
writeFileSync(
	join(stage, "payload.json"),
	`${JSON.stringify({ version, platform: PLATFORM, upstream: version, builtAt: new Date().toISOString() }, null, 2)}\n`,
);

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
