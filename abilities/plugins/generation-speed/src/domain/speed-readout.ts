import type { GenerationMetricsSnapshot, GenerationPhase } from "../features/turn-summary/services/generation-metrics";

/** 顶栏读数处于哪种状态，决定文案与是否高亮。 */
export type SpeedReadoutState =
	/** 正在出字：显示最近 2 秒的实时速度。 */
	| "live"
	/** 请求已发出，等待首字。 */
	| "waiting"
	/** 轮次进行中、工具在执行：显示上一次调用的平均速度。 */
	| "between-calls"
	/** 没有进行中的生成：显示最近一次调用的结算速度。 */
	| "settled"
	/** 当前会话还没有任何生成。 */
	| "empty";

export interface SpeedReadout {
	state: SpeedReadoutState;
	/** tok/s；没有可显示的速度时为 null。 */
	tokensPerSecond: number | null;
	/** 是否为估算值（生成中的读数始终是估算）。 */
	approximate: boolean;
}

/**
 * 只有真正在出字的相位才用「最近 2 秒」窗口。
 *
 * `tool-args` 与 `between-calls` 期间没有正文 token，窗口里是空的——拿它当实时速度
 * 只会得到 `≈0 tok/s`，看起来像卡死。这两个相位改用上一次调用的平均速度。
 */
const TEXT_PHASES: readonly GenerationPhase[] = ["thinking", "text"];

/**
 * 把宿主快照收窄成顶栏要显示的一个读数。
 * 宿主不支持当前会话（没有会话、团队会话）时返回 null，调用方应隐藏按钮而不是显示 0。
 */
export function toSpeedReadout(snapshot: GenerationMetricsSnapshot): SpeedReadout | null {
	if (!snapshot.supported) return null;
	const { call, phase } = snapshot;

	if (phase === "waiting") return { state: "waiting", tokensPerSecond: null, approximate: false };
	if (!call) return { state: "empty", tokensPerSecond: null, approximate: false };

	if (call.status === "streaming" && TEXT_PHASES.includes(phase)) {
		// 窗口里还没有 token（刚出首字、或两帧之间）时退回本次调用的平均速度：
		// 宁可显示「已知的速度」，也不要把 0 当成读数。
		const live = call.recentTokensPerSecond;
		if (live !== null && live > 0) return { state: "live", tokensPerSecond: live, approximate: true };
		return {
			state: "live",
			tokensPerSecond: call.tokensPerSecond,
			approximate: call.estimated || call.tokensPerSecond === null,
		};
	}

	return {
		state: phase === "between-calls" || phase === "tool-args" ? "between-calls" : "settled",
		tokensPerSecond: call.tokensPerSecond,
		approximate: call.estimated,
	};
}
