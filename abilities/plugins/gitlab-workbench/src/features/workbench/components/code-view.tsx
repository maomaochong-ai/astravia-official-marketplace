import { useTranslation } from "@astravia-org/plugin-sdk";
import { useMemo, useState } from "react";
import type { FileText } from "../../../domain/repository";
import { highlightToHtml, languageOf } from "../services/syntax-highlight";

const MAX_LINES = 4000;

/**
 * 源码/文档阅读区：行号 + 语法高亮，按行渲染。
 *
 * 行号与正文分两列，正文不换行（`whitespace-pre`），这样两侧行数一一对应；超长文件截断到
 * `MAX_LINES` 并明确说明，而不是让 DOM 卡死。
 */
export function CodeView({ file, path, loading, truncated }: { file: FileText; path: string; loading?: boolean; truncated?: boolean }) {
    const { t } = useTranslation();
    const [wrap, setWrap] = useState(false);
    const language = languageOf(path);
    const content = file.content ?? "";

    const lines = useMemo(() => content.split("\n"), [content]);
    const lineCount = lines.length;
    const clipped = lineCount > MAX_LINES;
    // 只高亮真正要渲染的那部分：几万行的小文件不该为了截断先整篇着色一遍。
    const shown = useMemo(() => (clipped ? lines.slice(0, MAX_LINES).join("\n") : content), [clipped, content, lines]);
    const shownHtml = useMemo(() => highlightToHtml(shown, language), [shown, language]);
    // 末尾换行不该多出一个空行号。
    const gutter = useMemo(() => (clipped ? lines.slice(0, MAX_LINES) : lines.length && lines[lines.length - 1] === "" ? lines.slice(0, -1) : lines), [clipped, lines]);

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-1">
            <div className="flex shrink-0 items-center gap-2 px-1 text-[11px] text-muted-foreground">
                <span className="min-w-0 flex-1 truncate font-mono">{language === "plaintext" ? t("files.plain") : language}</span>
                <span className="shrink-0 tabular-nums">{t("files.lines", { count: lineCount })}</span>
                <button
                    type="button"
                    onClick={() => setWrap((value) => !value)}
                    aria-pressed={wrap}
                    className={`shrink-0 rounded px-1.5 py-0.5 ${wrap ? "bg-accent text-foreground" : "hover:bg-accent hover:text-foreground"}`}
                >
                    {t("files.wrap")}
                </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border/40 bg-background/60">
                {loading ? (
                    <p className="m-0 px-3 py-2 text-[11px] text-muted-foreground">{t("files.loading")}</p>
                ) : (
                    <div className="flex min-w-full font-mono text-[11px] leading-[1.55]">
                        <div aria-hidden="true" className="sticky left-0 shrink-0 select-none bg-background/80 px-2 text-right text-muted-foreground/50 tabular-nums">
                            {gutter.map((_line, index) => (
                                <div key={index}>{index + 1}</div>
                            ))}
                        </div>
                        <pre
                            className={`m-0 min-w-0 flex-1 px-2 ${wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}
                            // hljs 输出已转义；颜色是行内样式，不引全局主题。
                            dangerouslySetInnerHTML={{ __html: shownHtml }}
                        />
                    </div>
                )}
            </div>
            {truncated || clipped ? (
                <p className="m-0 shrink-0 px-1 text-[10px] text-muted-foreground">{t("files.truncated")}</p>
            ) : null}
        </div>
    );
}
