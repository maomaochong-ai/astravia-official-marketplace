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

	// 没有可显示的调用（思考 / 等首字 / 宿主什么都没送）：
	// 不再只留一句阶段名——把“收到过什么”一并摆出来，否则用户看到的就是一个空盒子。
	if (!readout || !call) {
		const list = (snapshot.received ?? []).length
			? (snapshot.received ?? []).map((entry) => `${entry.type}×${entry.count}`).join(" · ")
			: "—";
		return (
			<div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
				<span>{running ? t(`phase.${snapshot.phase}`) : t("details.speedEmpty")}</span>
				<span className="max-w-[80%] truncate text-[11px] leading-4 text-muted-foreground/80">
					{t("details.received", { list })}
				</span>
			</div>
		);
	}

	const live = readout.state === "live";
	// 有真实用量就用真实用量结算；只有拿不到用量时才退回估算值（并保留 ≈）。
	const hero = live
		? { value: readout.tokensPerSecond, approximate: true, caption: t("details.liveSpeed") }
		: turn && !running
			? { value: turn.tokensPerSecond, approximate: turn.estimated, caption: t("details.turnAverage") }
			: { value: call.tokensPerSecond, approximate: call.estimated, caption: t("details.callAverage") };
	const heroText = formatSpeed(hero.value, hero.approximate).replace(/ tok\/s$/, "");
	const status = running ? t(`phase.${snapshot.phase}`) : t(`turnStatus.${turn?.status ?? "completed"}`);
	const showEstimateNote = hero.approximate || call.estimated;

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
					<span className="truncate">{t("details.model", { value: call.model?.id ?? "—" })}</span>
					<span className="truncate" style={{ visibility: showEstimateNote ? "visible" : "hidden" }}>
						{t("details.estimatedNote")}
					</span>
				</div>
			</section>

			<section className="flex min-w-0 flex-col gap-4">
				<div className="grid grid-cols-2 gap-3">
					<StatTile label={t("metric.timeToFirstToken")} value={formatDuration(call.timeToFirstTokenMs)} />
					<StatTile label={t("metric.callAverage")} value={formatSpeed(call.tokensPerSecond, call.estimated)} />
					<StatTile label={t("metric.turnAverage")} value={turn ? formatSpeed(turn.tokensPerSecond, turn.estimated) : "—"} />
					<StatTile label={t("metric.generationTime")} value={turn ? formatDuration(turn.generationMs) : "—"} />
					<StatTile
						label={t("metric.outputTokens")}
						value={
							turn?.outputTokens != null
								? formatTokens(turn.outputTokens, turn.estimated)
								: formatTokens(call.outputTokens, call.estimated)
						}
					/>
					<StatTile label={t("metric.modelCalls")} value={turn ? String(turn.modelCalls) : "—"} />
				</div>
				<div className="flex flex-col gap-2">
					<span className="text-xs font-semibold text-foreground">
						{t("details.usage")}
						{call.usage && call.usageEstimated ? <span className="ml-1 font-normal text-muted-foreground">≈</span> : null}
					</span>
					{call.usage ? (
						<TokenUsageBar
							usage={call.usage}
							labels={{
								input: t("metric.inputTokens"),
								cacheRead: t("metric.cacheRead"),
								cacheWrite: t("metric.cacheWrite"),
								output: t("metric.outputTokens"),
							}}
						/>
					) : (
						// 连估算都拿不到（没有正文、没有用量）时的兵底。
						<span className="text-xs text-muted-foreground">{t("details.usageUnavailable")}</span>
					)}
				</div>
				{/* 诊断行：把「宿主发了什么、我们收到了什么」摆在用户眼前，省得靠猜。 */}
				<span className="truncate text-[11px] leading-4 text-muted-foreground/80">
					{t("details.received", {
						list: (snapshot.received ?? []).length
							? (snapshot.received ?? []).map((entry) => `${entry.type}×${entry.count}`).join(" · ")
							: "—",
					})}
				</span>
			</section>
		</div>
	);
}
