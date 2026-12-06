import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import type { WorkbenchSettings } from "../../../domain/settings";
import { configuredHosts, parseList, parsePathList } from "../../../domain/settings";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * Instances, scopes and polling.
 *
 * Instances are plain host names: `gitlab.com` or a self-hosted host, one per line. Nothing here
 * stores a credential — `glab` owns the login, and this page only says which hosts to ask.
 */
export function SettingsDialog({
    settings,
    onClose,
    onSave,
    onCheck,
}: {
    settings: WorkbenchSettings;
    onClose: () => void;
    onSave: (next: WorkbenchSettings) => Promise<void>;
    onCheck: (host: string) => Promise<{ ok: boolean; detail: string }>;
}) {
    const { t } = useTranslation();
    const [instances, setInstances] = useState(settings.instances.join("\n"));
    const [scopes, setScopes] = useState(settings.scopes.join("\n"));
    const [codeRoots, setCodeRoots] = useState(settings.codeRoots.join("\n"));
    const [poll, setPoll] = useState(String(settings.pollMinutes));
    const [notify, setNotify] = useState(settings.notifyNew);
    const [saving, setSaving] = useState(false);
    const [checks, setChecks] = useState<Record<string, { ok: boolean; detail: string; pending?: boolean }>>({});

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

    const hosts = configuredHosts({ ...settings, instances: parsePathList(instances) });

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
                    <span className="text-[11px] text-muted-foreground">{t("settings.instancesNormalized", { hosts: configuredHosts({ ...settings, instances: parsePathList(instances) }).join("、") })}</span>
                    <textarea
                        value={instances}
                        onChange={(event) => setInstances(event.target.value)}
                        rows={3}
                        placeholder="gitlab.com"
                        className="w-full resize-y rounded-lg bg-muted/60 p-2 font-mono text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                    {hosts.map((host) => (
                        <button
                            key={host}
                            type="button"
                            onClick={() => {
                                    // 点下去立刻给反馈：慢检查（auth status + 一次 API）期间不能像没反应。
                                    setChecks((previous) => ({ ...previous, [host]: { ok: false, detail: t("settings.checking"), pending: true } }));
                                    void onCheck(host)
                                        .then((result) => setChecks((previous) => ({ ...previous, [host]: result })))
                                        .catch((error: unknown) =>
                                            setChecks((previous) => ({
                                                ...previous,
                                                [host]: { ok: false, detail: error instanceof Error ? error.message : String(error) },
                                            })),
                                        );
                                }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2.5 py-1 text-[11px] text-foreground hover:bg-accent"
                        >
                            <span
                                aria-hidden="true"
                                className={`size-1.5 rounded-full ${checks[host] === undefined ? "bg-muted-foreground/40" : checks[host]!.pending ? "animate-pulse bg-sky-500" : checks[host]!.ok ? "bg-emerald-500" : "bg-red-500"}`}
                            />
                            {host}
                        </button>
                    ))}
                    <span className="text-[11px] text-muted-foreground">{t("settings.checkLogin")}</span>
                    {Object.entries(checks).map(([host, check]) => (
                        <span key={host} className={`text-[11px] ${check.pending ? "text-muted-foreground" : check.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                            {host}: {check.detail}
                        </span>
                    ))}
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
