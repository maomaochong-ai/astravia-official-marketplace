import { describe, expect, it } from "vitest";
import type { ConversationEvent } from "@astravia-org/plugin-sdk";
import {
	applyGenerationEvent,
	createGenerationMetricsState,
	sampleGenerationMetrics,
	CHARS_PER_TOKEN,
} from "../domain/generation-metrics";

/**
 * 推导层的行为：这些数字宿主没有上报，全部由插件从事件与时钟算出来。
 * 断言写在「给定事件序列 → 什么样的读数」这一层，不碰 React。
 */

const identity = { id: "s1", cwd: null, sessionPath: null, model: "model-x", isStreaming: false };

function run(events: readonly [ConversationEvent, number][], endAt: number) {
	const state = createGenerationMetricsState(0);
	applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);
	// 事件与采样交替推进：真实运行里每 250ms 采一次，相位必须与当时的事件同步。
	for (const [event, at] of events) {
		applyGenerationEvent(state, event, at);
		sampleGenerationMetrics(state, at);
	}
	return sampleGenerationMetrics(state, endAt);
}

describe("generation metrics derivation", () => {
	it("counts the streamed text as estimated output tokens", () => {
		const chars = 400;
		const snapshot = run(
			[
				[{ type: "turn-start" }, 1_000],
				[{ type: "message-updated", delta: "x".repeat(chars) }, 1_400],
			],
			1_400,
		);
		expect(snapshot.turn?.outputTokens).toBe(Math.round(chars / CHARS_PER_TOKEN));
		expect(snapshot.turn?.estimated).toBe(true);
		expect(snapshot.call?.estimated).toBe(true);
	});

	it("measures first-token latency from the turn start", () => {
		const snapshot = run(
			[
				[{ type: "turn-start" }, 1_000],
				[{ type: "message-updated", delta: "hello" }, 1_650],
			],
			1_650,
		);
		expect(snapshot.call?.timeToFirstTokenMs).toBe(650);
		expect(snapshot.phase).toBe("text");
	});

	it("reports the last two seconds as the live speed and drops it when the turn ends", () => {
		const live = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "message-updated", delta: "x".repeat(80) }, 500],
				[{ type: "message-updated", delta: "x".repeat(80) }, 1_000],
			],
			1_000,
		);
		// 最近 2 秒内 40 token / 2 s = 20 tok/s。
		expect(live.call?.recentTokensPerSecond).toBe(20);
		expect(live.call?.status).toBe("streaming");

		const ended = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "message-updated", delta: "x".repeat(80) }, 500],
				[{ type: "turn-end", stopReason: "stop" }, 1_000],
			],
			1_000,
		);
		expect(ended.call?.recentTokensPerSecond).toBeNull();
		expect(ended.turn?.status).toBe("completed");
	});

	it("walks waiting → text → between-calls → text and counts each model call", () => {
		const state = createGenerationMetricsState(0);
		applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);

		applyGenerationEvent(state, { type: "turn-start" }, 100);
		expect(sampleGenerationMetrics(state, 100).phase).toBe("waiting");

		applyGenerationEvent(state, { type: "message-updated", delta: "aaaa" }, 200);
		expect(sampleGenerationMetrics(state, 200).phase).toBe("text");

		applyGenerationEvent(state, { type: "tool-call-start", toolCallId: "t1", toolName: "web_fetch", args: {} }, 300);
		expect(sampleGenerationMetrics(state, 300).phase).toBe("between-calls");

		applyGenerationEvent(state, { type: "tool-call-end", toolCallId: "t1", toolName: "web_fetch", isError: false }, 400);
		applyGenerationEvent(state, { type: "message-updated", delta: "bbbb" }, 500);
		const snapshot = sampleGenerationMetrics(state, 500);
		expect(snapshot.phase).toBe("text");
		expect(snapshot.turn?.modelCalls).toBe(2);
	});

	it("keeps tool time out of the turn average", () => {
		// 1s 生成 + 10s 工具 + 1s 生成：分母只该是 2s。
		const snapshot = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "message-updated", delta: "x".repeat(400) }, 500],
				[{ type: "message-updated", delta: "x".repeat(400) }, 1_000],
				[{ type: "tool-call-start", toolCallId: "t1", toolName: "read", args: {} }, 1_000],
				[{ type: "tool-call-end", toolCallId: "t1", toolName: "read", isError: false }, 11_000],
				[{ type: "message-updated", delta: "x".repeat(400) }, 11_500],
				[{ type: "message-updated", delta: "x".repeat(400) }, 12_000],
			],
			12_000,
		);
		expect(snapshot.turn?.generationMs).toBeLessThanOrEqual(2_000);
		expect(snapshot.turn?.generationMs).toBeGreaterThan(1_000);
	});

	it("marks the turn cancelled or failed from the stop reason", () => {
		const cancelled = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "turn-end", stopReason: "aborted" }, 10],
			],
			10,
		);
		expect(cancelled.turn?.status).toBe("cancelled");
		const failed = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "turn-end", stopReason: "error" }, 10],
			],
			10,
		);
		expect(failed.turn?.status).toBe("failed");
	});

	it("never claims a token breakdown, and resets when the conversation changes", () => {
		const state = createGenerationMetricsState(0);
		applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);
		applyGenerationEvent(state, { type: "turn-start" }, 10);
		applyGenerationEvent(state, { type: "message-updated", delta: "abcd" }, 20);
		expect(sampleGenerationMetrics(state, 20).call?.usage).toBeNull();

		applyGenerationEvent(state, { type: "conversation-changed", conversation: { ...identity, id: "s2" } }, 30);
		const snapshot = sampleGenerationMetrics(state, 30);
		expect(snapshot.sessionId).toBe("s2");
		expect(snapshot.turn).toBeNull();
		expect(snapshot.call).toBeNull();
	});

	it("is unsupported without a conversation, so the card can hide instead of showing zeros", () => {
		expect(sampleGenerationMetrics(createGenerationMetricsState(0), 0).supported).toBe(false);
	});

	// 0.1.0 装上却不出字就是这个原因：代码把 `turn-start` 当必需前提，而宿主不一定把
	// 这个事件送到插件；于是每帧 delta 都被丢弃，`call` 永远为 null，卡片 return null。
	it("still counts a turn when the host never sends turn-start", () => {
		const state = createGenerationMetricsState(0);
		applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);
		applyGenerationEvent(state, { type: "message-updated", delta: "x".repeat(400) }, 500);
		const snapshot = sampleGenerationMetrics(state, 500);

		expect(snapshot.call).not.toBeNull();
		expect(snapshot.turn?.status).toBe("running");
		expect(snapshot.phase).toBe("text");
		expect(snapshot.turn?.outputTokens).toBe(100);
	});

	it("keeps one turn when deltas keep arriving without a turn-start", () => {
		const state = createGenerationMetricsState(0);
		applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);
		applyGenerationEvent(state, { type: "message-updated", delta: "x".repeat(40) }, 100);
		applyGenerationEvent(state, { type: "message-updated", delta: "x".repeat(40) }, 200);
		const snapshot = sampleGenerationMetrics(state, 200);

		// 第二轮不能把第一轮的累计清零，也不能多记一次调用。
		expect(snapshot.turn?.outputTokens).toBe(20);
		expect(snapshot.turn?.modelCalls).toBe(1);
	});

	it("treats a tool call without turn-start as part of the turn", () => {
		const state = createGenerationMetricsState(0);
		applyGenerationEvent(state, { type: "conversation-changed", conversation: identity }, 0);
		applyGenerationEvent(state, { type: "tool-call-start", toolCallId: "t1", toolName: "web_fetch", args: {} }, 300);
		const snapshot = sampleGenerationMetrics(state, 300);

		expect(snapshot.phase).toBe("between-calls");
		expect(snapshot.turn?.status).toBe("running");
	});
});
