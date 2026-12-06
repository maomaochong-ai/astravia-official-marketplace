import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

export type MetricRowTone = "default" | "success" | "warning" | "danger" | "muted";

const ROW_TONE: Record<MetricRowTone, string> = {
	default: "text-card-foreground",
	success: "text-emerald-600 dark:text-emerald-400",
	warning: "text-amber-700 dark:text-amber-400",
	danger: "text-destructive",
	muted: "text-muted-foreground",
};

/**
 * 卡片里的一条「标签 / 值」。放进 `divide-y` 容器，上下线由容器贯通整行；
 * 右侧的 hint 与 trailing 用来放时间、复制按钮这类不属于值本身的附加物。
 */
export function MetricRow({
	label,
	value,
	hint,
	mono = false,
	tone = "default",
	trailing,
}: {
	label: string;
	value: ReactNode;
	hint?: string;
	mono?: boolean;
	tone?: MetricRowTone;
	trailing?: ReactNode;
}): JSX.Element {
	return (
		<div className="flex h-[30px] items-center gap-2 px-3.5 @[420px]:gap-3">
			<span className="w-[70px] shrink-0 truncate text-[11px] text-muted-foreground @[420px]:w-[84px]">{label}</span>
			<span
				className={cn(
					"min-w-0 flex-1 truncate text-[12px]",
					mono && "font-mono text-[11.5px]",
					ROW_TONE[tone],
				)}
			>
				{value}
			</span>
			{hint ? <span className="hidden shrink-0 text-[11px] text-muted-foreground @[420px]:inline">{hint}</span> : null}
			{trailing ? <span className="shrink-0">{trailing}</span> : null}
		</div>
	);
}
