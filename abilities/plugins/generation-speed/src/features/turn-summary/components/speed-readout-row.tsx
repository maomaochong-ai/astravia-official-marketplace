import { useTranslation } from "@astravia-org/plugin-sdk";
import type { GenerationMetricsSnapshot } from "../services/generation-metrics";
import { toSpeedReadout } from "../../../domain/speed-readout";
import { formatDuration, formatSpeed, formatTokens } from "../../../shared/formatters/metric-format";
import { SpeedIcon } from "./speed-icon";

/**
 * 卡片第一行：生成中显示实时速度与阶段，本轮结束后显示整轮汇总，点击打开详情。
 *
 * 可见性只有一条规则：**这一轮开始之后就不消失**。以前是「没有 call 就隐藏」，
 * 于是思考阶段、以及宿主少发一个事件的那些轮次里，这一行会凭空不见——用户看到的就是
 * 「莫名其妙消失」。现在轮次在跑就显示状态，结算后留着上一轮的数字。
 */
export function SpeedReadoutRow({ snapshot, onOpen }: { snapshot: GenerationMetricsSnapshot; onOpen: () => void }) {
	const { t } = useTranslation();
	const readout = toSpeedReadout(snapshot);
	const { call, turn } = snapshot;
	const running = turn?.status === "running";

	if (!readout) return null;
	// 没有任何读数：隐藏。有读数（哪怕已结算）就留着——用户要的就是「回复下方一直有它」。
	// 空轮次（一个字都没产出、也没有调用数据）不值得占一行。
	const hasReading = call !== null || (turn?.outputTokens ?? 0) > 0;
	if (!running && !hasReading) return null;

	const live = readout.state === "live";
	// 还没有速度可读时，显示当前阶段的说法（等待首字 / 思考中 / 正在执行工具），
	// 而不是一律叫「等待中」——工具跑起来还写等待中，用户会以为卡死了。
	const waiting = readout.state === "waiting";

	const speed = waiting
		? t("readout.waiting")
		: running || !turn
			? formatSpeed(readout.tokensPerSecond, readout.approximate)
			: formatSpeed(turn.tokensPerSecond, turn.estimated);

// 细节永远尽量有东西：生成中先报「已用时 / 已出多少字」，结算后报总量。
	// 工具相没有新 token 时也不能只剩一个阶段名——那看起来就是「什么都没显示」。
	const details = [
		call?.timeToFirstTokenMs != null ? t("card.firstToken", { value: formatDuration(call.timeToFirstTokenMs) }) : null,
		turn?.outputTokens != null ? t("card.output", { value: formatTokens(turn.outputTokens, turn.estimated) }) : null,
		turn?.generationMs != null ? t("card.generation", { value: formatDuration(turn.generationMs) }) : null,
		turn && turn.modelCalls > 1 ? t("card.calls", { value: turn.modelCalls }) : null,
		call?.model?.id ?? null,
	].filter((part): part is string => part !== null);

	return (
		<button
			type="button"
			onClick={onOpen}
			title={t("card.openDetails")}
			aria-haspopup="dialog"
			className="flex max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left text-[12px] leading-4 text-muted-foreground transition-colors hover:bg-accent/40"
		>
			<span
				aria-hidden="true"
				className={`flex size-4 shrink-0 items-center justify-center ${live ? "text-sky-500" : ""}`}
			>
				<SpeedIcon live={live} />
			</span>
			<span className="shrink-0 font-medium tabular-nums text-foreground">{speed}</span>
			{running && !waiting ? <span className="shrink-0">{t(`phase.${snapshot.phase}`)}</span> : null}
			{details.length > 0 ? <span className="min-w-0 truncate tabular-nums">{details.join(" · ")}</span> : null}
		</button>
	);
}
