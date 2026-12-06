import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { INSTALL_COMMANDS, installAndLoginPrompt, loginPrompt, platformOf, type PlatformKey } from "../../../domain/connect-guide";
import { DEFAULT_HOST } from "../../../domain/instance";
import { EmptyState } from "../../../shared/components/empty-state";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Need = "not-installed" | "not-authenticated" | "command-disabled" | "error";

/**
 * 连不上 GitLab 时的引导。
 *
 * 旧版本只写一句「安装 glab 并登录」，用户不知道下一步做什么。这里把它变成三个可点的动作：
 * 让对话里的 AI 去装/登录（带平台命令与验证步骤）、复制命令自己跑、以及装好后重新探测。
 * 插件不执行安装本身——系统级软件的安装应该看得见、可打断。
 */
export function ConnectPanel({
    need,
    host,
    message,
    deps,
    onOpenSettings,
    onRetry,
}: {
    need: Need;
    host?: string;
    message?: string;
    deps: WorkbenchDeps;
    onOpenSettings: () => void;
    onRetry: () => void;
}) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);
    const target = { host: host || DEFAULT_HOST };
    const retryBusy = need === "error";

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

    return (
        <EmptyState
            tone={need === "error" ? "warning" : "neutral"}
            title={t(`connect.${need}.title`)}
            actions={
                <>
                    <button
                        type="button"
                        onClick={() => handToAi(need === "not-installed" ? installAndLoginPrompt(target, platform) : loginPrompt(target))}
                        className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90"
                    >
                        {need === "not-installed" ? t("connect.askAiInstall") : t("connect.askAiLogin")}
                    </button>
                    <button type="button" onClick={() => void copyCommand()} className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent">
                        {copied ? t("common.copied") : t("connect.copyCommand")}
                    </button>
                    <button type="button" onClick={onRetry} disabled={retryBusy} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50">
                        {t("connect.retry")}
                    </button>
                    <button type="button" onClick={onOpenSettings} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("connect.openSettings")}
                    </button>
                </>
            }
        >
            {t(`connect.${need}.body`, { host: target.host, command: INSTALL_COMMANDS[platform], message: message ?? "" })}
        </EmptyState>
    );
}
