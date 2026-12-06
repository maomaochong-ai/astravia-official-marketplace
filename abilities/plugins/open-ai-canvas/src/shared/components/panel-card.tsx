import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

/**
 * 视图里的唯一容器形状：四边闭合的卡片。
 *
 * 为什么是「闭合」而不是原先的分隔式区块：区块用 `border-t` 起头时，右端和
 * 容器边缘对不齐，滚动或窗口变窄就露出断口；卡片把标题栏、正文、页脚都收在
 * 同一个圆角边框里，任何宽度下都不可能出现开口的线。
 *
 * 所有颜色走宿主令牌（`bg-card` / `border-border`），主题切换由宿主
 * `data-mode` 驱动，组件里不出现色值。
 */
export function PanelCard({
	title,
	meta,
	actions,
	footer,
	className,
	bodyClassName,
	children,
}: {
	title?: ReactNode;
	meta?: ReactNode;
	actions?: ReactNode;
	footer?: ReactNode;
	className?: string;
	bodyClassName?: string;
	children: ReactNode;
}): JSX.Element {
	return (
		<section
			className={cn(
				"flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card",
				className,
			)}
		>
			{title ? (
			<header className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3.5 py-1.5">
				<h2 className="text-[13px] font-medium text-card-foreground">{title}</h2>
				{meta ? <span className="hidden truncate text-[11px] text-muted-foreground @[520px]:inline">{meta}</span> : null}
				{actions ? <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">{actions}</div> : null}
			</header>
			) : null}
			<div className={cn("min-h-0 flex-1", bodyClassName)}>{children}</div>
			{footer ? (
				<div className="shrink-0 border-t border-border px-3.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
					{footer}
				</div>
			) : null}
		</section>
	);
}
