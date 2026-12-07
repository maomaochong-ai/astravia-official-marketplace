import { useTranslation } from "@astravia-org/plugin-sdk";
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
    const [instances, setInstances] = useState<string[]>(settings.instances);
    const [draftHost, setDraftHost] = useState("");
    const [scopes, setScopes] = useState(settings.scopes.join("\n"));
    const [codeRoots, setCodeRoots] = useState(settings.codeRoots.join("\n"));
    const [poll, setPoll] = useState(String(settings.pollMinutes));
    const [notify, setNotify] = useState(settings.notifyNew);
    const [glabPath, setGlabPath] = useState(settings.glabPath);
    const [handoffToChat, setHandoffToChat] = useState(settings.handoffTarget !== "current");
    const [saving, setSaving] = useState(false);
    const [checks, setChecks] = useState<Record<string, HostCheck | "pending">>({});
    const [loginHost, setLoginHost] = useState<string | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [diagnosis, setDiagnosis] = useState<string | null>(null);

    const hosts = configuredHosts({ ...settings, instances });
    const roots = parsePathList(codeRoots);
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);

    /** 把当前输入写回设置但不关闭——失焦时调用，用户不必记得点「保存」。 */
    const persist = () => {
        void onSave({
            ...settings,
            instances,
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
                instances,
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
                    <p className="m-0 line-clamp-3 rounded-lg bg-muted/40 px-2 py-1 font-mono text-[11px] leading-relaxed break-words text-muted-foreground" title={diagnosis}>
                        {diagnosis}
                    </p>
                ) : null}
                <section className="flex flex-col gap-2">
                    <div className="flex flex-col gap-0.5">
                        <span className="text-[12px] font-medium text-foreground">{t("settings.instances")}</span>
                        <span className="text-[11px] leading-relaxed text-muted-foreground">{t("settings.instancesHint")}</span>
                    </div>

                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                        {instances.map((host, index) => {
                            const state_ = checks[host];
                            const tone =
                                state_ === undefined
                                    ? "bg-muted-foreground/40"
                                    : state_ === "pending"
                                        ? "animate-pulse bg-sky-500"
                                        : state_.status === "ok"
                                            ? "bg-emerald-500"
                                            : state_.status === "token-invalid"
                                                ? "bg-amber-500"
                                                : "bg-red-500";
                            const usable = state_ !== undefined && state_ !== "pending" && state_.status === "ok";
                            return (
                                <li key={`${host}-${String(index)}`} className="flex flex-col gap-1 rounded-lg bg-muted/40 px-2 py-1.5">
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            value={host}
                                            onChange={(event) => {
                                                const next = [...instances];
                                                next[index] = event.target.value;
                                                setInstances(next);
                                            }}
                                            onBlur={persist}
                                            aria-label={t("settings.instanceAddress")}
                                            placeholder="gitlab.example.com"
                                            className="h-7 min-w-0 flex-1 rounded-md bg-background/70 px-2 font-mono text-[12px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        />
                                        <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${tone}`} />
                                        <button
                                            type="button"
                                            onClick={() => check(host)}
                                            aria-label={usable ? t("settings.recheck") : t("settings.checkNow")}
                                            title={state_ === undefined ? t("settings.checkNow") : detailOf(host, state_)}
                                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                                        >
                                            <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${state_ === "pending" ? "animate-spin" : ""}`} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next = instances.filter((_, at) => at !== index);
                                                setInstances(next);
                                                void onSave({ ...settings, instances: next });
                                            }}
                                            aria-label={t("settings.removeInstance")}
                                            title={t("settings.removeInstance")}
                                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                        >
                                            <span aria-hidden="true" className="icon-[solar--trash-bin-trash-linear] size-3.5" />
                                        </button>
                                    </div>
                                    {checks[host] !== undefined ? (
                                        <div className="flex min-w-0 items-start gap-1.5 pl-1 text-[11px] leading-snug">
                                            <span
                                                className={
                                                    state_ === "pending"
                                                        ? "min-w-0 flex-1 truncate text-muted-foreground"
                                                        : usable
                                                            ? "min-w-0 flex-1 truncate text-emerald-600 dark:text-emerald-400"
                                                            : "min-w-0 flex-1 truncate text-red-600 dark:text-red-400"
                                                }
                                                title={state_ === "pending" ? undefined : detailOf(host, state_)}
                                            >
                                                {state_ === "pending" || usable ? detailOf(host, state_) : detailOf(host, state_)}
                                            </span>
                                            {state_ !== "pending" && state_.status !== "ok" ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (state_.status === "not-installed" || state_.status === "command-disabled") {
                                                            deps.insertPrompt(installAndLoginPrompt({ host }, platform));
                                                            deps.notify(t("connect.handedOff"));
                                                            return;
                                                        }
                                                        setLoginHost(host);
                                                    }}
                                                    className="shrink-0 rounded-md bg-background px-1.5 py-0.5 text-[11px] whitespace-nowrap text-foreground hover:bg-accent"
                                                >
                                                    {state_.status === "not-installed" || state_.status === "command-disabled"
                                                        ? t("connect.askAiInstall")
                                                        : state_.status === "token-invalid"
                                                            ? t("settings.signInAgain")
                                                            : t("login.open")}
                                                </button>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </li>
                            );
                        })}
                    </ul>

                    <form
                        className="flex items-center gap-1.5"
                        onSubmit={(event) => {
                            event.preventDefault();
                            const value = draftHost.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
                            if (!value) return;
                            if (instances.some((entry) => entry.trim().toLowerCase() === value.toLowerCase())) {
                                setDraftHost("");
                                return;
                            }
                            const next = [...instances, value];
                            setInstances(next);
                            setDraftHost("");
                            void onSave({ ...settings, instances: next });
                            check(value);
                        }}
                    >
                        <input
                            value={draftHost}
                            onChange={(event) => setDraftHost(event.target.value)}
                            placeholder={t("settings.addInstancePlaceholder")}
                            aria-label={t("settings.addInstance")}
                            className="h-7 min-w-0 flex-1 rounded-md bg-muted/40 px-2 font-mono text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <button
                            type="submit"
                            disabled={!draftHost.trim()}
                            className="h-7 shrink-0 rounded-md bg-muted px-2 text-[12px] text-foreground hover:bg-accent disabled:opacity-50"
                        >
                            {t("settings.addInstance")}
                        </button>
                    </form>
                </section>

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

                <section className="flex flex-col gap-2">
                    <div className="flex items-start gap-2">
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-[12px] font-medium text-foreground">{t("settings.codeRoots")}</span>
                            <span className="text-[11px] leading-relaxed text-muted-foreground">{t("settings.codeRootsHint")}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setPickerOpen(true)}
                            className="h-7 shrink-0 rounded-md bg-muted px-2 text-[12px] text-foreground hover:bg-accent"
                        >
                            {t("settings.pickFolder")}
                        </button>
                    </div>
                    {roots.length ? (
                        <ul className="m-0 flex list-none flex-col gap-1 p-0">
                            {roots.map((root) => (
                                <li key={root} className="flex items-center gap-1.5 rounded-lg bg-muted/40 px-2 py-1">
                                    <span aria-hidden="true" className="icon-[solar--folder-linear] size-3.5 shrink-0 text-sky-500" />
                                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground" title={root}>
                                        {root}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = roots.filter((entry) => entry !== root);
                                            setCodeRoots(next.join("\n"));
                                            void onSave({ ...settings, instances, codeRoots: next });
                                        }}
                                        aria-label={t("settings.removeRoot")}
                                        title={t("settings.removeRoot")}
                                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                    >
                                        <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-3.5" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="m-0 text-[11px] text-muted-foreground">{t("settings.noRoots")}</p>
                    )}
                </section>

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
                    <label className="flex items-center gap-1.5 text-[12px] text-foreground" title={t("settings.handoffHint")}>
                        <input
                            type="checkbox"
                            checked={handoffToChat}
                            onChange={(event) => {
                                setHandoffToChat(event.target.checked);
                                void onSave({ ...settings, instances, handoffTarget: event.target.checked ? "chat" : "current" });
                            }}
                        />
                        {t("settings.handoff")}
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
                            instances,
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
