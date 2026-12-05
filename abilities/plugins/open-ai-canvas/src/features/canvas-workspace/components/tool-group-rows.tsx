import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasState } from "../../../runtime.ts";

/**
 * 工具分组读数。运行页只放摘要，完整清单在「能力」页——一屏里塞 28 行工具
 * 会把「能不能用」这件事挤走。
 */
export function ToolGroupRows({
	state,
	onGoTools,
}: {
	state: CanvasState;
	onGoTools: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const tools = state.tools ?? [];
	if (tools.length === 0) {
		return (
			<div className="flex flex-col items-start gap-2 px-3.5 py-3">
				<p className="text-[11.5px] leading-relaxed text-muted-foreground">
					{state.phase === "running" ? t("tools.loading") : t("tools.unreachable")}
				</p>
				<Button size="xs" variant="outline" onClick={onGoTools}>
					{t("run.openCapabilities")}
				</Button>
			</div>
		);
	}
	const groups = new Map<string, number>();
	for (const tool of tools) groups.set(tool.group, (groups.get(tool.group) ?? 0) + 1);
	return (
		<ul className="divide-y divide-border">
			{[...groups.entries()].slice(0, 6).map(([group, count]) => (
				<li key={group} className="flex h-[26px] items-center gap-2 px-3.5">
					<span className="min-w-0 flex-1 truncate text-[12px] text-card-foreground">
						{t(`tools.group.${group}`)}
					</span>
					<span className="font-mono text-[11px] tabular-nums text-muted-foreground">{count}</span>
				</li>
			))}
		</ul>
	);
}
