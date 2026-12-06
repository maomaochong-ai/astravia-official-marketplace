import type { FileDiff } from "../../../domain/merge-requests";
import { diffStat, parseUnifiedDiff } from "../../../domain/unified-diff";

/**
 * One file's diff: header with path and counts, then the hunks.
 *
 * Rendered as a monospace grid with two gutters — the only way a diff stays readable when the
 * user is scanning for the line that broke. Long files scroll inside their own box instead of
 * pushing the page.
 */
export function FileDiffView({ file, defaultOpen }: { file: FileDiff; defaultOpen?: boolean }) {
    const hunks = parseUnifiedDiff(file.diff);
    const stat = diffStat(hunks);

    return (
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
            </summary>
            {hunks.length ? (
                <div className="max-h-80 overflow-auto border-t border-border/40 bg-background/60">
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
                <p className="m-0 border-t border-border/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                    {file.diff ? "No line changes." : "This diff is too large for the API to include; open it in GitLab."}
                </p>
            )}
        </details>
    );
}
