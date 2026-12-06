import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@astravia-org/ui";
import type { ReactNode } from "react";

/**
 * 放大查看的容器。
 *
 * 对话列最宽约 768px（宿主 `max-w-3xl`），生成出来的仪表盘、宽表格和自定义页面按桌面宽度
 * 排版时会被挤成换行或裁切。这里给内容一个接近桌面设计宽度的画布，高度占满可视区，内容自己滚。
 */
export const ENLARGED_WIDTH = 1180;

export function EnlargedViewDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <DialogContent
                aria-describedby={undefined}
                // maxWidth 必须显式覆盖：宿主 DialogContent 自带 24rem 上限，twMerge 之后仍会被它压住。
                style={{
                    width: `min(${ENLARGED_WIDTH}px, calc(100vw - 3rem))`,
                    maxWidth: "none",
                    height: "min(88vh, 960px)",
                    gridTemplateRows: "auto minmax(0, 1fr)",
                    gap: "1rem",
                }}
            >
                <DialogHeader>
                    <DialogTitle className="truncate pr-8">{title}</DialogTitle>
                </DialogHeader>
                <div className="min-h-0 overflow-hidden">{children}</div>
            </DialogContent>
        </Dialog>
    );
}
