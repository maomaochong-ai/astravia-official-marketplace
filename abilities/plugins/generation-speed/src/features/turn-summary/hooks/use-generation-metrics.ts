import { useSyncExternalStore } from "react";
import { useActiveConversation } from "@astravia-org/plugin-sdk";
import type { GenerationMetricsSnapshot } from "../../../domain/generation-metrics";
import { generationMetricsStore } from "../../../domain/generation-metrics-store";

/**
 * 当前会话的生成读数。
 *
 * 两处都做了降级，因为「装了却不出字」比「数字略慢一拍」糟得多：
 *  1. 快照仍然优先来自会话事件（插件自己推导，宿主不上报）；
 *  2. 宿主若没有把 `conversation-changed` 回放给新订阅者，就用 `useActiveConversation()`
 *     补一个会话身份，卡片不会因为“少一个事件”整块消失。
 */
export function useGenerationMetrics(): GenerationMetricsSnapshot {
	const snapshot = useSyncExternalStore(generationMetricsStore.subscribe, generationMetricsStore.getSnapshot);
	const active = useActiveConversation();

	// 事件里有会话身份就以它为准；否则采用宿主当前会话（不改写已有身份）。
	generationMetricsStore.adoptSession(active.id, active.model);

	if (snapshot.supported) return snapshot;
	if (!active.id) return snapshot;
	return { ...snapshot, supported: true, sessionId: active.id };
}
