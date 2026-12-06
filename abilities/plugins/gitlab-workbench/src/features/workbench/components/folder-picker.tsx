import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useMemo, useState } from "react";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * 选一个本机目录。
 *
 * 宿主没有目录选择器 API，但插件已声明 `cmd` / `sh`，于是用它们列目录，在这里做一个文件夹浏览器。
 * 交互按「面包屑 + 快捷入口 + 过滤 + 列表进入」组织，而不是只有一个向上箭头——手抄绝对路径或
 * 一层层退出去都很别扭。
 */
export function FolderPickerDialog({ deps, onPick, onClose }: { deps: WorkbenchDeps; onPick: (path: string) => void; onClose: () => void }) {
    const { t } = useTranslation();
    const [cwd, setCwd] = useState("");
    const [entries, setEntries] = useState<string[]>([]);
    const [roots, setRoots] = useState<string[]>([]);
    const [filter, setFilter] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);


    const go = async (path: string) => {
        if (!path) return;
        setLoading(true);
        setError(null);
        try {
            const list = await deps.client.listFolders(path);
            setCwd(path);
            setEntries(list);
            setFilter("");
            if (!list.length) setError(t("picker.empty"));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void deps.client.browseRoots().then((list) => {
            setRoots(list);
            const settings = deps.store.getSettings();
            const seed = settings.codeRoots.find(Boolean) ?? settings.recentProjects.find(Boolean) ?? list[0];
            if (seed) void go(seed);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deps.client]);

    /** 面包屑：每一段都能点，不用一路按向上。 */
    const crumbs = useMemo(() => {
        if (!cwd) return [] as Array<{ label: string; path: string }>;
        const sep = /\\/.test(cwd) ? "\\" : "/";
        const parts = cwd.replace(/[\\/]+$/, "").split(/[\\/]+/).filter(Boolean);
        const out: Array<{ label: string; path: string }> = [];
        let acc = "";
        for (const part of parts) {
            acc = acc ? `${acc}${sep}${part}` : part;
            // Windows 盘符后要补分隔符（C: → C:\）
            const path = /^[A-Za-z]:$/.test(acc) && sep === "\\" ? `${acc}\\` : acc;
            out.push({ label: part, path });
        }
        return out;
    }, [cwd]);

    /** 快捷入口：磁盘根、已配置的代码目录、最近项目的所在目录。 */
    const shortcuts = useMemo(() => {
        const settings = deps.store.getSettings();
        const recentParents = settings.recentProjects.map((entry) => entry.replace(/[\\/][^\\/]+$/, "")).filter(Boolean);
        const all = [...settings.codeRoots, ...recentParents, ...roots].filter(Boolean);
        return Array.from(new Set(all.filter((entry) => entry !== cwd))).slice(0, 6);
    }, [deps.store, roots, cwd]);

    const visible = useMemo(() => {
        const needle = filter.trim().toLowerCase();
        if (!needle) return entries;
        return entries.filter((entry) => (entry.split(/[\\/]/).pop() ?? "").toLowerCase().includes(needle));
    }, [entries, filter]);

    const parentOf = (path: string) => {
        const trimmed = path.replace(/[\\/]+$/, "");
        const cut = trimmed.replace(/[\\/][^\\/]+$/, "");
        return cut && cut !== trimmed ? cut : "";
    };

    return (
        <PluginDialog
            title={t("picker.title")}
            onClose={onClose}
            footer={
                <>
                    <span className="mr-auto min-w-0 truncate font-mono text-[11px] text-muted-foreground" title={cwd}>
                        {cwd || t("picker.none")}
                    </span>
                    <button type="button" onClick={onClose} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("common.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (cwd) onPick(cwd);
                            onClose();
                        }}
                        disabled={!cwd}
                        className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {t("picker.pick")}
                    </button>
                </>
            }
        >
            <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-md bg-muted/50 px-1.5 py-1">
                    {crumbs.map((crumb, index) => (
                        <span key={crumb.path} className="flex items-center gap-1">
                            {index > 0 ? <span className="text-[11px] text-muted-foreground/60">/</span> : null}
                            <button
                                type="button"
                                onClick={() => void go(crumb.path)}
                                className="rounded px-1 font-mono text-[11px] text-foreground hover:bg-accent"
                                title={crumb.path}
                            >
                                {crumb.label}
                            </button>
                        </span>
                    ))}
                    {cwd ? (
                        <button
                            type="button"
                            onClick={() => void go(parentOf(cwd))}
                            disabled={!parentOf(cwd)}
                            className="ml-auto rounded px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                            title={t("picker.up")}
                        >
                            ↑
                        </button>
                    ) : null}
                </div>

                {shortcuts.length ? (
                    <div className="flex flex-wrap gap-1">
                        {shortcuts.map((shortcut) => (
                            <button
                                key={shortcut}
                                type="button"
                                onClick={() => void go(shortcut)}
                                className="max-w-[14rem] truncate rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground hover:bg-accent"
                                title={shortcut}
                            >
                                {shortcut.split(/[\\/]/).filter(Boolean).pop() ?? shortcut}
                            </button>
                        ))}
                    </div>
                ) : null}

                <input
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    placeholder={t("picker.filter")}
                    className="w-full rounded-md bg-muted/60 px-2 py-1 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus:bg-muted"
                />

                <div className="max-h-64 min-h-24 overflow-y-auto rounded-lg bg-muted/30 p-1">
                    {loading ? (
                        <p className="m-0 px-2 py-1 text-[11px] text-muted-foreground">{t("project.loading")}</p>
                    ) : visible.length ? (
                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {visible.map((entry) => (
                                <li key={entry}>
                                    <button
                                        type="button"
                                        onClick={() => void go(entry)}
                                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-accent/60"
                                        title={entry}
                                    >
                                        <span aria-hidden="true" className="icon-[solar--folder-linear] size-3.5 shrink-0 text-sky-500" />
                                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">{entry.split(/[\\/]/).pop()}</span>
                                        <span aria-hidden="true" className="icon-[solar--alt-arrow-right-linear] size-3 shrink-0 text-muted-foreground/50" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="m-0 px-2 py-1 text-[11px] text-muted-foreground">{error ?? t("picker.empty")}</p>
                    )}
                </div>
                <p className="m-0 text-[11px] text-muted-foreground">{t("picker.hint", { count: String(visible.length) })}</p>
            </div>
        </PluginDialog>
    );
}
