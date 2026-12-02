import { useTranslation } from "@astravia-org/plugin-sdk";
import type { GenerationMetricsSnapshot } from "../../turn-summary/services/generation-metrics";
import { toSpeedReadout } from "../../../domain/speed-readout";
import { formatDuration, formatSpeed, formatTokens } from "../../../shared/formatters/metric-format";
import type { SpeedSample } from "../../turn-summary/hooks/use-speed-history";
import { SpeedSparkline } from "./speed-sparkline";
import { StatTile } from "./stat-tile";
import { TokenUsageBar } from "./token-usage-bar";

const LEFT_COLUMN_WIDTH = 250;
const SPARKLINE_HEIGHT = 120;

/**
 * 详情对话框的「速度」页：左侧大号速度与走势，右侧指标与 token 构成。
 * 所有区块始终占位（没有数据显示「—」或占位文字），数据变化只改文字不改布局。
 * 对话框挂在 body 上：只用宿主全局样式已有的类名，尺寸与颜色写成内联值。
 */
export function SpeedPanel({
	snapshot,
	history,
}: {
	snapshot: GenerationMetricsSnapshot;
	history: readonly SpeedSample[];
}) {
	const { t } = useTranslation();
	const readout = toSpeedReadout(snapshot);
	const { call, turn } = snapshot;
	const running = turn?.status === "running";
	// 与上游一致：没有可显示的调用时只留一句占位。
	if (!readout || !call) {
		return (
			<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
				{t("details.speedEmpty")}
			</div>
		);
	}

	const live = readout.state === "live";
	// 与上游同一套呈现：大数用当前读数，不额外标 ≈。
	const hero = live
		? { value: readout.tokensPerSecond, caption: t("details.liveSpeed") }
		: turn && !running
			? { value: turn.tokensPerSecond, caption: t("details.turnAverage") }
			: { value: call.tokensPerSecond, caption: t("details.callAverage") };
	const heroText = formatSpeed(hero.value, false).replace(/ tok\/s$/, "");
	const status = running ? t(`phase.${snapshot.phase}`) : t(`turnStatus.${turn?.status ?? "completed"}`);

	return (
		<div
			className="h-full min-h-0 gap-6 overflow-hidden"
			style={{ display: "grid", gridTemplateColumns: `${LEFT_COLUMN_WIDTH}px minmax(0, 1fr)` }}
		>
			<section className="flex min-w-0 flex-col gap-3">
				<div className="flex flex-col gap-1">
					<span className="truncate text-xs text-muted-foreground">{status}</span>
					<span className="text-3xl leading-none font-semibold tracking-tight tabular-nums text-foreground">
						{heroText}
					</span>
					<span className="truncate text-xs text-muted-foreground">tok/s · {hero.caption}</span>
				</div>
				<div className="flex flex-col gap-1">
					<SpeedSparkline
						samples={history}
						label={t("details.trend")}
						emptyText={t("details.trendEmpty")}
						height={SPARKLINE_HEIGHT}
					/>
					<span className="truncate text-xs text-muted-foreground">{t("details.trend")}</span>
				</div>
				<div className="mt-auto flex flex-col gap-1 text-xs text-muted-foreground">
					{/* 模型 ID 可能很长（provider/model/...），truncate 负责省略号；
					 * 额外加 title 让鼠标悬停能看到完整名。不改布局、不新增样式类。 */}
					<span className="truncate" title={call.model?.id ?? undefined}>
						{t("details.model", { value: call.model?.id ?? "—" })}
					</span>
					{/*
					 * 上游这一行始终存在（用 visibility 占位），只是 estimated 为 true 时才可见。
					 * 本仓 estimated 恒为 false，所以它永远隐藏——保留占位才能与上游布局一致。
					 */}
					<span className="truncate" style={{ visibility: "hidden" }} aria-hidden="true">
						{t("details.estimatedNote")}
					</span>
				</div>
			</section>

			<section className="flex min-w-0 flex-col gap-4">
				<div className="grid grid-cols-2 gap-3">
					<StatTile label={t("metric.timeToFirstToken")} value={formatDuration(call.timeToFirstTokenMs)} />
					<StatTile label={t("metric.callAverage")} value={formatSpeed(call.tokensPerSecond, false)} />
					<StatTile label={t("metric.turnAverage")} value={turn ? formatSpeed(turn.tokensPerSecond, false) : "—"} />
					<StatTile label={t("metric.generationTime")} value={turn ? formatDuration(turn.generationMs) : "—"} />
					<StatTile
						label={t("metric.outputTokens")}
						value={
							turn ? formatTokens(turn.outputTokens, false) : formatTokens(call.outputTokens, false)
						}
					/>
					<StatTile label={t("metric.modelCalls")} value={turn ? String(turn.modelCalls) : "—"} />
				</div>
				<div className="flex flex-col gap-2">
					<span className="text-xs font-semibold text-foreground">{t("details.usage")}</span>
					<TokenUsageBar
						usage={call.usage}
						labels={{
							input: t("metric.inputTokens"),
							cacheRead: t("metric.cacheRead"),
							cacheWrite: t("metric.cacheWrite"),
							output: t("metric.outputTokens"),
						}}
					/>
				</div>
			</section>
		</div>
	);
}
