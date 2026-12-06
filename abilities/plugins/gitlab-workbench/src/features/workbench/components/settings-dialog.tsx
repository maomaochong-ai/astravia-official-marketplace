import { useActivityTab, useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { installAndLoginPrompt, platformOf, type PlatformKey } from "../../../domain/connect-guide";
import { LoginDialog } from "./login-dialog";
import { FolderPickerDialog } from "./folder-picker";
import { configuredHosts, parseList, parsePathList, type WorkbenchSettings } from "../../../domain/settings";
import type { HostCheck } from "../../../domain/workbench-store";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * Instances, scopes and polling.
 *
 * Checking a host runs a real request, so "signed in" means the token actually works — a plain
 * `glab auth status` misses instances whose entry glab stores under another name. When a host is
 * not usable the panel offers the one action that fixes it (install or sign in through the AI)
 * instead of leaving a red dot to interpret.
 */
export function SettingsDialog({
    settings,
    deps,
    onClose,
    onSave,
    onCheck,
}: {
    settings: WorkbenchSettings;
    deps: WorkbenchDeps;
    onClose: () => void;
    onSave: (next: WorkbenchSettings) => Promise<void>;
    onCheck: (host: string) => Promise<HostCheck>;
}) {
    const { t } = useTranslation();
    const { cwd } = useActivityTab();
    const [instances, setInstances] = useState(settings.instances.join("\n"));
    const [scopes, setScopes] = useState(settings.scopes.join("\n"));
    const [codeRoots, setCodeRoots] = useState(settings.codeRoots.join("\n"));
    const [poll, setPoll] = useState(String(settings.pollMinutes));
    const [notify, setNotify] = useState(settings.notifyNew);
    const [glabPath, setGlabPath] = useState(settings.glabPath);
    const [saving, setSaving] = useState(false);
    const [checks, setChecks] = useState<Record<string, HostCheck | "pending">>({});
    const [loginHost, setLoginHost] = useState<string | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [diagnosis, setDiagnosis] = useState<string | null>(null);

    const hosts = configuredHosts({ ...settings, instances: parsePathList(instances) });
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);

    /** 把当前输入写回设置但不关闭——失焦时调用，用户不必记得点「保存」。 */
    const persist = () => {
        void onSave({
            ...settings,
            instances: parsePathList(instances),
            scopes: parseList(scopes),
            codeRoots: parsePathList(codeRoots),
            pollMinutes: Math.max(0, Math.min(120, Number(poll) || 0)),
            notifyNew: notify,
        });
    };

    const save = async () => {
        setSaving(true);
        try {
            await onSave({
                ...settings,
                instances: parsePathList(instances),
                scopes: parseList(scopes),
                codeRoots: parsePathList(codeRoots),
                pollMinutes: Math.max(0, Math.min(120, Number(poll) || 0)),
                notifyNew: notify,
                glabPath: glabPath.trim(),
            });
            onClose();
        } finally {
            setSaving(false);
        }
    };

    const check = (host: string) => {
        setChecks((previous) => ({ ...previous, [host]: "pending" }));
        void onCheck(host)
            .then((result) => setChecks((previous) => ({ ...previous, [host]: result })))
            .catch((error: unknown) =>
                setChecks((previous) => ({ ...previous, [host]: { status: "error", message: error instanceof Error ? error.message : String(error) } })),
            );
    };

    const detailOf = (host: string, status: HostCheck | "pending"): string => {
        if (status === "pending") return t("settings.checking");
        switch (status.status) {
            case "ok": {
                // 实例不返回总数时只说「至少 N 个」，不要把它显示成 0。
                const text = status.exact ? t("settings.checkProjects", { count: status.projects }) : t("settings.checkProjectsAtLeast", { count: status.projects });
                // 0 个项目最容易让人以为「没登录」：把账号名摆出来。
                return status.user && status.projects === 0 ? `${status.user} · ${text}` : text;
            }
            case "token-invalid":
                return t("settings.checkTokenInvalid");
            case "not-authenticated":
                return t("settings.checkNotLoggedIn");
            case "not-installed":
                return t("settings.checkNotInstalled");
            case "command-disabled":
                return t("connect.command-disabled.title");
            default:
                return status.message;
        }
    };

    return (
        <PluginDialog
            title={t("settings.title")}
            onClose={onClose}
            footer={
                <>
                    <button type="button" onClick={onClose} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("common.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void save()}
                        disabled={saving}
                        className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {t("common.save")}
                    </button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                {diagnosis ? (
                    <p className="m-0 rounded-lg bg-muted/40 px-2 py-1 font-mono text-[11px] leading-relaxed break-all text-muted-foreground">{diagnosis}</p>
                ) : null}
                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.instances")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.instancesHint")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.instancesNormalized", { hosts: hosts.join("、") })}</span>
                    <textarea
                        value={instances}
                        onChange={(event) => setInstances(event.target.value)}
                        onBlur={persist}
                        rows={3}
                        placeholder="gitlab.com"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {hosts.map((host) => {
                            const check_ = checks[host];
                            const tone =
                                check_ === undefined
                                    ? "bg-muted-foreground/40"
                                    : check_ === "pending"
                                        ? "animate-pulse bg-sky-500"
                                        : check_.status === "ok"
                                            ? "bg-emerald-500"
                                            : check_.status === "token-invalid"
                                                ? "bg-amber-500"
                                                : "bg-red-500";
                            return (
                                <button
                                    key={host}
                                    type="button"
                                    onClick={() => check(host)}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background px-2.5 py-1 text-[11px] text-foreground transition-colors hover:bg-accent"
                                >
                                    <span aria-hidden="true" className={`size-1.5 rounded-full ${tone}`} />
                                    {host}
                                </button>
                            );
                        })}
                        <span className="ml-auto text-[11px] text-muted-foreground">{t("settings.checkLogin")}</span>
                    </div>
                    {Object.entries(checks).map(([host, status]) => {
                        const ok = status !== "pending" && status.status === "ok";
                        const tone = status === "pending" ? "text-muted-foreground" : ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400";
                        const missingCli = status !== "pending" && status.status === "not-installed";
                        return (
                            <div key={host} className="flex min-w-0 items-start gap-2 text-[11px] leading-5">
                                <span className={`min-w-0 flex-1 truncate ${tone}`} title={`${host}: ${detailOf(host, status)}`}>
                                    <span className="font-medium text-foreground">{host}</span>
                                    <span className="mx-1 text-muted-foreground/60">·</span>
                                    {detailOf(host, status)}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (status === "pending") return;
                                        if (status.status === "ok") {
                                            check(host);
                                            return;
                                        }
                                        if (status.status === "not-installed" || status.status === "command-disabled") {
                                            deps.insertPrompt(installAndLoginPrompt({ host }, platform));
                                            deps.notify(t("connect.handedOff"));
                                            return;
                                        }
                                        // 未登录 / 令牌失效 / 其他错误：开登录弹窗，目标就是这一行。
                                        setLoginHost(host);
                                    }}
                                    className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
                                >
                                    {status === "pending"
                                        ? t("settings.checking")
                                        : status.status === "ok"
                                          ? t("settings.recheck")
                                          : status.status === "not-authenticated"
                                            ? t("login.open")
                                            : status.status === "token-invalid"
                                              ? t("settings.signInAgain")
                                              : status.status === "not-installed" || status.status === "command-disabled"
                                                ? t("connect.askAiInstall")
                                                : t("connect.retry")}
                                </button>
                            </div>
                        );
                    })}
                    {!Object.keys(checks).length ? (
                        <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">{t("settings.checkHint")}</p>
                    ) : null}
                </div>

                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.glabPath")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.glabPathHint")}</span>
                    <input
                        type="text"
                        value={glabPath}
                        onChange={(event) => setGlabPath(event.target.value)}
                        placeholder="C:\\Users\\me\\AppData\\Local\\Programs\\glab\\glab.exe"
                        className="w-full rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.scopes")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.scopesHint")}</span>
                    <textarea
                        value={scopes}
                        onChange={(event) => setScopes(event.target.value)}
                        onBlur={persist}
                        rows={2}
                        placeholder="group/subgroup"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <label className="flex flex-col gap-1">
                    <span className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-foreground">{t("settings.codeRoots")}</span>
                        <button
                            type="button"
                            onClick={() => setPickerOpen(true)}
                            className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground hover:bg-accent"
                        >
                            {t("settings.pickFolder")}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const dir = cwd?.trim();
                                if (!dir) {
                                    deps.notify(t("settings.noCwd"));
                                    return;
                                }
                                const next = [dir, ...parsePathList(codeRoots).filter((entry) => entry !== dir)];
                                setCodeRoots(next.join("\n"));
                                persist();
                            }}
                            className="rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                            title={t("settings.useCurrentDirHint")}
                        >
                            {t("settings.useCurrentDir")}
                        </button>
                    </span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.codeRootsHint")}</span>
                    <textarea
                        value={codeRoots}
                        onChange={(event) => setCodeRoots(event.target.value)}
                        onBlur={persist}
                        rows={2}
                        placeholder="/Users/me/code"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-[12px] text-foreground">
                        <span>{t("settings.poll")}</span>
                        <input
                            type="number"
                            min={0}
                            max={120}
                            value={poll}
                            onChange={(event) => setPoll(event.target.value)}
                            className="h-7 w-16 rounded-md bg-muted/60 px-2 text-[12px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    </label>
                    <span className="flex-1" />
                    <label className="flex items-center gap-1.5 text-[12px] text-foreground">
                        <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
                        {t("settings.notify")}
                    </label>
                </div>
            </div>
            {pickerOpen ? (
                <FolderPickerDialog
                    deps={deps}
                    onClose={() => setPickerOpen(false)}
                    onPick={(path) => {
                        const next = [path, ...parsePathList(codeRoots).filter((entry) => entry !== path)];
                        setCodeRoots(next.join("\n"));
                        void onSave({
                            ...settings,
                            instances: parsePathList(instances),
                            scopes: parseList(scopes),
                            codeRoots: next,
                            pollMinutes: Math.max(0, Math.min(120, Number(poll) || 0)),
                            notifyNew: notify,
                        });
                    }}
                />
            ) : null}
            {loginHost ? (
                <LoginDialog
                    deps={deps}
                    host={loginHost}
                    knownHosts={hosts}
                    onClose={() => setLoginHost(null)}
                    onSuccess={() => {
                        deps.client.forgetExecutable();
                        void deps.store.refresh();
                        check(loginHost);
                    }}
                />
            ) : null}
        </PluginDialog>
    );
}
