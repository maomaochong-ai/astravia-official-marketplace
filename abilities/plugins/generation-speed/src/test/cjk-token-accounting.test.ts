/**
 * 中文回复的 token 不再被低估四倍。
 *
 * 上游拿的是宿主真实用量（SDK 的 `useGenerationMetrics`），本仓宿主没有那条通道，
 * 只能估。旧的估算对所有字符一律 `chars / 4`：中文一个字就是一个 token，
 * 按 4 折就把 tok/s 和输出 token 一起压到真实值的四分之一 —— 看起来像「卡片不实时」。
 *
 * 三个数必须同源：tok/s 的分子、卡片上的「输出 token」、详情的 token 构成。
 */
import { describe, expect, it } from "vitest";
import {
	RECENT_WINDOW_MS,
	applyMetricsInput,
	createGenerationMetricsState,
	estimateTextTokens,
	sampleGenerationMetrics,
} from "../features/turn-summary/services/generation-metrics";
import { measureReplyTokens } from "../features/turn-summary/services/reply-token-estimate";

const CJK_REPLY = "我先把这段代码读一遍，确认它到底在哪里丢掉了上下文。";

describe("token estimation", () => {
	it("counts CJK characters as roughly one token each", () => {
		const tokens = estimateTextTokens(CJK_REPLY);
		// 26 个汉字：按 chars/4 是 6.5，真实分词大致等于字符数。
		expect(tokens).toBeGreaterThan(CJK_REPLY.length * 0.9);
		expect(tokens).toBeLessThanOrEqual(CJK_REPLY.length);
	});

	it("counts ASCII as four characters per token", () => {
		expect(estimateTextTokens("a".repeat(40))).toBeCloseTo(10, 5);
	});

	it("keeps the reply breakdown on the same scale as the speed numerator", () => {
		const { output } = measureReplyTokens(CJK_REPLY);
		expect(output).toBe(Math.round(estimateTextTokens(CJK_REPLY)));
	});

	it("reports a live speed that matches the CJK-aware token count", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: { id: "s", cwd: null, sessionPath: null, model: { id: "m", name: "M" }, isStreaming: false } as never }, 0);
		applyMetricsInput(state, { type: "turn-start" }, 0);

		// 卡片上的输出 token 与估算同源：26 个汉字 ≈ 26，而不是 6。
		applyMetricsInput(state, { type: "rendered-reply", at: 1_000, messageId: "m1", userMessageId: "u1", chars: CJK_REPLY.length, deltaText: CJK_REPLY, countExisting: true, streaming: true, observedStart: 0 }, 1_000);
		const snapshot = sampleGenerationMetrics(state, 1_000 + RECENT_WINDOW_MS / 2);

		expect(snapshot.call?.outputTokens).toBe(Math.round(estimateTextTokens(CJK_REPLY)));
		expect(snapshot.call?.outputTokens ?? 0).toBeGreaterThan(CJK_REPLY.length / 4);
	});
});
