import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import type { FileDiff } from "../../../domain/merge-requests";
import { diffStat, parseUnifiedDiff } from "../../../domain/unified-diff";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * One file's diff: header with path and counts, then the hunks.
 *
 * Rendered as a monospace grid with two gutters — the only way a diff stays readable when the
 * user is scanning for the line that broke. Long files scroll inside their own box instead of
 * pushing the page, and the same content can be opened in a dialog when the side pane is narrow.
 */
export function FileDiffView({ file, defaultOpen, tall }: { file: FileDiff; defaultOpen?: boolean; tall?: boolean }) {
    const { t } = useTranslation();
    const [enlarged, setEnlarged] = useState(false);
    const hunks = parseUnifiedDiff(file.diff);
    const stat = diffStat(hunks);
    const bodyId = `diff-${file.new_path.replace(/[^a-zA-Z0-9]+/g, "-")}`;

    return (
        <>
            <details open={defaultOpen} className="group overflow-hidden rounded-lg bg-muted/40">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-[11px]">
                    <span aria-hidden="true" className="icon-[solar--document-text-linear] size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground" title={`${file.old_path} → ${file.new_path}`}>
                        {file.renamed_file ? `${file.old_path} → ${file.new_path}` : file.new_path}
                    </span>
                    {file.new_file ? <span className="shrink-0 text-[10px] text-emerald-600 dark:text-emerald-400">new</span> : null}
                    {file.deleted_file ? <span className="shrink-0 text-[10px] text-red-600 dark:text-red-400">deleted</span> : null}
                    <span className="shrink-0 tabular-nums text-emerald-600 dark:text-emerald-400">+{stat.added}</span>
                    <span className="shrink-0 tabular-nums text-red-600 dark:text-red-400">−{stat.removed}</span>
                    <button
                        type="button"
                        onClick={(event) => {
                            // summary 里的按钮点一下会顺带折叠，`preventDefault` 才能只放大。
                            event.preventDefault();
                            event.stopPropagation();
                            setEnlarged(true);
                        }}
                        aria-label={t("diff.enlarge")}
                        title={t("diff.enlarge")}
                        className="ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        <span aria-hidden="true" className="icon-[solar--maximize-square-2-linear] size-3.5" />
                    </button>
                </summary>
                {hunks.length ? (
                    <div className={`overflow-auto border-t border-border/40 bg-background/60 ${tall ? "max-h-[70vh]" : "max-h-80"}`} id={bodyId}>
                        <table className="w-full border-collapse font-mono text-[11px] leading-[1.5]">
                            <tbody>
                                {hunks.map((hunk, hunkIndex) => (
                                    <tr key={`h${hunkIndex}`}>
                                        <td colSpan={3} className="bg-muted/60 px-2 py-0.5 text-[10px] whitespace-pre text-muted-foreground">
                                            {hunk.header}
                                        </td>
                                    </tr>
                                ))}
                                {hunks.flatMap((hunk, hunkIndex) =>
                                    hunk.lines.map((line, lineIndex) => (
                                        <tr
                                            key={`${hunkIndex}-${lineIndex}`}
                                            className={
                                                line.kind === "add" ? "bg-emerald-500/10" : line.kind === "remove" ? "bg-red-500/10" : undefined
                                            }
                                        >
                                            <td className="w-9 px-1.5 text-right align-top tabular-nums text-muted-foreground/60 select-none">
                                                {line.oldNumber ?? ""}
                                            </td>
                                            <td className="w-9 px-1.5 text-right align-top tabular-nums text-muted-foreground/60 select-none">
                                                {line.newNumber ?? ""}
                                            </td>
                                            <td className="px-1.5 align-top whitespace-pre-wrap break-all">
                                                <span className="select-none text-muted-foreground/60">
                                                    {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                                                </span>
                                                {line.text}
                                            </td>
                                        </tr>
                                    )),
                                )}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="m-0 border-t border-border/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">{t("diff.empty")}</p>
                )}
            </details>

            {enlarged ? (
                <PluginDialog
                    title={file.renamed_file ? `${file.old_path} → ${file.new_path}` : file.new_path}
                    onClose={() => setEnlarged(false)}
                    wide
                    footer={
                        <button
                            type="button"
                            onClick={() => setEnlarged(false)}
                            className="rounded-md bg-muted px-2.5 py-1 text-[12px] text-foreground hover:bg-accent"
                        >
                            {t("common.close")}
                        </button>
                    }
                >
                    <FileDiffView file={file} defaultOpen tall />
                </PluginDialog>
            ) : null}
        </>
    );
}
