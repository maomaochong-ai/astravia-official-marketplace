import { describe, expect, it } from "vitest";
import type { ConversationEvent } from "@astravia-org/plugin-sdk";
import {
	applyMetricsInput,
	createGenerationMetricsState,
	sampleGenerationMetrics,
	CHARS_PER_TOKEN,
	TOOL_IDLE_SETTLE_MS,
	type MetricsInput,
} from "../features/turn-summary/services/generation-metrics";

/**
 * 推导层的行为：给定一串输入 → 什么样的读数。不碰 React。
 *
 * 三条来源各测一遍：
 *   · 宿主会话事件流（真实 usage / turnId / modelCallIndex）；
 *   · 插件 SDK 事件（只有相位）；
 *   · 正文兜底（什么事件都没有时）。
 */

const identity = { id: "s1", cwd: null, sessionPath: null, model: "model-x", isStreaming: false };

function run(inputs: readonly [MetricsInput, number][], endAt: number) {
	const state = createGenerationMetricsState(0);
	applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
	// 输入与采样交替推进：真实运行里每 250ms 采一次，相位必须与当时的事件同步。
	for (const [input, at] of inputs) {
		applyMetricsInput(state, input, at);
		sampleGenerationMetrics(state, at);
	}
	return sampleGenerationMetrics(state, endAt);
}

describe("generation metrics derivation", () => {
	it("counts the streamed text as output tokens", () => {
		const chars = 400;
		const snapshot = run(
			[
				[{ type: "turn-start" }, 1_000],
				[{ type: "message-updated", delta: "x".repeat(chars) }, 1_400],
			],
			1_400,
		);
		expect(snapshot.turn?.outputTokens).toBe(Math.round(chars / CHARS_PER_TOKEN));
		expect(snapshot.turn?.estimated).toBe(false);
		expect(snapshot.call?.estimated).toBe(false);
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
		// 生成时长 1 s、40 token：分母用已观测时长（窗口未填满时固定 2 s 会把速度低估一半）。
		expect(live.call?.recentTokensPerSecond).toBe(40);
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
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);

		applyMetricsInput(state, { type: "turn-start" }, 100);
		expect(sampleGenerationMetrics(state, 100).phase).toBe("waiting");

		applyMetricsInput(state, { type: "message-updated", delta: "aaaa" }, 200);
		expect(sampleGenerationMetrics(state, 200).phase).toBe("text");

		applyMetricsInput(state, { type: "tool-call-start", toolCallId: "t1", toolName: "web_fetch", args: {} }, 300);
		expect(sampleGenerationMetrics(state, 300).phase).toBe("between-calls");

		applyMetricsInput(state, { type: "tool-call-end", toolCallId: "t1", toolName: "web_fetch", isError: false }, 400);
		applyMetricsInput(state, { type: "message-updated", delta: "bbbb" }, 500);
		const snapshot = sampleGenerationMetrics(state, 500);
		expect(snapshot.phase).toBe("text");
		// 工具结束后的下一次出字 = 又一次模型调用（插件 SDK 不送 model.request.started）。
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

	it("never invents usage, and resets when the conversation changes", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "turn-start" }, 10);
		applyMetricsInput(state, { type: "message-updated", delta: "abcd" }, 20);
		expect(sampleGenerationMetrics(state, 20).call?.usage).toBeNull();

		applyMetricsInput(state, { type: "conversation-changed", conversation: { ...identity, id: "s2" } }, 30);
		const snapshot = sampleGenerationMetrics(state, 30);
		expect(snapshot.sessionId).toBe("s2");
		expect(snapshot.turn).toBeNull();
		expect(snapshot.call).toBeNull();
	});

	it("is unsupported without a conversation, so the card can hide instead of showing zeros", () => {
		expect(sampleGenerationMetrics(createGenerationMetricsState(0), 0).supported).toBe(false);
	});

	// 结算后首字延迟不能变回 —（上游结算后仍然显示它）。
	it("keeps the first-token latency after the turn ends", () => {
		const snapshot = run(
			[
				[{ type: "turn-start" }, 1_000],
				[{ type: "message-updated", delta: "hello" }, 1_400],
				[{ type: "turn-end", stopReason: "stop" }, 3_000],
			],
			3_000,
		);
		expect(snapshot.turn?.status).toBe("completed");
		expect(snapshot.call?.timeToFirstTokenMs).toBe(400);
	});

	// 工具结束后的下一次出字算一次新调用：插件 SDK 不送 model.request.started。
	it("counts a new model call after each tool round", () => {
		const snapshot = run(
			[
				[{ type: "turn-start" }, 0],
				[{ type: "message-updated", delta: "x".repeat(40) }, 100],
				[{ type: "tool-call-start", toolCallId: "t1", toolName: "read", args: {} }, 200],
				[{ type: "tool-call-end", toolCallId: "t1", toolName: "read", isError: false }, 900],
				[{ type: "message-updated", delta: "x".repeat(40) }, 1_000],
				[{ type: "tool-call-start", toolCallId: "t2", toolName: "read", args: {} }, 1_100],
				[{ type: "tool-call-end", toolCallId: "t2", toolName: "read", isError: false }, 1_200],
				[{ type: "message-updated", delta: "x".repeat(40) }, 1_300],
			],
			1_300,
		);
		expect(snapshot.turn?.modelCalls).toBe(3);
	});

	// 0.1.0 装上却不出字就是这个原因：代码把 `turn-start` 当必需前提，而宿主不一定把
	// 这个事件送到插件；于是每帧 delta 都被丢弃，`call` 永远为 null，卡片 return null。
	it("still counts a turn when the host never sends turn-start", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "message-updated", delta: "x".repeat(400) }, 500);
		const snapshot = sampleGenerationMetrics(state, 500);

		expect(snapshot.call).not.toBeNull();
		expect(snapshot.turn?.status).toBe("running");
		expect(snapshot.phase).toBe("text");
		expect(snapshot.turn?.outputTokens).toBe(100);
	});

	it("keeps one turn when deltas keep arriving without a turn-start", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "message-updated", delta: "x".repeat(40) }, 100);
		applyMetricsInput(state, { type: "message-updated", delta: "x".repeat(40) }, 200);
		const snapshot = sampleGenerationMetrics(state, 200);

		// 第二轮不能把第一轮的累计清零，也不能多记一次调用。
		expect(snapshot.turn?.outputTokens).toBe(20);
		expect(snapshot.turn?.modelCalls).toBe(1);
	});

	it("treats a tool call without turn-start as part of the turn", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "tool-call-start", toolCallId: "t1", toolName: "web_fetch", args: {} }, 300);
		const snapshot = sampleGenerationMetrics(state, 300);

		expect(snapshot.phase).toBe("between-calls");
		expect(snapshot.turn?.status).toBe("running");
	});
});

