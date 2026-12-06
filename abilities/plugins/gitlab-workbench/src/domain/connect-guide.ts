import { DEFAULT_HOST } from "./instance";

/**
 * 把「装 CLI / 登录」交给对话里的 AI。
 *
 * 用户看到「安装 glab」时通常不知道下一步该做什么：装在哪、用什么包管理器、登录要哪个参数。
 * 这些都能由宿主里的 AI 在自己机器上执行，所以插件给出一段带平台的提示词，用户点一下就把
 * 任务交给对话；插件自己不执行安装（不该替用户装系统级软件）。
 */

export type PlatformKey = "darwin" | "win32" | "linux" | "other";

export function platformOf(userAgent: string): PlatformKey {
    if (/Windows/i.test(userAgent)) return "win32";
    if (/Mac OS X|Macintosh/i.test(userAgent)) return "darwin";
    if (/Linux/i.test(userAgent)) return "linux";
    return "other";
}

/** 每个平台的官方安装方式，用于提示词与「复制命令」。 */
export const INSTALL_COMMANDS: Record<PlatformKey, string> = {
    darwin: "brew install glab",
    win32: "winget install --id GitLab.GLab -e",
    linux: "sudo apt install glab   # 或：sudo dnf install glab",
    other: "https://gitlab.com/gitlab-org/cli#installation",
};

export interface ConnectTarget {
    /** 实例主机名；缺省用 gitlab.com。 */
    host?: string;
}

function hostOf(target: ConnectTarget): string {
    return target.host?.trim() || DEFAULT_HOST;
}

/**
 * 「帮我装好并登录」的提示词。
 *
 * 写成可执行的任务而不是一条命令：AI 能判断包管理器、能处理 sudo 与网络代理（自建实例常在 VPN 后），
 * 装完还会自己验证一次。
 */
export function installAndLoginPrompt(target: ConnectTarget, platform: PlatformKey): string {
    const host = hostOf(target);
    return [
        `帮我在这台机器上装好 GitLab CLI（glab）并登录 ${host}，然后用 glab auth status 验证。`,
        "",
        "步骤：",
        `1. 先检查是否已安装：\`glab --version\`。已安装就跳过安装。`,
        `2. 没装就按本机平台安装。参考：${INSTALL_COMMANDS[platform]}。装完确认版本号能打印出来。`,
        `3. 登录这个实例：\`glab auth login --hostname ${host}\`。如果浏览器 OAuth 回调走不通（自建实例在 VPN 或内网后面很常见），改用 Personal Access Token：\`glab auth login --hostname ${host} --token <token>\`，token 需要 api 与 read_api scope；向我要 token 时不要自己编一个。`,
        `4. 验证：\`glab auth status --hostname ${host}\` 应该显示已登录。再用 \`glab api --hostname ${host} "projects?membership=true&per_page=1"\` 确认能读到项目。`,
        "5. 把每一步的实际输出贴给我；失败时说明是哪一步、报了什么错，不要跳过。",
        "",
        "不要修改我的全局 git 配置，也不要把 token 写进任何文件或提交。",
    ].join("\n");
}

/** 已装好 CLI 但没登录时的提示词。 */
export function loginPrompt(target: ConnectTarget): string {
    const host = hostOf(target);
    return [
        `帮我登录 GitLab 实例 ${host}。`,
        "",
        `1. 先跑 \`glab auth status --hostname ${host}\` 看当前状态。`,
        `2. 没登录就执行 \`glab auth login --hostname ${host}\`；如果 OAuth 回调不通（VPN / 内网 / issuer 与域名不一致），改 \`glab auth login --hostname ${host} --token <token>\`，token 需要 api 与 read_api scope。`,
        `3. 验证：\`glab api --hostname ${host} "projects?membership=true&per_page=1"\` 能返回项目列表。`,
        "把实际输出贴给我。不要把 token 写进文件或提交。",
    ].join("\n");
}

/** 目录里有 git 但认不出 GitLab 项目时，让 AI 去查原因。 */
export function diagnoseRemotePrompt(cwd: string): string {
    return [
        `帮我查一下这个目录为什么没有被识别成 GitLab 项目：${cwd}`,
        "",
        "1. `git -C <目录> remote -v` 看有哪些 remote。",
        "2. 如果 remote 指向自建 GitLab，把这个主机名告诉我（我不确定它是否已经加进插件设置）。",
        "3. 如果只有一个非 GitLab 的 remote，说明它连的是哪个服务，以及要不要加一个 GitLab remote。",
        "只读，不要改动 remote。",
    ].join("\n");
}
