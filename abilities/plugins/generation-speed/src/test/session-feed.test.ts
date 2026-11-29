import { describe, expect, it } from "vitest";
import { normalizeSessionEvent } from "../features/turn-summary/services/session-feed";

/**
 * 归一化层：宿主的 `SessionEvent` 有二十几种，读数只需要其中六种。
 * 这里的断言全部取自 `packages/runtime-core/src/contracts.ts` 的真实字段名——
 * 写错一个字段，真实 token 就会静默变成估算值。
 */

const base = { schemaVersion: 1, sessionId: "s1", eventId: "e1", source: "agent" } as const;

describe("normalizeSessionEvent", () => {
	it("maps usage.update to real token counters", () => {
		const event = normalizeSessionEvent({
			...base,
			type: "usage.update",
			timestamp: 1_500,
			input: 2_000,
			output: 480,
			cacheRead: 1_500,
			cacheWrite: 32,
			model: { api: "anthropic", provider: "anthropic", id: "claude-opus-5-5" },
			costTotal: 0.01,
			contextPercent: 12,
			contextWindow: 200_000,
		});
		expect(event).toEqual({
			type: "usage",
			at: 1_500,
			input: 2_000,
			output: 480,
			cacheRead: 1_500,
			cacheWrite: 32,
			modelId: "claude-opus-5-5",
		});
	});

	it("keeps a usage event even when optional cache fields are missing", () => {
		const event = normalizeSessionEvent({ ...base, type: "usage.update", input: 10, output: 5 });
		expect(event).toMatchObject({ type: "usage", input: 10, output: 5, cacheRead: 0, cacheWrite: 0, modelId: null });
	});

	it("reads turn identity from conversation.turn.* and model.request.started", () => {
		expect(normalizeSessionEvent({ ...base, type: "conversation.turn.started", turnId: "turn-7" })).toMatchObject({
			type: "turn-started",
			turnId: "turn-7",
		});
		expect(
			normalizeSessionEvent({ ...base, type: "conversation.turn.completed", turnId: "turn-7", stopReason: "stop" }),
		).toMatchObject({ type: "turn-ended", stopReason: "stop" });
		expect(normalizeSessionEvent({ ...base, type: "conversation.turn.cancelled", turnId: "turn-7" })).toMatchObject({
			type: "turn-ended",
			stopReason: "aborted",
		});
		expect(normalizeSessionEvent({ ...base, type: "model.request.started", turnId: "turn-7", modelCallIndex: 2 })).toMatchObject(
			{ type: "call-started", modelCallIndex: 2 },
		);
	});

	it("separates thinking from text so thinking never counts as output", () => {
		expect(normalizeSessionEvent({ ...base, type: "thinking_delta", delta: "hmm" })).toMatchObject({ type: "thinking" });
		expect(normalizeSessionEvent({ ...base, type: "text_delta", delta: "hello" })).toMatchObject({
			type: "text",
			chars: 5,
		});
	});

	it("maps tool.end without pretending it is a turn boundary", () => {
		expect(normalizeSessionEvent({ ...base, type: "tool.end", toolCallId: "t1", durationMs: 420 })).toMatchObject({
			type: "tool-end",
			durationMs: 420,
		});
	});

	it("falls back to session.lifecycle for hosts that predate conversation.turn.*", () => {
		expect(normalizeSessionEvent({ ...base, type: "session.lifecycle", phase: "agent_end" })).toMatchObject({
			type: "turn-ended",
			stopReason: "stop",
		});
		expect(normalizeSessionEvent({ ...base, type: "session.lifecycle", phase: "agent_start" })).toBeNull();
	});

	it("ignores everything it does not use, and never throws on garbage", () => {
		for (const raw of [
			null,
			undefined,
			42,
			"usage.update",
			{},
			{ type: "conversation.message.appended" },
			{ type: "usage.update" },
			{ type: "text_delta" },
			{ type: "custom.extension", payload: 1 },
		]) {
			expect(() => normalizeSessionEvent(raw)).not.toThrow();
			expect(normalizeSessionEvent(raw)).toBeNull();
		}
	});

	// 真实用量的另外两条通路：已提交的助手消息、以及模型流的 done。
	// 两者都带 `message.usage = { input, output, cacheRead, cacheWrite, totalTokens, cost }`。
	it("reads usage from a committed assistant message", () => {
		const message = {
			role: "assistant",
			model: "deepseek-v4-flash",
			usage: { input: 12_400, output: 3_100, cacheRead: 9_600, cacheWrite: 0, totalTokens: 15_500, cost: {} },
		};
		expect(normalizeSessionEvent({ ...base, type: "conversation.message.appended", turnId: "t", messageId: "m1", message })).toEqual({
			type: "usage",
			at: expect.any(Number),
			input: 12_400,
			output: 3_100,
			cacheRead: 9_600,
			cacheWrite: 0,
			modelId: "deepseek-v4-flash",
		});
	});

	it("reads usage from the assistant done event", () => {
		const message = { role: "assistant", model: "m", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 2 } };
		expect(normalizeSessionEvent({ ...base, channel: "assistant", type: "done", message })).toMatchObject({
			type: "usage",
			input: 10,
			output: 5,
			cacheWrite: 2,
			modelId: "m",
		});
	});

	it("ignores messages that carry no usage (user, tool result, pending)", () => {
		for (const message of [
			{ role: "user", content: "hi" },
			{ role: "toolResult", toolCallId: "t", usage: { input: 1, output: 1 } },
			{ role: "assistant", usage: {} },
			{ role: "assistant" },
		]) {
			expect(normalizeSessionEvent({ ...base, type: "conversation.message.appended", message })).toBeNull();
		}
	});
});
