import type {
	GenerationCallMetrics,
	GenerationMetricsSnapshot,
	GenerationTurnMetrics,
} from "../domain/generation-metrics";

/**
 * 测试用快照。字段刻意与推导层一致：本插件不消费宿主上报（那套 API 在当前宿主不存在），
 * 所以 fixture 也不该带 `startedAt` / `modelCallIndex` 这类只有宿主才知道的字段。
 */
export function makeCall(overrides: Partial<GenerationCallMetrics> = {}): GenerationCallMetrics {
	return {
		status: "completed",
		tokensPerSecond: 120,
		recentTokensPerSecond: null,
		estimated: false,
		timeToFirstTokenMs: 400,
		outputTokens: 480,
		usage: null,
		model: { id: "claude-opus-5-5" },
		...overrides,
	};
}

export function makeTurn(overrides: Partial<GenerationTurnMetrics> = {}): GenerationTurnMetrics {
	return {
		turnId: "turn-1",
		status: "completed",
		tokensPerSecond: 112.5,
		estimated: false,
		outputTokens: 900,
		generationMs: 8000,
		modelCalls: 2,
		...overrides,
	};
}

export function makeSnapshot(overrides: Partial<GenerationMetricsSnapshot> = {}): GenerationMetricsSnapshot {
	return {
		supported: true,
		sampledAt: 6000,
		sessionId: "s1",
		phase: "idle",
		call: makeCall(),
		turn: null,
		...overrides,
	};
}
