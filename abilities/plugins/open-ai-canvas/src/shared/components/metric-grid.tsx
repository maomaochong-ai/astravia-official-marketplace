import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export interface MetricItem {
	label: string;
	value: string;
	note?: string;
}

/**
 * 读数格：卡片内的一张等宽网格。格子之间靠 `border-l` / `border-t` 共享边框，
 * 所以无论传几项都不会出现缺口。
 *
 * `columns` 默认 2：侧栏卡片窄，2×2 刚好；整行卡片用 4，一行读完不再堆两行空白。
 */
export function MetricGrid({ items, columns = 2 }: { items: MetricItem[]; columns?: 2 | 3 | 4 }): JSX.Element {
	const colClass = columns === 4 ? "grid-cols-4" : columns === 3 ? "grid-cols-3" : "grid-cols-2";
	return (
		<div className={cn("grid", colClass)}>
			{items.map((item, index) => (
				<div
					key={item.label}
					className={cn(
						"px-3.5 py-3",
						index % columns !== 0 && "border-l border-border",
						index >= columns && "border-t border-border",
					)}
				>
					<p className="truncate text-[11px] text-muted-foreground">{item.label}</p>
					<p className="mt-1 font-mono text-[19px] leading-none tabular-nums text-foreground">{item.value}</p>
					{item.note ? <p className="mt-1 truncate text-[11px] text-muted-foreground">{item.note}</p> : null}
				</div>
			))}
		</div>
	);
}
