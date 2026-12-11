import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

/**
 * 分区标题：一行，左侧标题、右侧弱化后缀。**不带图标**。
 *
 * 这层取代了「卡片自带 header」的画法：标题移到卡片外，卡片里只剩行，视觉上更像宿主设置页，
 * 也免得每张卡都重复一遍标题栏的高度。
 */
export function SectionHeading({ title, hint }: { title: string; hint?: ReactNode }): JSX.Element {
	return (
		<div className="mb-2 flex min-w-0 items-baseline gap-2 px-0.5">
			<h2 className="m-0 shrink-0 text-[13.5px] font-semibold text-foreground">{title}</h2>
			{hint ? <span className="ml-auto min-w-0 truncate text-[11.5px] text-muted-foreground">{hint}</span> : null}
		</div>
	);
}

/**
 * 一行设置 / 读数：左标题（+ 可选单行说明），右动作或读数。
 *
 * 行与行之间是一条**内缩**的分割线（`after:inset-x-3.5`），末行不画——与宿主 `SettingRow`
 * 同一做法；卡片本身无描边，因此不会出现贯穿到圆角外的线。
 */
export function SettingRow({
	title,
	description,
	children,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	children?: ReactNode;
	className?: string;
}): JSX.Element {
	return (
		<div
			className={cn(
				"relative flex items-center justify-between gap-5 px-3.5 py-2.5 after:absolute after:inset-x-3.5 after:bottom-0 after:h-px after:bg-border last:after:hidden",
				className,
			)}
		>
			<div className="min-w-0 flex-1">
				<div className="truncate text-[13px] font-medium text-foreground">{title}</div>
				{description ? <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{description}</div> : null}
			</div>
			{children ? <div className="flex max-w-[min(100%,24rem)] shrink-0 items-center gap-1.5">{children}</div> : null}
		</div>
	);
}

/**
 * 数值胶囊：等宽数字 + 弱化单位。
 *
 * 单独一个数字浮在行尾时，位数变化会让整行左右跳；装进胶囊并统一等宽之后位置稳定。
 */
export function MetricPill({ value, unit, tone = "default" }: { value: ReactNode; unit?: string; tone?: "default" | "success" | "warning" | "danger" | "muted" }): JSX.Element {
	const TONE = {
		default: "bg-secondary text-foreground",
		success: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
		warning: "bg-amber-500/14 text-amber-700 dark:text-amber-400",
		danger: "bg-destructive/12 text-destructive",
		muted: "bg-secondary text-muted-foreground",
	} as const;
	return (
		<span className={cn("inline-flex h-[22px] items-baseline gap-1 rounded-md px-2", TONE[tone])}>
			<b className="font-mono text-[12.5px] font-semibold tabular-nums">{value}</b>
			{unit ? <i className="text-[10.5px] font-normal not-italic text-muted-foreground">{unit}</i> : null}
		</span>
	);
}

/**
 * 规模指示：四格点串。
 *
 * 替代进度条：条目之间是并列的规模关系，不是「完成度」，用条会误导。四格足够表达
 * 「这一组比那一组多」，且在任何宽度下都是同一个形状。
 */
export function ScaleDots({ filled, total = 4 }: { filled: number; total?: number }): JSX.Element {
	const on = Math.max(0, Math.min(total, filled));
	return (
		<span aria-hidden className="inline-flex items-center gap-0.5">
			{Array.from({ length: total }, (_, index) => (
				<span key={index} className={cn("size-[3px] rounded-full", index < on ? "bg-foreground/60" : "bg-foreground/20")} />
			))}
		</span>
	);
}
