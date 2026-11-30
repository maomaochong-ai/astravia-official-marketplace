import { useEffect, useSyncExternalStore } from "react";
import { useActiveConversation, useConversationMessages } from "@astravia-org/plugin-sdk";
import type { GenerationMetricsSnapshot } from "../services/generation-metrics";
import { generationMetricsStore } from "../services/generation-metrics-store";

/**
 * 当前会话的生成读数。
 *
 * 三条来源按可靠性接上（细节见 `domain/session-feed.ts`）：
 *  1. `attach(id)` — 宿主会话事件流，带真实 token 用量，和上游宿主的度量是同一批数字；
 *  2. `handle(event)` — 插件 SDK 事件，在 `src/index.tsx` 里订阅，补相位与工具边界；
 *  3. `observe(active, messages)` — 正文兜底，前两条都没数据时用正在长出来的回复估算。
 *
 * 都放在 effect 里：渲染期 publish 会触发 React 的「渲染另一个组件时更新」警告。
 */
export function useGenerationMetrics(): GenerationMetricsSnapshot {
	const snapshot = useSyncExternalStore(generationMetricsStore.subscribe, generationMetricsStore.getSnapshot);
	const active = useActiveConversation();
	const messages = useConversationMessages();

	useEffect(() => {
		generationMetricsStore.attach(active.id);
		// 重载 / 切回旧会话：把上一轮的真实用量读回来（对等实现：上游是会话级度量）。
		generationMetricsStore.hydrate(active.id);
	}, [active.id]);

	useEffect(() => {
		generationMetricsStore.observe(active, messages);
		// 模型名优先取宿主当前会话的：插件事件里不一定带 model，光靠它详情会显示「模型：—」。
		generationMetricsStore.noteModel(active.model ?? null);
	}, [active, messages]);

	if (snapshot.supported) return snapshot;
	// 事件与 feed 都还没到时，先按宿主当前会话表态：卡片不该因为“少一帧”整块消失。
	if (!active.id) return snapshot;
	return { ...snapshot, supported: true, sessionId: active.id };
}
