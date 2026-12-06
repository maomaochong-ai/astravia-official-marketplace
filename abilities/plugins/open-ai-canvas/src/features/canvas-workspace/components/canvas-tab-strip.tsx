import { useTranslation } from "@astravia-org/plugin-sdk";
import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export const CANVAS_TABS = ["overview", "models", "tools", "diagnostics"] as const;
export type CanvasTab = (typeof CANVAS_TABS)[number];

/**
 * 胶囊 Tab（宿主 TabBar 同款：选中 `bg-secondary`，其余幽灵）。
 *
 * 不再画一条横贯内容区的下划线：宿主页头已经给了分隔，内容里再来一条会在
 * 右侧留出与窗口边缘对不齐的断口。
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
		<div role="tablist" aria-label={t("view.label")} className="flex shrink-0 flex-wrap items-center gap-1 px-4 pt-3 pb-1">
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
							"inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] transition-colors",
							on
								? "bg-secondary font-medium text-secondary-foreground"
								: "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
						)}
					>
						{t(`tab.${tab}`)}
					</button>
				);
			})}
		</div>
	);
}