describe("generation metrics from the host session stream", () => {
	it("shows real token composition once usage.update arrives", () => {
		const snapshot = run(
			[
				[{ type: "turn-started", at: 1_000, turnId: "turn-7" }, 1_000],
				[{ type: "call-started", at: 1_000, modelCallIndex: 0 }, 1_000],
				[{ type: "thinking", at: 1_200 }, 1_200],
				[{ type: "text", at: 1_400, chars: 800 }, 1_400],
				[
					{
						type: "usage",
						at: 2_000,
						input: 2_000,
						output: 480,
						cacheRead: 1_500,
						cacheWrite: 0,
						modelId: "claude-opus-5-5",
					},
					2_000,
				],
			],
			2_000,
		);

		expect(snapshot.turn?.turnId).toBe("turn-7");
		expect(snapshot.call?.usage).toEqual({ input: 2_000, output: 480, cacheRead: 1_500, cacheWrite: 0 });
		expect(snapshot.call?.model?.id).toBe("claude-opus-5-5");
		// 真实用量到手：不再是估算值。
		expect(snapshot.call?.estimated).toBe(false);
		expect(snapshot.turn?.estimated).toBe(false);
		// 输出 token 用宿主报的数，不用字符折算（800 字符 ≈ 200）。
		expect(snapshot.turn?.outputTokens).toBe(480);
		// 本次平均的分母是「真正在出字的时长」（采样累加的生成时长），
		// 不是从 callStartedAt 到现在——后者会把等首字与工具时间算进去。
		// 这条用例里生成时长被采样窗口截得很短，所以速度很高；只断言它不是 null。
		expect(snapshot.call?.tokensPerSecond).not.toBeNull();
		// 首字延迟用 thinking 的时间戳：1200 - 1000。
		expect(snapshot.call?.timeToFirstTokenMs).toBe(200);
	});

	it("sums each call's output across the turn and keeps the call count from modelCallIndex", () => {
		const snapshot = run(
			[
				[{ type: "turn-started", at: 0, turnId: "t" }, 0],
				[{ type: "call-started", at: 100, modelCallIndex: 0 }, 100],
				[{ type: "text", at: 200, chars: 400 }, 200],
				[{ type: "usage", at: 600, input: 900, output: 120, cacheRead: 0, cacheWrite: 0, modelId: null }, 600],
				[{ type: "tool-end", at: 900, durationMs: 300 }, 900],
				[{ type: "call-started", at: 950, modelCallIndex: 1 }, 950],
				[{ type: "text", at: 1_000, chars: 400 }, 1_000],
				[{ type: "usage", at: 1_500, input: 1_100, output: 260, cacheRead: 0, cacheWrite: 0, modelId: null }, 1_500],
			],
			1_500,
		);

		expect(snapshot.turn?.outputTokens).toBe(380);
		expect(snapshot.turn?.modelCalls).toBe(2);
		expect(snapshot.turn?.estimated).toBe(false);
		// 结算的是「本次调用」，不是整轮。
		expect(snapshot.call?.usage?.output).toBe(260);
	});

	it("treats thinking_delta as the first token without counting it as output", () => {
		const snapshot = run(
			[
				[{ type: "turn-started", at: 0, turnId: "t" }, 0],
				[{ type: "call-started", at: 0, modelCallIndex: 0 }, 0],
				[{ type: "thinking", at: 300 }, 300],
			],
			300,
		);
		expect(snapshot.phase).toBe("thinking");
		expect(snapshot.call?.timeToFirstTokenMs).toBe(300);
		expect(snapshot.call?.outputTokens).toBeNull();
		expect(snapshot.call?.estimated).toBe(false);
	});

	it("keeps the row alive through the waiting phase: a running turn always has a snapshot", () => {
		const snapshot = run([[{ type: "turn-started", at: 0, turnId: "t" }, 0]], 250);
		expect(snapshot.turn?.status).toBe("running");
		expect(snapshot.phase).toBe("waiting");
		// 对等实现：轮次一开始就有 `call`（字段先空），与上游宿主的合同一致。
		expect(snapshot.call).not.toBeNull();
		expect(snapshot.call?.tokensPerSecond).toBeNull();
		expect(snapshot.call?.usage).toBeNull();
	});

	it("falls back to the rendered reply while the reply grows, without any event", () => {
		const snapshot = run(
			[
				// 打开会话时的基线：只记快照，不算一轮。
				[{ type: "rendered-reply", at: 100, messageId: "a1", userMessageId: "u1", chars: 0, countExisting: false, streaming: false }, 100],
				[{ type: "rendered-reply", at: 400, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: false, streaming: false }, 400],
				[{ type: "rendered-reply", at: 700, messageId: "a1", userMessageId: "u1", chars: 800, countExisting: false, streaming: false }, 700],
			],
			700,
		);
		expect(snapshot.turn?.outputTokens).toBe(200);
		expect(snapshot.turn?.status).toBe("running");
	});

	it("shows a settled estimate right away when the card mounts on an idle conversation", () => {
		// 重载 / 切回已有对话：宿主说已停，正文已经在。行不能空着等下一轮，
		// 按字数给一个已结算的估算值（速度不可知，但 token 数是诚意数据）。
		const snapshot = run(
			[
				[{ type: "rendered-reply", at: 100, messageId: "a0", userMessageId: "u1", chars: 900, countExisting: false, streaming: false }, 100],
				[{ type: "rendered-reply", at: 200, messageId: "a0", userMessageId: "u1", chars: 900, countExisting: false, streaming: false }, 200],
			],
			200,
		);
		expect(snapshot.turn?.status).toBe("completed");
		expect(snapshot.turn?.outputTokens).toBe(225);
		expect(snapshot.turn?.estimated).toBe(false);
	});

	it("settles a turn the host never closes once the stream goes quiet", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		// 基线
		applyMetricsInput(state, { type: "rendered-reply", at: 100, messageId: "a1", userMessageId: "u1", chars: 0, countExisting: false, streaming: false }, 100);
		applyMetricsInput(
			state,
			{ type: "rendered-reply", at: 1_000, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: false, streaming: false },
			1_000,
		);
		expect(sampleGenerationMetrics(state, 1_200).turn?.status).toBe("running");
		// 静默超过 SETTLE_AFTER_MS：没有 turn-end 也要收尾，否则界面永远停在「正在输出」。
		expect(sampleGenerationMetrics(state, 4_000).turn?.status).toBe("completed");
		expect(sampleGenerationMetrics(state, 4_000).phase).toBe("idle");
	});

	it("starts a new turn when the user sends another message, without any event", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "rendered-reply", at: 500, messageId: "a1", userMessageId: "u1", chars: 0, countExisting: false, streaming: false }, 500);
		applyMetricsInput(
			state,
			{ type: "rendered-reply", at: 1_000, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: false, streaming: false },
			1_000,
		);
		applyMetricsInput(
			state,
			{ type: "rendered-reply", at: 2_000, messageId: "a1", userMessageId: "u1", chars: 800, countExisting: false, streaming: false },
			2_000,
		);
		expect(sampleGenerationMetrics(state, 2_000).turn?.outputTokens).toBe(200);

		// 用户发了下一条：即使宿主的轮次事件没来，也要从零开始。
		applyMetricsInput(
			state,
			{ type: "rendered-reply", at: 9_000, messageId: "a2", userMessageId: "u2", chars: 40, countExisting: false, streaming: false },
			9_000,
		);
		const next = sampleGenerationMetrics(state, 9_000);
		expect(next.turn?.outputTokens).toBe(10);
		expect(next.turn?.status).toBe("running");
	});

	it("ignores the rendered fallback once real usage or deltas exist", () => {
		const snapshot = run(
			[
				[{ type: "turn-started", at: 0, turnId: "t" }, 0],
				[{ type: "call-started", at: 0, modelCallIndex: 0 }, 0],
				[{ type: "text", at: 100, chars: 400 }, 100],
				[{ type: "rendered-reply", at: 200, messageId: "a1", userMessageId: "u1", chars: 4_000, countExisting: false, streaming: false }, 200],
			],
			200,
		);
		expect(snapshot.turn?.outputTokens).toBe(100);
	});

	// 重载 / 切回旧会话：历史里最后一轮的真实用量直接建一条已完成轮次，
	// 且绝不覆盖正在进行的实时轮次。
	it("hydrates real usage from history into a settled turn", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(
			state,
			{ type: "history-usage", at: 50, input: 2_000, output: 480, cacheRead: 1_500, cacheWrite: 0, modelId: "opus" },
			50,
		);

		const snapshot = sampleGenerationMetrics(state, 50);
		expect(snapshot.turn?.status).toBe("completed");
		expect(snapshot.turn?.outputTokens).toBe(480);
		expect(snapshot.turn?.estimated).toBe(false);
		expect(snapshot.call?.usage).toEqual({ input: 2_000, output: 480, cacheRead: 1_500, cacheWrite: 0 });
		expect(snapshot.call?.model?.id).toBe("opus");
	});

	it("never lets history override a live turn", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "turn-start" }, 10);
		applyMetricsInput(state, { type: "message-updated", delta: "x".repeat(400) }, 20);
		applyMetricsInput(
			state,
			{ type: "history-usage", at: 30, input: 9_999, output: 9_999, cacheRead: 0, cacheWrite: 0, modelId: "old" },
			30,
		);

		expect(sampleGenerationMetrics(state, 30).turn?.outputTokens).toBe(100);
	});

	// 用户看到的现象：卡片一直停在「等待中…」。成因是正文兜底每次重渲染都上报一次，
	// 若它也刷新「最近活动」，静默结算永远不触发。这条钉住：没增长就不算活跃。
	it("settles a turn while the reply keeps being re-observed unchanged", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "rendered-reply", at: 100, messageId: "a1", userMessageId: "u1", chars: 0, countExisting: false, streaming: false }, 100);
		applyMetricsInput(state, { type: "rendered-reply", at: 500, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: false, streaming: false }, 500);
		expect(sampleGenerationMetrics(state, 500).turn?.status).toBe("running");

		for (let at = 1_000; at <= 6_000; at += 500) {
			applyMetricsInput(state, { type: "rendered-reply", at, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: false, streaming: false }, at);
		}
		expect(sampleGenerationMetrics(state, 6_000).turn?.status).toBe("completed");
		expect(sampleGenerationMetrics(state, 6_000).phase).toBe("idle");
	});

	// 另一条：宿主送了 tool-call-start 却没送 tool-call-end，不能永远停在「正在执行工具」。
	it("does not hang in the tool phase forever", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "turn-start" }, 0);
		applyMetricsInput(state, { type: "tool-call-start", toolCallId: "t1", toolName: "read", args: {} }, 1_000);
		expect(sampleGenerationMetrics(state, 2_000).turn?.status).toBe("running");
		expect(sampleGenerationMetrics(state, 1_000 + TOOL_IDLE_SETTLE_MS + 1).turn?.status).toBe("completed");
	});

	// 卡片中途挂上（插件重载 / 切回正在生成的回话）：已有正文直接计入，不能等下一帧。
	it("opens immediately when mounted mid-turn with an existing reply", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, { type: "conversation-changed", conversation: identity }, 0);
		applyMetricsInput(state, { type: "rendered-reply", at: 100, messageId: "a1", userMessageId: "u1", chars: 400, countExisting: true, streaming: true }, 100);

		const snapshot = sampleGenerationMetrics(state, 100);
		expect(snapshot.turn?.status).toBe("running");
		expect(snapshot.call).not.toBeNull();
		expect(snapshot.turn?.outputTokens).toBe(100);
	});
});
