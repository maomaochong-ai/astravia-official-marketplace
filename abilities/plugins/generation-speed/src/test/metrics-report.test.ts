import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessage } from "@astravia-org/plugin-sdk";
import { generationMetricsStore } from "../features/turn-summary/services/generation-metrics-store";
import { toSpeedReadout } from "../domain/speed-readout";
import { formatDuration, formatSpeed, formatTokens } from "../shared/formatters/metric-format";

/**
 * 逐项验收：走**真实链路**（store.observe + store.handle），把详情卡片上每个指标
 * 实际会渲染出的文字打印出来。目的是让「哪个格子显示 — 」一眼可见。
 */

const active = { id: "s1", isStreaming: true } as unknown as {
	readonly id: string;
	readonly model: string | null;
	readonly isStreaming: boolean;
};

function msgs(replyChars: number, withSystem = true): ConversationMessage[] {
	const system = withSystem ? "<system>你是助手，请遵守格式。</system>" : "";
	return [
		{ id: "u1", role: "user", text: "帮我看看这段代码" },
		{ id: "a1", role: "assistant", text: system + "好".repeat(replyChars) },
	];
}

function report(label: string) {
	const snapshot = generationMetricsStore.getSnapshot();
	const { call, turn } = snapshot;
	const readout = toSpeedReadout(snapshot);
	const rows = {
		"回复行速度": readout?.state === "waiting" ? "等待中…" : formatSpeed(readout?.tokensPerSecond ?? null, readout?.approximate ?? true),
		"回复行 首字": call?.timeToFirstTokenMs != null ? formatDuration(call.timeToFirstTokenMs) : "（省略）",
		"回复行 输出": turn ? formatTokens(turn.outputTokens, turn.estimated) : "（省略）",
		"回复行 模型": call?.model?.id ?? "（省略）",
		"格 首字延迟": formatDuration(call?.timeToFirstTokenMs ?? null),
		"格 本次平均": formatSpeed(call?.tokensPerSecond ?? null, call?.estimated ?? true),
		"格 本轮平均": turn ? formatSpeed(turn.tokensPerSecond, turn.estimated) : "—",
		"格 生成耗时": turn ? formatDuration(turn.generationMs) : "—",
		"格 输出token": turn ? formatTokens(turn.outputTokens, turn.estimated) : formatTokens(call?.outputTokens ?? null, true),
		"格 模型调用": turn ? String(turn.modelCalls) : "—",
		"token 构成": call?.usage
			? `输入 ${call.usage.input} · 缓存读 ${call.usage.cacheRead} · 缓存写 ${call.usage.cacheWrite} · 输出 ${call.usage.output}`
			: "（空条 + —）",
		"左栏 模型": call?.model?.id ?? "—",
	};
	console.log(`\n===== ${label}  (phase=${snapshot.phase}, turn=${turn?.status ?? "null"}) =====`);
	for (const [k, v] of Object.entries(rows)) console.log(`  ${k.padEnd(12)} ${v}`);
}

beforeEach(() => {
	// 真实运行里每 250ms 采一次；测试里用假时钟把时间推起来，否则 generatingMs 恒为 0，
	// 「本次平均 / 本轮平均 / 生成耗时」会全部显示 —，看起来像功能坏了。
	vi.useFakeTimers();
});

afterEach(() => {
	generationMetricsStore.dispose();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** 推进时钟：store 的 250ms 定时器会自己采样。 */
function tick(ms: number): void {
	vi.advanceTimersByTime(ms);
}

describe("detail card metrics via the real store", () => {
	it("prints every metric through a full turn", () => {
		vi.stubGlobal("window", { astravia: { session: { subscribe: () => Promise.resolve(() => {}) } } });

		generationMetricsStore.attach("s1");
		generationMetricsStore.noteModel("deepseek-v4-flash");

		// ① 发送后等待首字
		generationMetricsStore.handle({ type: "turn-start" });
		report("① 等待首字");

		// ② 基线 + 出字（先推进时钟模拟「等首字」，再推进采样窗口）
		tick(800);
		generationMetricsStore.observe(active, msgs(0));
		tick(200);
		generationMetricsStore.observe(active, msgs(40));
		tick(2_000);
		report("② 正在出字");

		// ③ 工具执行
		generationMetricsStore.handle({ type: "tool-call-start", toolCallId: "t1", toolName: "read", args: {} });
		tick(3_000);
		report("③ 工具执行中");

		// ④ 工具后继续出字
		generationMetricsStore.handle({ type: "tool-call-end", toolCallId: "t1", toolName: "read", isError: false });
		generationMetricsStore.observe(active, msgs(80));
		tick(1_500);
		report("④ 工具后继续出字");

		// ⑤ 本轮结束
		generationMetricsStore.handle({ type: "turn-end", stopReason: "stop" });
		report("⑤ 本轮结束");

		// 首字延迟在 turn-start 已到达时必须算得出来（不是 —）。
		// 注意：turn-end 会把 call 结算，但 timeToFirstTokenMs 仍应保留。
		expect(generationMetricsStore.getSnapshot().call?.timeToFirstTokenMs).toBe(800);

		expect(generationMetricsStore.getSnapshot().turn?.status).toBe("completed");
	});
});
