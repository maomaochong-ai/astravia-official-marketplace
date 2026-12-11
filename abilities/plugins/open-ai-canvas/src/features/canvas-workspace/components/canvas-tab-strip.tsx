import { useTranslation } from "@astravia-org/plugin-sdk";
import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export const CANVAS_TABS = ["overview", "models", "tools", "diagnostics"] as const;
export type CanvasTab = (typeof CANVAS_TABS)[number];

/**
 * 分段控件（宿主 `SegmentedControl` 的形状）。
 *
 * 与上一版的差别：外层是一条 `bg-secondary` 的轨道，选中项浮在轨道里（`bg-card` + 轻阴影），
 * 而不是一排各自独立的胶囊。轨道本身把「这是一组互斥选择」讲清楚，也不会在换页时抖宽度。
 * 不用图标：这几个分区靠文字就够，图标只会让每格宽度不一致。
 */
export function CanvasTabStrip({
	active,
	onChange,
}: {
	active: CanvasTab;
	onChange: (tab: CanvasTab) => void;
}): JSX.Element {
	const { t } = useTranslation();
	return (
		<div className="flex shrink-0 px-4 pt-3 pb-1">
			<div role="tablist" aria-label={t("view.label")} className="inline-flex gap-px rounded-lg bg-secondary p-0.5">
				{CANVAS_TABS.map((tab) => {
					const on = tab === active;
					return (
						<button
							key={tab}
							type="button"
							role="tab"
							aria-selected={on}
							onClick={() => onChange(tab)}
							className={cn(
								"inline-flex h-7 items-center rounded-[6px] px-3 text-[12px] transition-colors",
								on
									? "bg-card font-medium text-foreground shadow-sm"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{t(`tab.${tab}`)}
						</button>
					);
				})}
			</div>
		</div>
	);
}
