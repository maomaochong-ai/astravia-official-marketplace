import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { DEFAULT_HOST, normalizeHost } from "../../../domain/instance";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 登录一个 GitLab 实例，不用离开 Astravia。
 *
 * 自建实例的浏览器 OAuth 回调经常走不通（VPN、内网 DNS、issuer 和站点域名不一致），CLI 的
 * 交互式登录也没法在插件里完成。所以这里做成一屏：先在浏览器里建一个 token（按钮直达、名称与
 * scope 已预填），粘回来，插件执行 `glab auth login --token`，成功后立刻验证并刷新面板。
 *
 * token 只在这里用一次：插件不写自己的存储，CLI 把凭据放进它自己的配置。
 */
export function LoginDialog({
    deps,
    host,
    onClose,
    onSuccess,
}: {
    deps: WorkbenchDeps;
    host?: string;
    onClose: () => void;
    onSuccess: () => void;
}) {
    const { t } = useTranslation();
    const target = normalizeHost(host ?? "") ?? DEFAULT_HOST;
    const [token, setToken] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // GitLab 16+ 支持用查询参数预填 token 名称与 scope，用户少点几次。
    const tokenUrl = `https://${target}/-/user_settings/personal_access_tokens?name=Astravia&scopes=api,read_api`;

    const submit = async () => {
        if (!token.trim()) return;
        setBusy(true);
        setError(null);
        try {
            const result = await deps.client.loginWithToken(target, token);
            if (!result.ok) {
                setError(result.message);
                return;
            }
            // 登录成功：立刻探测一次，侧栏 / 活动栏随之就能出数据。
            deps.client.forgetExecutable();
            await deps.store.refresh();
            deps.notify(t("login.done", { host: target }));
            onSuccess();
            onClose();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    };

    return (
        <PluginDialog
            title={t("login.title", { host: target })}
            onClose={onClose}
            footer={
                <>
                    <button type="button" onClick={onClose} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("common.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void submit()}
                        disabled={busy || !token.trim()}
                        className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {busy ? t("login.signingIn") : t("login.submit")}
                    </button>
                </>
            }
        >
            <ol className="m-0 flex list-decimal flex-col gap-2 pl-4 text-[12px] leading-relaxed text-foreground">
                <li>
                    {t("login.step1")}
                    <button
                        type="button"
                        onClick={() => deps.openExternal(tokenUrl)}
                        className="ml-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-primary hover:underline"
                    >
                        {t("login.openPage")}
                    </button>
                </li>
                <li>{t("login.step2")}</li>
                <li>{t("login.step3")}</li>
            </ol>

            <label className="mt-3 flex flex-col gap-1">
                <span className="text-[12px] font-medium text-foreground">{t("login.tokenLabel")}</span>
                <input
                    type="password"
                    aria-label={t("login.tokenLabel")}
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") void submit();
                    }}
                    placeholder="glpat-…"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
                <span className="text-[11px] text-muted-foreground">{t("login.tokenHint")}</span>
            </label>

            {error ? <p className="m-0 mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-[12px] text-destructive">{error}</p> : null}
        </PluginDialog>
    );
}
