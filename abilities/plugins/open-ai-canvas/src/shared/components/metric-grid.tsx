import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export interface MetricItem {
	label: string;
	value: string;
	note?: string;
}

/**
 * 读数格：卡片内的一张 2×2 网格。格子之间靠 `border-l` / `border-t` 共享边框，
 * 所以无论传几项都不会出现缺口。
 */
export function MetricGrid({ items }: { items: MetricItem[] }): JSX.Element {
	return (
		<div className="grid grid-cols-2">
			{items.map((item, index) => (
				<div
					key={item.label}
					className={cn(
						"px-3.5 py-3",
						index % 2 === 1 && "border-l border-border",
						index > 1 && "border-t border-border",
					)}
				>
					<p className="text-[11px] text-muted-foreground">{item.label}</p>
					<p className="mt-1 font-mono text-[19px] leading-none tabular-nums text-foreground">{item.value}</p>
					{item.note ? <p className="mt-1 truncate text-[11px] text-muted-foreground">{item.note}</p> : null}
				</div>
			))}
		</div>
	);
}
