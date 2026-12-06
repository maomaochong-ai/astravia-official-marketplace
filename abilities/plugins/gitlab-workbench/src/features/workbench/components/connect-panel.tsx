import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import { INSTALL_COMMANDS, installAndLoginPrompt, platformOf, type PlatformKey } from "../../../domain/connect-guide";
import { DEFAULT_HOST } from "../../../domain/instance";
import { EmptyState } from "../../../shared/components/empty-state";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Need = "not-installed" | "not-authenticated" | "token-invalid" | "command-disabled" | "error";

/**
 * 连不上 GitLab 时的引导。
 *
 * 两条路，按用户实际处境分开：
 *   - 没装 CLI：让对话里的 AI 去装（系统级安装应该看得见、可打断），或复制命令自己跑；
 *   - 装了没登录：直接开登录弹窗，在插件里授权，不用来回切终端。
 * 设置入口不放在这里——它已经在宿主页头，出现两次只会让人犹豫点哪个。
 */
export function ConnectPanel({
    need,
    host,
    message,
    deps,
    onLogin,
    onRetry,
}: {
    need: Need;
    host?: string;
    message?: string;
    deps: WorkbenchDeps;
    onLogin: () => void;
    onRetry: () => void;
}) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const [found, setFound] = useState<{ file: string; version: string } | null>(null);
    const [diagnosis, setDiagnosis] = useState<string | null>(null);
    const [commands, setCommands] = useState<Array<{ name: string; state: string }>>([]);

    // 定位结果直接展示：找到了就写出版本与路径，没找到也不让人猜。
    useEffect(() => {
        let live = true;
        void deps.client
            .describeExecutable()
            .then((result) => {
                if (live) setFound(result);
            })
            .catch(() => undefined);
        // 没找到时把 `glab --version` 的原始输出贴出来：宿主的门禁错误（"Command disabled by user"）
        // 与真的没装（ENOENT）长得很像，只有原文能区分。
        void deps.client
            .probeCommands()
            .then((result) => {
                if (live) setCommands(result);
            })
            .catch(() => undefined);
        void deps.client
            .diagnose()
            .then((result) => {
                if (live && !result.ok) setDiagnosis(result.detail);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [deps.client]);
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);
    const target = { host: host || DEFAULT_HOST };

    const handToAi = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("connect.handedOff"));
    };

    const copyCommand = async () => {
        const command = need === "not-installed" ? INSTALL_COMMANDS[platform] : `glab auth login --hostname ${target.host}`;
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            deps.notify(t("connect.copyFailed", { command }));
        }
    };

    const primary = "rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90";
    const secondary = "rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent";
    const quiet = "rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50";

    // 宿主的门禁错误与「真的没装」长得一样，只有原文能区分：据此换标题与说明。
    const blocked = need === "not-installed" && diagnosis !== null && /disabled by user|not declared/i.test(diagnosis);

    return (
        <EmptyState
            tone={need === "error" ? "warning" : "neutral"}
            title={blocked ? t("connect.blocked.title") : t(`connect.${need}.title`)}
            actions={[
                need === "not-installed" ? (
                    <button key="ai" type="button" onClick={() => handToAi(installAndLoginPrompt(target, platform))} className={primary}>
                        {t("connect.askAiInstall")}
                    </button>
                ) : (
                    <button key="login" type="button" onClick={onLogin} className={primary}>
                        {t("login.open")}
                    </button>
                ),
                need === "not-installed" ? (
                    <button key="copy" type="button" onClick={() => void copyCommand()} className={secondary}>
                        {copied ? t("common.copied") : t("connect.copyCommand")}
                    </button>
                ) : null,
                <button key="retry" type="button" onClick={onRetry} className={quiet}>
                    {need === "not-installed" ? t("connect.retryInstalled") : t("connect.retry")}
                </button>,
                deps.store.requestSettings ? (
                    <button key="settings" type="button" onClick={() => deps.store.requestSettings()} className={quiet}>
                        {t("connect.openSettings")}
                    </button>
                ) : null,
            ]}
        >
            {blocked ? t("connect.blocked.body") : t(`connect.${need}.body`, { host: target.host, command: INSTALL_COMMANDS[platform], message: message ?? "" })}
            {found && need === "not-installed" ? (
                <span className="mt-1 block max-w-sm text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">{t("connect.foundButBlocked")}</span>
            ) : null}
            {commands.length ? (
                <span className="mt-1 flex max-w-sm flex-wrap items-center justify-center gap-1">
                    {commands.map((command) => (
                        <span
                            key={command.name}
                            className={`rounded-full px-1.5 py-px font-mono text-[10px] ${
                                command.state === "ok"
                                    ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                                    : command.state === "missing"
                                      ? "bg-muted text-muted-foreground"
                                      : "bg-amber-500/14 text-amber-700 dark:text-amber-400"
                            }`}
                            title={t(`connect.commandState.${command.state}`)}
                        >
                            {command.name}
                        </span>
                    ))}
                </span>
            ) : null}
            {!found && diagnosis ? (
                <span className="mt-1 block max-w-sm font-mono text-[10px] leading-relaxed break-all text-muted-foreground/80">{diagnosis}</span>
            ) : null}
            <span className="mt-1 block font-mono text-[10px] break-all text-muted-foreground/70">
                {found ? `glab ${found.version || "?"} · ${found.file}` : `plugin ${deps.version}`}
            </span>
        </EmptyState>
    );
}
