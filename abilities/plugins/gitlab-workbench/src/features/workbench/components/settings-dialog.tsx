import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { installAndLoginPrompt, loginPrompt, platformOf, type PlatformKey } from "../../../domain/connect-guide";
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
    const [instances, setInstances] = useState(settings.instances.join("\n"));
    const [scopes, setScopes] = useState(settings.scopes.join("\n"));
    const [codeRoots, setCodeRoots] = useState(settings.codeRoots.join("\n"));
    const [poll, setPoll] = useState(String(settings.pollMinutes));
    const [notify, setNotify] = useState(settings.notifyNew);
    const [saving, setSaving] = useState(false);
    const [checks, setChecks] = useState<Record<string, HostCheck | "pending">>({});

    const hosts = configuredHosts({ ...settings, instances: parsePathList(instances) });
    const platform: PlatformKey = typeof navigator === "undefined" ? "other" : platformOf(navigator.userAgent);
    const stuck = Object.entries(checks).find(([, check]) => check !== "pending" && check.status !== "ok");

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
            case "ok":
                return t("settings.checkProjects", { count: status.projects });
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
                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.instances")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.instancesHint")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.instancesNormalized", { hosts: hosts.join("、") })}</span>
                    <textarea
                        value={instances}
                        onChange={(event) => setInstances(event.target.value)}
                        rows={3}
                        placeholder="gitlab.com"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <div className="flex flex-col gap-1.5">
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
                                            : "bg-red-500";
                            return (
                                <button
                                    key={host}
                                    type="button"
                                    onClick={() => check(host)}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-1 text-[11px] text-foreground transition-colors hover:bg-accent"
                                >
                                    <span aria-hidden="true" className={`size-1.5 rounded-full ${tone}`} />
                                    {host}
                                </button>
                            );
                        })}
                        <span className="text-[11px] text-muted-foreground">{t("settings.checkLogin")}</span>
                    </div>
                    {Object.entries(checks).map(([host, status]) => {
                        const ok = status !== "pending" && status.status === "ok";
                        return (
                            <span key={host} className={`text-[11px] ${status === "pending" ? "text-muted-foreground" : ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                                {host}: {detailOf(host, status)}
                            </span>
                        );
                    })}
                    {/* 检查失败时给出下一步，而不是只留一个红点。 */}
                    {stuck ? (
                        <button
                            type="button"
                            onClick={() => {
                                const missingCli = stuck[1] !== "pending" && stuck[1].status === "not-installed";
                                deps.insertPrompt(missingCli ? installAndLoginPrompt({ host: stuck[0] }, platform) : loginPrompt({ host: stuck[0] }));
                                deps.notify(t("connect.handedOff"));
                            }}
                            className="self-start rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            {stuck[1] !== "pending" && stuck[1].status === "not-installed" ? t("connect.askAiInstall") : t("connect.askAiLogin")}
                        </button>
                    ) : null}
                </div>

                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.scopes")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.scopesHint")}</span>
                    <textarea
                        value={scopes}
                        onChange={(event) => setScopes(event.target.value)}
                        rows={2}
                        placeholder="group/subgroup"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium text-foreground">{t("settings.codeRoots")}</span>
                    <span className="text-[11px] text-muted-foreground">{t("settings.codeRootsHint")}</span>
                    <textarea
                        value={codeRoots}
                        onChange={(event) => setCodeRoots(event.target.value)}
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
        </PluginDialog>
    );
}
