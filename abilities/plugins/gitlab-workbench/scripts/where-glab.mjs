/**
 * 在本机验证「找不到 glab」这套定位逻辑。
 *
 * 不用启动 Astravia，也不用插件运行时：把 locate() 的四步按同样顺序走一遍，打印每一步的
 * 结果与最终命中的路径。用户装完 glab 仍然显示「未安装」时，跑这个脚本就能看出断在哪一步：
 *
 *   node scripts/where-glab.mjs
 *
 * 与插件里 src/domain/glab-client.ts 的 locate() 保持一致（候选清单、shell 包装、PATHEXT）。
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const windows = process.platform === "win32";

async function works(file) {
    try {
        // Windows 传绝对路径必须 `cmd /c <path> <args…>`：交给 libuv 转义，带空格的路径才对。
        const hasPath = file.includes("/") || file.includes("\\");
        const cmd = windows && hasPath ? "cmd" : file;
        const args = cmd === "cmd" ? ["/c", file, "--version"] : ["--version"];
        const { stdout } = await run(cmd, args, { timeout: 8000, windowsHide: true });
        return stdout.trim();
    } catch {
        return null;
    }
}

async function lookupOnPath() {
    try {
        const { stdout } = await run(windows ? "where" : "which", ["glab"], { timeout: 8000, windowsHide: true });
        return stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    } catch {
        return [];
    }
}

async function environmentHome() {
    try {
        const { stdout } = await run(windows ? "cmd" : "sh", [windows ? "/c" : "-c", windows ? "echo %LOCALAPPDATA%" : "printf %s \"$HOME\""], {
            timeout: 8000,
            windowsHide: true,
        });
        const value = stdout.trim();
        if (!value || value.includes("%LOCALAPPDATA%")) return null;
        return windows ? value.replace(/[\\/]AppData[\\/]Local$/i, "").replace(/\\/g, "/") : value;
    } catch {
        return null;
    }
}

function candidatesFromHome(home, isWindows) {
    if (isWindows) {
        const root = home.replace(/\//g, "\\").replace(/\\+$/, "");
        const local = `${root}\\AppData\\Local`;
        return [
            `${local}\\Programs\\glab\\glab.exe`,
            `${local}\\Programs\\GitLab CLI\\glab.exe`,
            `${local}\\Programs\\GitLab CLI\\bin\\glab.exe`,
            `${local}\\Microsoft\\WinGet\\Links\\glab.exe`,
            `${root}\\scoop\\shims\\glab.exe`,
        ];
    }
    const root = home.replace(/\\/g, "/").replace(/\/+$/, "");
    return [`${root}/.local/bin/glab`, `${root}/bin/glab`];
}

const found = [];
console.log(`platform: ${process.platform}  shell: ${windows ? "cmd" : "sh"}`);

// 1. PATH 上的名字
let version = await works("glab");
console.log(`1. PATH 上的 glab            → ${version ?? "未命中"}`);
if (version) found.push({ step: 1, file: "glab", version });

// 2. where / which
const onPath = await lookupOnPath();
console.log(`2. ${windows ? "where" : "which"} glab            → ${onPath.length ? onPath.join(", ") : "未命中"}`);
for (const file of onPath) {
    if (found.length) break;
    version = await works(file);
    if (version) found.push({ step: 2, file, version });
}

// 3. 环境变量拼出的 per-user 安装位置
const home = await environmentHome();
console.log(`3. ${windows ? "%LOCALAPPDATA%" : "$HOME"}        → ${home ?? "拿不到"}`);
if (home) {
    for (const file of candidatesFromHome(home, windows)) {
        const exists = existsSync(file);
        if (!exists) continue;
        version = await works(file);
        console.log(`   ${exists ? "存在" : "缺失"}  ${file}  → ${version ?? "跑不起来"}`);
        if (version && !found.length) found.push({ step: 3, file, version });
    }
}

// 4. 系统级目录
for (const file of windows
    ? ["C:\\Program Files\\GitLab CLI\\bin\\glab.exe", "C:\\Program Files\\glab\\glab.exe", "C:\\ProgramData\\chocolatey\\bin\\glab.exe"]
    : ["/usr/local/bin/glab", "/opt/homebrew/bin/glab", "/usr/bin/glab"]) {
    if (found.length) break;
    if (!existsSync(file)) continue;
    version = await works(file);
    console.log(`4. ${file} → ${version ?? "跑不起来"}`);
    if (version) found.push({ step: 4, file, version });
}

console.log("");
if (found.length) {
    console.log(`命中：第 ${found[0].step} 步 → ${found[0].file}（${found[0].version}）`);
    if (found[0].step === 1 && version) {
        console.log("插件里这一步等价于直接跑 `glab`；若插件仍说未安装，检查清单是否声明了 glab。");
    }
    process.exitCode = 0;
} else {
    console.log("四步都没有命中：glab 确实不在这台机器上，或安装目录不在上述位置。");
    process.exitCode = 1;
}
