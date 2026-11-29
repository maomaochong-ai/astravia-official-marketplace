import { useGenerationMetrics } from "../hooks/use-generation-metrics";
import { useState } from "react";
import { HudDetailsDialog, type HudTab } from "../../hud-details/components/hud-details-dialog";
import { SourceChipsRow } from "../../turn-sources/components/source-chips-row";
import { useTurnSources } from "../../turn-sources/hooks/use-turn-sources";
import { useSpeedHistory } from "../hooks/use-speed-history";
import { HudBoundary } from "./hud-boundary";
import { SpeedReadoutRow } from "./speed-readout-row";

/**
 * 最新一轮回复下方的 HUD：第一行生成速度，第二行本轮来源。
 * 两行各自在没有数据时隐藏；点击任一行打开详情并定位到对应标签页。
 *
 * 整块包在 HudBoundary 里：宿主那层边界出错会直接返回 null，等于「回复下方什么都没有」，
 * 那正是最难排查的表现；这里退化成一行可见提示。
 */
export function ReplyHudCard() {
	const snapshot = useGenerationMetrics();
	const history = useSpeedHistory(snapshot);
	const sources = useTurnSources();
	const [openTab, setOpenTab] = useState<HudTab | null>(null);

	return (
		<div className="flex min-w-0 flex-col items-start">
			<HudBoundary>
				<SpeedReadoutRow snapshot={snapshot} onOpen={() => setOpenTab("speed")} />
				<SourceChipsRow sources={sources} onShowAll={() => setOpenTab("sources")} />
				{openTab ? (
					<HudDetailsDialog
						tab={openTab}
						onTabChange={setOpenTab}
						onOpenChange={(open) => {
							if (!open) setOpenTab(null);
						}}
						snapshot={snapshot}
						history={history}
						sources={sources}
					/>
				) : null}
			</HudBoundary>
		</div>
	);
}
