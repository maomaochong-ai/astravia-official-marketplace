import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export interface MetricItem {
	label: string;
	value: string;
	note?: string;
}

/**
 * 读数格。
 *
 * 格子之间用 `gap-px` + 容器底色造出 1px 横线：无论几列、几行、换不换行，
 * 线都自动贯通，不需要按索引算 `border-l` / `border-t`——那套算法一旦列数
 * 随窗口变化就会错位（上一版窄窗里线条挤在一起就是这个原因）。
 *
 * `columns={4}` 只在容器够宽时生效，窄了自动退成 2 列。
 */
export function MetricGrid({ items, columns = 2 }: { items: MetricItem[]; columns?: 2 | 3 | 4 }): JSX.Element {
	const cols =
		columns === 4
			? "grid-cols-2 @[560px]:grid-cols-4"
			: columns === 3
				? "grid-cols-2 @[520px]:grid-cols-3"
				: "grid-cols-2";
	return (
		<div className={cn("grid gap-px bg-border", cols)}>
			{items.map((item) => (
				<div key={item.label} className="min-w-0 bg-card px-3.5 py-3">
					<p className="truncate text-[11px] text-muted-foreground">{item.label}</p>
					<p className="mt-1 truncate font-mono text-[19px] leading-none tabular-nums text-foreground">{item.value}</p>
					{item.note ? <p className="mt-1 truncate text-[11px] text-muted-foreground">{item.note}</p> : null}
				</div>
			))}
		</div>
	);
}
