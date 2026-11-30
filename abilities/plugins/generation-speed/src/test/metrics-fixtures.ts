import type {
	GenerationCallMetrics,
	GenerationMetricsSnapshot,
	GenerationTurnMetrics,
} from "../features/turn-summary/services/generation-metrics";

/**
 * 测试用快照。字段与推导层一致：`usage` 为 null 表示「宿主没上报真实用量」，
 * 此时 `estimated` 必须为 true，界面才会带 `≈`。
 */
export function makeCall(overrides: Partial<GenerationCallMetrics> = {}): GenerationCallMetrics {
	return {
		modelCallIndex: 0,
		status: "completed",
		tokensPerSecond: 120,
		recentTokensPerSecond: null,
		estimated: false,
		timeToFirstTokenMs: 400,
		outputTokens: 480,
		usage: { input: 2000, output: 480, cacheRead: 1500, cacheWrite: 0 },
		usageEstimated: false,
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
		received: [],
		...overrides,
	};
}
