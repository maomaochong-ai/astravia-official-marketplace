import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

/**
 * 载荷进度条：按分片切开的圆角条。
 *
 * 旧版是 6px 高的一根线，下载十分钟里几乎没有信息量；现在按分片填充，且整条
 * 进度条装在有圆角的轨道里，起点终点都被轨道包住，不会是「一排浮着的刻度」。
 */
export function ProgressMeter({ percent, segments = 40 }: { percent: number; segments?: number }): JSX.Element {
	const clamped = Math.min(100, Math.max(0, percent));
	const filled = Math.round((clamped / 100) * segments);
	return (
		<div
			className="flex h-2.5 gap-px overflow-hidden rounded-sm bg-muted"
			role="progressbar"
			aria-valuenow={Math.round(clamped)}
			aria-valuemin={0}
			aria-valuemax={100}
		>
			{Array.from({ length: segments }, (_, index) => (
				<span
					key={index}
					aria-hidden
					className={cn("flex-1", index < filled ? "bg-primary" : "bg-transparent")}
				/>
			))}
		</div>
	);
}
