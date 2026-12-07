import { useTranslation } from "@astravia-org/plugin-sdk";
import type { ReactNode } from "react";
import { useEffect } from "react";

/**
 * A dialog that lives inside the plugin's own subtree.
 *
 * Panel tabs cannot open window-level dialogs, and a native `dialog` element keeps focus and the
 * Escape key for free without pulling in the host's portal layer.
 */
export function PluginDialog({
    title,
    onClose,
    children,
    footer,
    wide,
    contained = true,
}: {
    title: string;
    onClose: () => void;
    children: ReactNode;
    footer?: ReactNode;
    /** 宽版：diff、代码这类内容在 512px 里读不了。 */
    wide?: boolean;
    /**
     * 相对插件面板定位而不是相对整个窗口。
     *
     * 侧栏视图与活动 tab 都嵌在宿主里：`fixed inset-0` 会盖住宿主侧栏与标题栏，用户点不到
     * 自己的导航。默认按面板铺开，需要全窗口遮罩的场景显式传 false。
     */
    contained?: boolean;
}) {
    const { t } = useTranslation();

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <div
            className={`${contained ? "absolute" : "fixed"} inset-0 z-50 flex items-center justify-center bg-black/40 p-4`}
            role="presentation"
            onMouseDown={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onMouseDown={(event) => event.stopPropagation()}
                className={`flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-border/60 bg-popover text-popover-foreground shadow-xl ${wide ? "max-w-6xl" : "max-w-xl"}`}
            >
                <header className="flex shrink-0 items-center gap-2 border-b border-border/50 px-4 py-3">
                    <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t("common.close")}
                        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                        <span aria-hidden="true" className="icon-[solar--close-circle-linear] size-4" />
                    </button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[13px] leading-relaxed">{children}</div>
                {footer ? <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border/50 px-4 py-3">{footer}</footer> : null}
            </div>
        </div>
    );
}
