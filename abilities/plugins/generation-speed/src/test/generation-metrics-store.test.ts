import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessage } from "@astravia-org/plugin-sdk";
import { generationMetricsStore } from "../features/turn-summary/services/generation-metrics-store";

/**
 * store 把三条来源接到同一份读数上。这里只测接线，数值推导在
 * `generation-metrics.test.ts`；重点有两个：
 *   · 宿主会话事件流一到达就用真实用量；
 *   · 任何一条来源都不在时，读数仍然存在（不消失）。
 */

const active = { id: "s1", isStreaming: true } as unknown as {
	readonly id: string;
	readonly isStreaming: boolean;
};

function reply(chars: number): ConversationMessage[] {
	return [{ id: "a1", role: "assistant", text: "x".repeat(chars), timestamp: 0 }];
}

afterEach(() => {
	generationMetricsStore.dispose();
	vi.unstubAllGlobals();
});

describe("generation metrics store", () => {
	it("estimates from the rendered reply when the host sends nothing", () => {
		generationMetricsStore.observe(active, []);
		generationMetricsStore.observe(active, reply(400));
		const snapshot = generationMetricsStore.getSnapshot();

		expect(snapshot.supported).toBe(true);
		expect(snapshot.turn?.status).toBe("running");
		expect(snapshot.turn?.outputTokens).toBe(100);
		expect(snapshot.turn?.estimated).toBe(true);
	});

	// 宿主每个 delta 都会重渲染卡片，observe 会被调得非常密；同一份消息数组重复传入时
	// 不能再做任何计算，也不能再发通知（否则每帧一次 setState，整棵卡片跟着抖）。
	it("skips all work when the same message array is observed again", () => {
		generationMetricsStore.observe(active, []);
		const messages = reply(400);
		generationMetricsStore.observe(active, messages);

		const writes = vi.fn();
		const stop = generationMetricsStore.subscribe(writes);
		for (let i = 0; i < 20; i += 1) generationMetricsStore.observe(active, messages);
		stop();

		expect(writes).not.toHaveBeenCalled();
		expect(generationMetricsStore.getSnapshot().turn?.outputTokens).toBe(100);
	});

	it("prefers the host session stream: real usage, real turn id, no estimate marker", () => {
		// 用一个假的 window.astravia.session 模拟宿主 IPC。
		let handler: ((event: unknown) => void) | null = null;
		vi.stubGlobal("window", {
			astravia: {
				session: {
					subscribe: (id: string, next: (event: unknown) => void) => {
						handler = next;
						return Promise.resolve(() => {
							handler = null;
						});
					},
				},
			},
		});

		generationMetricsStore.attach("s1");
		// 订阅是异步 resolve 的，等一个微任务再灌事件。
		return Promise.resolve().then(() => {
			handler?.({ type: "conversation.turn.started", turnId: "turn-9", timestamp: 1_000 });
			handler?.({ type: "model.request.started", turnId: "turn-9", modelCallIndex: 0, timestamp: 1_010 });
			handler?.({ type: "text_delta", delta: "x".repeat(400), timestamp: 1_400 });
			handler?.({
				type: "usage.update",
				timestamp: 2_000,
				input: 1_000,
				output: 250,
				cacheRead: 600,
				cacheWrite: 0,
				model: { id: "opus" },
			});

			const snapshot = generationMetricsStore.getSnapshot();
			expect(snapshot.turn?.turnId).toBe("turn-9");
			expect(snapshot.turn?.outputTokens).toBe(250);
			expect(snapshot.turn?.estimated).toBe(false);
			expect(snapshot.call?.usage).toEqual({ input: 1_000, output: 250, cacheRead: 600, cacheWrite: 0 });
			expect(snapshot.call?.model?.id).toBe("opus");
		});
	});

	it("reports supported as soon as a conversation id is known", () => {
		generationMetricsStore.observe({ id: "s2", isStreaming: false }, []);
		expect(generationMetricsStore.getSnapshot()).toMatchObject({ supported: true, sessionId: "s2" });
	});

	it("moves to the settled state instead of clearing the reading when the turn ends", () => {
		// 第一次 observe 是打开会话时的基线；增长的那一次才算一轮开始。
		generationMetricsStore.observe(active, reply(0));
		generationMetricsStore.observe(active, reply(400));
		generationMetricsStore.handle({ type: "turn-end", stopReason: "stop" });
		const snapshot = generationMetricsStore.getSnapshot();

		expect(snapshot.turn?.status).toBe("completed");
		// 结算后仍然有读数：「莫名其妙消失」正是这里被清空造成的。
		expect(snapshot.call).not.toBeNull();
		expect(snapshot.turn?.outputTokens).toBe(100);
	});
});
