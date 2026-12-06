import type { GenerationMetricsSnapshot, GenerationPhase } from "@astravia-org/plugin-sdk";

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

const GENERATING_PHASES: readonly GenerationPhase[] = ["thinking", "text", "tool-args"];

/**
 * 宿主在生成中每 250ms 推一次快照（首字之后）。超过这么久没有新样本，说明那条推送链
 * 已经断了——把旧读数当成「还在生成」会让这一行永远停在「等待首字」。
 */
export const STALE_STREAMING_MS = 4_000;

/**
 * 首字之前宿主本来就不推送（读数不会变），只能用宿主自己的「漏了结束事件」阈值兜底：
 * 60 秒没有任何增量，宿主那边也不再心跳。
 */
export const STALE_BEFORE_FIRST_TOKEN_MS = 60_000;

/**
 * 这份快照是不是「停更」了：仍标着生成中，但采样时刻已经太久远。
 *
 * 只对 `status === "streaming"` 生效——已结束的调用是静态结算值，放多久都还是对的。
 */
export function isSnapshotStale(snapshot: GenerationMetricsSnapshot, now: number = Date.now()): boolean {
	const call = snapshot.call;
	if (!snapshot.supported || call?.status !== "streaming") return false;
	const limit = call.firstTokenAt === null ? STALE_BEFORE_FIRST_TOKEN_MS : STALE_STREAMING_MS;
	return now - snapshot.sampledAt > limit;
}

/**
 * 把宿主快照收窄成顶栏要显示的一个读数。
 * 宿主不支持当前会话（没有会话、团队会话）时返回 null，调用方应隐藏按钮而不是显示 0。
 */
export function toSpeedReadout(snapshot: GenerationMetricsSnapshot): SpeedReadout | null {
	if (!snapshot.supported) return null;
	const { call, phase } = snapshot;

	if (phase === "waiting") return { state: "waiting", tokensPerSecond: null, approximate: false };
	if (!call) return { state: "empty", tokensPerSecond: null, approximate: false };

	if (call.status === "streaming" && GENERATING_PHASES.includes(phase)) {
		return { state: "live", tokensPerSecond: call.recentTokensPerSecond, approximate: true };
	}

	return {
		state: phase === "between-calls" ? "between-calls" : "settled",
		tokensPerSecond: call.tokensPerSecond,
		approximate: call.estimated,
	};
}
