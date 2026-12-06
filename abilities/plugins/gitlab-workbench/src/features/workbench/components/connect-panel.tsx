import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import { INSTALL_COMMANDS, installAndLoginPrompt, platformOf, type PlatformKey } from "../../../domain/connect-guide";
import { DEFAULT_HOST } from "../../../domain/instance";
import { EmptyState } from "../../../shared/components/empty-state";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

type Need = "not-installed" | "not-authenticated" | "token-invalid" | "command-disabled" | "error";

const primary = "rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90";
const secondary = "rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent";
const quiet = "rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50";

/**
 * 连不上 GitLab 时的引导。
 *
 * 这一块**先自证再表态**：组件自己探测一次 glab，探测到的结果优先于 store 里的连接状态。
 * 早先的版本只看 store，于是出现过「底部显示 glab 1.135.0、标题却说没有安装」的自相矛盾——
 * 那是上一次失败结论留在缓存里。现在一旦自证成功，界面直接进入「可以登录」，并自动请宿主重查一次。
 *
 * 文案只留一行：这类界面出现时用户正在被拦住，长段落只会增加噪音。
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
    const [asked, setAsked] = useState(false);
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);
    const target = { host: host || DEFAULT_HOST };

    useEffect(() => {
        let live = true;
        void deps.client
            .describeExecutable()
            .then((result) => {
                if (!live) return;
                setFound(result);
                // 自证成功但 store 还停在「没装」：请它重查一次，避免状态继续错下去。
                if (result && need === "not-installed" && !asked) {
                    setAsked(true);
                    onRetry();
                }
            })
            .catch(() => undefined);
        void deps.client
            .probeCommands()
            .then((result) => live && setCommands(result))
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
        // 只在需要时探测一次；重试由外部触发。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deps.client]);

    // 自证成功 → 真正的下一步是登录，而不是继续谈安装。
    const effectiveNeed: Need = found && need === "not-installed" ? "not-authenticated" : need;
    const blocked = effectiveNeed === "not-installed" && diagnosis !== null && /disabled by user|not declared/i.test(diagnosis);
    const relevant = commands.filter((command) =>
        platform === "win32"
            ? ["glab", "git", "where", "cmd"].includes(command.name)
            : ["glab", "git", "which", "sh"].includes(command.name),
    );
    const toneOf = (state: string) =>
        state === "ok" ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" : state === "missing" ? "bg-muted text-muted-foreground" : "bg-amber-500/14 text-amber-700 dark:text-amber-400";

    const handToAi = (prompt: string) => {
        deps.insertPrompt(prompt);
        deps.notify(t("connect.handedOff"));
    };

    const copyCommand = async () => {
        const command = effectiveNeed === "not-installed" ? INSTALL_COMMANDS[platform] : `glab auth login --hostname ${target.host} --git-protocol https --api-protocol https`;
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            deps.notify(t("connect.copyFailed", { command }));
        }
    };

    const title = found
        ? t("connect.ready.title", { host: target.host })
        : blocked
          ? t("connect.blocked.title")
          : t(`connect.${effectiveNeed}.title`, { host: target.host });

    return (
        <EmptyState tone={effectiveNeed === "error" ? "warning" : "neutral"} title={title}>
            <span className="block max-w-sm">
                {found
                    ? t("connect.ready.body", { host: target.host })
                    : blocked
                      ? t("connect.blocked.bodyShort")
                      : t(`connect.${effectiveNeed}.bodyOneLine`, { host: target.host, command: INSTALL_COMMANDS[platform], message: message ?? "" })}
            </span>

            {relevant.length ? (
                <span className="mt-2 flex flex-wrap items-center justify-center gap-1">
                    {relevant.map((command) => (
                        <span
                            key={command.name}
                            className={`rounded-full px-1.5 py-px font-mono text-[10px] ${toneOf(command.state)}`}
                            title={t(`connect.commandState.${command.state}`)}
                        >
                            {command.name}
                        </span>
                    ))}
                </span>
            ) : null}

            <span className="mt-2 flex max-w-sm flex-wrap items-center justify-center gap-1 font-mono text-[10px] break-all text-muted-foreground/80">
                {found ? (
                    <>
                        <span className="rounded bg-muted px-1 text-emerald-600 dark:text-emerald-400">glab {found.version || "?"}</span>
                        <span>{found.file}</span>
                    </>
                ) : (
                    <>
                        <span className="rounded bg-muted px-1">v{deps.version}</span>
                        {diagnosis ? <span className="line-clamp-2">{diagnosis}</span> : null}
                    </>
                )}
            </span>

            <span className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                {found || effectiveNeed === "not-authenticated" || effectiveNeed === "token-invalid" ? (
                    <>
                        <button type="button" onClick={onLogin} className={primary}>
                            {effectiveNeed === "token-invalid" ? t("settings.signInAgain") : t("login.open")}
                        </button>
                        <button type="button" onClick={onRetry} className={quiet}>
                            {t("connect.retry")}
                        </button>
                    </>
                ) : blocked || effectiveNeed === "command-disabled" ? (
                    <>
                        <button type="button" onClick={() => handToAi(t("connect.blocked.askAi", { host: target.host }))} className={primary}>
                            {t("connect.askAiInstall")}
                        </button>
                        <button type="button" onClick={onRetry} className={quiet}>
                            {t("connect.retry")}
                        </button>
                    </>
                ) : effectiveNeed === "error" ? (
                    <button type="button" onClick={onRetry} className={primary}>
                        {t("connect.retry")}
                    </button>
                ) : (
                    <>
                        <button type="button" onClick={() => handToAi(installAndLoginPrompt(target, platform))} className={primary}>
                            {t("connect.askAiInstall")}
                        </button>
                        <button type="button" onClick={() => void copyCommand()} className={secondary}>
                            {copied ? t("common.copied") : t("connect.copyCommand")}
                        </button>
                        <button type="button" onClick={onRetry} className={quiet}>
                            {t("connect.retryInstalled")}
                        </button>
                    </>
                )}
            </span>
        </EmptyState>
    );
}
