import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { listLabels, type LabelRow } from "../../../domain/labels";
import type { WriteAction } from "../../../domain/write-actions";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

/**
 * 写操作菜单 + 标签选择。
 *
 * 标签以前只能手打，容易写错名字、也记不住项目里到底有哪些；这里把 `/labels` 拉下来做成
 * 勾选列表，仍然保留手输一条的入口（新建标签时用）。
 */
export function WriteActions({
    deps,
    host,
    project,
    state,
    selectedLabels,
    onRun,
    onComment,
    disabled,
}: {
    deps: WorkbenchDeps;
    host: string;
    project: string;
    state: string;
    selectedLabels: string[];
    onRun: (action: WriteAction) => void;
    onComment: () => void;
    disabled?: boolean;
}): ReactElement {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [labelsOpen, setLabelsOpen] = useState(false);
    const [labels, setLabels] = useState<LabelRow[]>([]);
    const [picked, setPicked] = useState<string[]>(selectedLabels);
    const [manual, setManual] = useState("");

    useEffect(() => {
        let live = true;
        void listLabels(deps.client, host, project)
            .then((list) => live && setLabels(list))
            .catch(() => live && setLabels([]));
        return () => {
            live = false;
        };
    }, [deps.client, host, project]);

    useEffect(() => setPicked(selectedLabels), [selectedLabels]);

    const all = useMemo(() => {
        const seen = new Set(labels.map((label) => label.name));
        const extra = picked.filter((name) => !seen.has(name));
        return [...labels, ...extra.map((name) => ({ name } as LabelRow))];
    }, [labels, picked]);

    const commitLabels = () => {
        const add = picked.filter((name) => !selectedLabels.includes(name));
        const remove = selectedLabels.filter((name) => !picked.includes(name));
        if (add.length) onRun({ kind: "add-labels", labels: add.join(",") });
        if (remove.length) onRun({ kind: "remove-labels", labels: remove.join(",") });
        setLabelsOpen(false);
    };

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
                <Button size="sm" variant="ghost" onClick={() => setOpen((value) => !value)} disabled={disabled} aria-expanded={open} title={t("write.menu")}>
                    {t("write.menu")}
                </Button>
                {open ? (
                    <div role="menu" className="absolute left-0 z-30 mt-1 flex w-44 flex-col gap-0.5 rounded-xl border border-border/60 bg-popover/95 p-1 shadow-xl backdrop-blur-xl">
                        <MenuItem
                            label={t("mr.action.comment")}
                            onClick={() => {
                                setOpen(false);
                                onComment();
                            }}
                        />
                        <MenuItem
                            label={t("dialog.addLabels")}
                            onClick={() => {
                                setOpen(false);
                                setLabelsOpen(true);
                            }}
                        />
                        <MenuItem
                            label={state === "open" ? t("mr.action.close") : t("mr.action.reopen")}
                            onClick={() => {
                                setOpen(false);
                                onRun({ kind: state === "open" ? "close" : "reopen" });
                            }}
                        />
                    </div>
                ) : null}
            </div>

            {labelsOpen ? (
                <div className="absolute inset-0 z-40 flex items-start justify-center bg-black/40 p-6" role="presentation" onMouseDown={() => setLabelsOpen(false)}>
                    <div
                        role="dialog"
                        aria-label={t("dialog.addLabels")}
                        onMouseDown={(event) => event.stopPropagation()}
                        className="flex w-full max-w-md flex-col gap-2 rounded-2xl border border-border/60 bg-popover p-3 shadow-2xl"
                    >
                        <p className="m-0 text-[12px] font-medium">{t("dialog.addLabels")}</p>
                        <div className="max-h-56 overflow-y-auto rounded-lg border border-border/40">
                            {all.length ? (
                                all.map((label) => (
                                    <label key={label.name} className="flex cursor-pointer items-center gap-2 px-2 py-1 text-[11.5px] hover:bg-accent/50">
                                        <input
                                            type="checkbox"
                                            checked={picked.includes(label.name)}
                                            onChange={(event) =>
                                                setPicked((current) => (event.target.checked ? [...current, label.name] : current.filter((name) => name !== label.name)))
                                            }
                                        />
                                        <span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: label.color ?? "#8b8f9a" }} />
                                        <span className="truncate">{label.name}</span>
                                    </label>
                                ))
                            ) : (
                                <p className="m-0 px-2 py-1.5 text-[11px] text-muted-foreground">{t("dialog.noPresetLabels")}</p>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <input
                                value={manual}
                                onChange={(event) => setManual(event.target.value)}
                                placeholder={t("dialog.labelsPlaceholder")}
                                className="h-7 min-w-0 flex-1 rounded-md border border-border/50 bg-background/70 px-2 text-[11.5px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={!manual.trim()}
                                onClick={() => {
                                    const name = manual.trim();
                                    setPicked((current) => (current.includes(name) ? current : [...current, name]));
                                    setManual("");
                                }}
                            >
                                {t("dialog.addCustomLabel")}
                            </Button>
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                            <Button size="sm" variant="ghost" onClick={() => setLabelsOpen(false)}>
                                {t("common.cancel")}
                            </Button>
                            <Button size="sm" variant="primary" onClick={commitLabels}>
                                {t("dialog.send")}
                            </Button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }): ReactElement {
    return (
        <button type="button" role="menuitem" onClick={onClick} className="rounded-md px-2 py-1 text-left text-[11.5px] text-foreground hover:bg-accent">
            {label}
        </button>
    );
}
