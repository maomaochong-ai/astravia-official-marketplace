import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

/**
 * 视图里的唯一容器形状：**无边框**圆角卡片 + 卡内分割线。
 *
 * 与宿主设置页（`SettingSection` / `SettingRow`）同一套画法：
 * - 卡片本身只有 `rounded-xl bg-card`，没有 1px 描边；
 * - 标题栏与正文之间、正文与页脚之间的线由伪元素画，左右各内缩 14px，
 *   与行的内边距对齐，不会在容器边缘露出断口；
 * - 颜色全部走宿主令牌，主题切换由宿主驱动，组件里不出现色值。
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
		<section className={cn("relative flex min-h-0 flex-col overflow-hidden rounded-xl bg-card", className)}>
			{title ? (
				<header className="relative flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-1.5 after:absolute after:inset-x-3.5 after:bottom-0 after:h-px after:bg-border">
					<h2 className="text-[13px] font-medium text-card-foreground">{title}</h2>
					{meta ? <span className="hidden truncate text-[11px] text-muted-foreground @[520px]:inline">{meta}</span> : null}
					{actions ? <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">{actions}</div> : null}
				</header>
			) : null}
			<div className={cn("min-h-0 flex-1", bodyClassName)}>{children}</div>
			{footer ? (
				<div className="relative shrink-0 px-3.5 py-2 text-[11px] leading-relaxed text-muted-foreground before:absolute before:inset-x-3.5 before:top-0 before:h-px before:bg-border">
					{footer}
				</div>
			) : null}
		</section>
	);
}
