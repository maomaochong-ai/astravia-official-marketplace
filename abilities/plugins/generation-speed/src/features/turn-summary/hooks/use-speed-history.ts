import type { GenerationMetricsSnapshot } from "../services/generation-metrics";
import { useEffect, useState } from "react";

export interface SpeedSample {
	/** 宿主采样时刻（ms）。 */
	at: number;
	/** 最近 2 秒的 tok/s。 */
	value: number;
}

/**
 * 走势图的采样窗口。
 *
 * 这里定义的时长是唯一真源：样本上限由它和采样间隔推导，
 * `speed-sparkline` 的横轴窗口也从这里取，避免两处各写一个「约 30 秒」而漂移。
 */
export const SPEED_HISTORY_WINDOW_MS = 30_000;
/** 宿主生成中每 250ms 采样一次（store 的 `SAMPLE_INTERVAL_MS`）。 */
export const SPEED_SAMPLE_INTERVAL_MS = 250;
/** 保留的样本上限：由窗口时长推导，不手写常数。 */
export const SPEED_HISTORY_LIMIT = Math.ceil(SPEED_HISTORY_WINDOW_MS / SPEED_SAMPLE_INTERVAL_MS);

/**
 * 记录当前轮次生成中的实时速度，供详情里的走势图使用。
 * 切换到新轮次或新会话时清空；只在卡片挂载期间记录，不做持久化。
 */
export function useSpeedHistory(snapshot: GenerationMetricsSnapshot): readonly SpeedSample[] {
	const key = `${snapshot.sessionId ?? ""}:${snapshot.turn?.turnId ?? ""}`;
	const [history, setHistory] = useState<{ key: string; samples: SpeedSample[] }>({ key, samples: [] });

	const call = snapshot.call;
	// 只记「真实存在的瞬时速度」：null（不在生成相位）与 0（窗口里还没有 token）都不打点。
	// 以前把 null 当成 0 记下来，曲线就成了一条贴底的直线。
	const value = call?.status === "streaming" ? call.recentTokensPerSecond : null;
	const at = snapshot.sampledAt;

	useEffect(() => {
		setHistory((previous) => {
			const samples = previous.key === key ? previous.samples : [];
			if (value === null || samples.at(-1)?.at === at) {
				return previous.key === key ? previous : { key, samples };
			}
			return { key, samples: [...samples, { at, value }].slice(-SPEED_HISTORY_LIMIT) };
		});
	}, [key, value, at]);

	return history.key === key ? history.samples : [];
}
