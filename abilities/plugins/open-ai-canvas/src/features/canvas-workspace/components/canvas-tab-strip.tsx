import { useTranslation } from "@astravia-org/plugin-sdk";
import { cn } from "@astravia-org/ui";
import type { JSX } from "react";

export const CANVAS_TABS = ["overview", "models", "tools", "diagnostics"] as const;
export type CanvasTab = (typeof CANVAS_TABS)[number];

/**
 * 胶囊 Tab。与宿主的 TabBar（gh-workbench）同一种写法：选中项用 `bg-secondary`
 * 填充、未选中是幽灵按钮，没有下划线和横贯整屏的分隔线——那正是上一版最扎眼的
 * 「装饰线」来源。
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
		<div role="tablist" aria-label={t("view.label")} className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-4">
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
