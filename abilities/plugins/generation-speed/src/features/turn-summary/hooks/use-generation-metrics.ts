import { useSyncExternalStore } from "react";
import type { GenerationMetricsSnapshot } from "../../../domain/generation-metrics";
import { generationMetricsStore } from "../../../domain/generation-metrics-store";

/**
 * 当前会话的生成读数。宿主不提供这套上报（见 `domain/generation-metrics.ts`），
 * 快照由插件从会话事件推导，`estimated` 恒为 true。
 */
export function useGenerationMetrics(): GenerationMetricsSnapshot {
	return useSyncExternalStore(generationMetricsStore.subscribe, generationMetricsStore.getSnapshot);
}
