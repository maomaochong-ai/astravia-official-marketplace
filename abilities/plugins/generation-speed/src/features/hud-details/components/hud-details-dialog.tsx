import { useTranslation } from "@astravia-org/plugin-sdk";
import type { TurnSource } from "../../../domain/turn-sources";
import type { GenerationMetricsSnapshot } from "../../turn-summary/services/generation-metrics";
import type { SpeedSample } from "../../turn-summary/hooks/use-speed-history";
import { SpeedPanel } from "../../speed-details/components/speed-panel";
import { SourceListPanel } from "../../turn-sources/components/source-list-panel";
import { HudOverlay, HudTabs } from "./hud-overlay";

export type HudTab = "speed" | "sources";

/**
 * 固定尺寸：生成中数据每 250ms 刷新，尺寸随内容变化会抖。
 * 高度按「速度」页右栏最高内容算：内边距 48 + 标题与标签 70 + 间距 20 + 指标 204 + 间距 16 + token 构成 74 ≈ 432，再留余量。
 */
const DIALOG_WIDTH = 680;
const DIALOG_HEIGHT = 456;

/**
 * 回复 HUD 的详情：标签页切换「速度 / 来源」。
 * 用自带的 HudOverlay 而不是宿主的 Dialog：卡片在消息列表底部，宿主弹层在那层子树里
 * 点不出来（见 hud-overlay.tsx 的说明）。
 */
export function HudDetailsDialog({
	tab,
	onTabChange,
	onOpenChange,
	snapshot,
	history,
	sources,
}: {
	tab: HudTab;
	onTabChange: (tab: HudTab) => void;
	onOpenChange: (open: boolean) => void;
	snapshot: GenerationMetricsSnapshot;
	history: readonly SpeedSample[];
	sources: readonly TurnSource[];
}) {
	const { t } = useTranslation();

	return (
		<HudOverlay
			title={t("details.title")}
			width={DIALOG_WIDTH}
			height={DIALOG_HEIGHT}
			onClose={() => onOpenChange(false)}
			tabs={
				<HudTabs
					label={t("details.title")}
					value={tab}
					onChange={onTabChange}
					items={[
						{ value: "speed", label: t("tab.speed") },
						{ value: "sources", label: t("tab.sources", { count: sources.length }) },
					]}
				/>
			}
		>
			<div role="tabpanel" className="h-full min-h-0 overflow-hidden">
				{tab === "speed" ? (
					<SpeedPanel snapshot={snapshot} history={history} />
				) : (
					<SourceListPanel sources={sources} />
				)}
			</div>
		</HudOverlay>
	);
}
