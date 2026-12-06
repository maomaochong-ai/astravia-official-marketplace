import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * 选一个本机目录。
 *
 * 宿主没有目录选择器 API，但插件已声明 `cmd` / `sh`，于是用它们列目录，在这里做一个最小的
 * 文件夹浏览器：起点是磁盘根（Windows）或常见根目录，可逐层进入、也可手打路径。
 * 设置里的「代码目录」用它导入，比让人手抄绝对路径可靠。
 */
export function FolderPickerDialog({ deps, onPick, onClose }: { deps: WorkbenchDeps; onPick: (path: string) => void; onClose: () => void }) {
    const { t } = useTranslation();
    const [cwd, setCwd] = useState("");
    const [entries, setEntries] = useState<string[]>([]);
    const [roots, setRoots] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        void deps.client.browseRoots().then((list) => {
            setRoots(list);
            if (list[0]) void go(list[0]);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deps.client]);

    const go = async (path: string) => {
        setLoading(true);
        setError(null);
        try {
            const list = await deps.client.listFolders(path);
            setCwd(path);
            setEntries(list);
            if (!list.length) setError(t("picker.empty"));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setLoading(false);
        }
    };

    const parent = cwd.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]+$/, "") || cwd;

    return (
        <PluginDialog
            title={t("picker.title")}
            onClose={onClose}
            footer={
                <>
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
                <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => void go(parent)} className="rounded-md bg-muted px-2 py-1 text-[11px] text-foreground hover:bg-accent">
                        ↑
                    </button>
                    <code className="min-w-0 flex-1 truncate rounded-md bg-muted/60 px-2 py-1 font-mono text-[11px] text-foreground" title={cwd}>
                        {cwd || "…"}
                    </code>
                </div>
                <div className="flex flex-wrap gap-1">
                    {roots.map((root) => (
                        <button key={root} type="button" onClick={() => void go(root)} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground hover:bg-accent">
                            {root}
                        </button>
                    ))}
                </div>
                <div className="max-h-64 min-h-24 overflow-y-auto rounded-lg bg-muted/30 p-1">
                    {loading ? (
                        <p className="m-0 px-2 py-1 text-[11px] text-muted-foreground">{t("project.loading")}</p>
                    ) : entries.length ? (
                        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {entries.map((entry) => (
                                <li key={entry}>
                                    <button
                                        type="button"
                                        onClick={() => void go(entry)}
                                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-accent/60"
                                    >
                                        <span aria-hidden="true" className="icon-[solar--folder-linear] size-3.5 shrink-0 text-sky-500" />
                                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">{entry.split(/[\\/]/).pop()}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="m-0 px-2 py-1 text-[11px] text-muted-foreground">{error ?? t("picker.empty")}</p>
                    )}
                </div>
            </div>
        </PluginDialog>
    );
}
