/**
 * 「首字延迟恒 0 / 走势恒直线」的回归测试。
 *
 * 两个都是**假数据**而不是缺数据：
 *  · 首字延迟：turnStartedAt 与 firstTokenAt 同帧被赋值时差 0，旧实现把 0 当结果展出；
 *  · 走势：recentTokensPerSecond 为 null 时旧 hook 把它记成 0，曲线贴底成一条直线。
 *
 * 同时钉住「瞬时速度不该从 0 爬坡」：2 秒窗口未填满时用已观测时长做分母。
 */
import { describe, expect, it } from "vitest";
import {
	RECENT_WINDOW_MS,
	SAMPLE_INTERVAL_MS,
	applyMetricsInput,
	createGenerationMetricsState,
	sampleGenerationMetrics,
} from "../features/turn-summary/services/generation-metrics";

const CHUNK = "这是一段中文回复，用来观察实时速度与首字延迟。";
const TICK = SAMPLE_INTERVAL_MS;

function conversation() {
	return { type: "conversation-changed" as const, conversation: { id: "s", cwd: null, sessionPath: null, model: "m", isStreaming: false } as never };
}

function stream(frames: number, options: { observedStart: number | null }) {
	const state = createGenerationMetricsState(0);
	applyMetricsInput(state, conversation(), 0);

	let text = "";
	const rows: Array<{ ttft: number | null; recent: number | null }> = [];
	for (let frame = 1; frame <= frames; frame += 1) {
		const now = frame * TICK;
		const deltaText = CHUNK;
		text += deltaText;
		applyMetricsInput(
			state,
			{
				type: "rendered-reply",
				at: now,
				messageId: "m1",
				userMessageId: "u1",
				chars: text.length,
				deltaText,
				countExisting: false,
				streaming: true,
				observedStart: options.observedStart,
			},
			now,
		);
		const snapshot = sampleGenerationMetrics(state, now);
		rows.push({ ttft: snapshot.call?.timeToFirstTokenMs ?? null, recent: snapshot.call?.recentTokensPerSecond ?? null });
	}
	return rows;
}

describe("real-time readouts", () => {
	it("reports no first-token latency instead of a fake 0 ms when both stamps land on the same frame", () => {
		// observedStart = 当帧（卡片在流式开始后才挂上时的退化路径）
		const rows = stream(3, { observedStart: TICK });
		expect(rows[0].ttft).toBeNull();
	});

	it("keeps a real first-token latency when the start is genuinely earlier", () => {
		const rows = stream(3, { observedStart: 0 });
		expect(rows.at(-1)?.ttft).toBe(TICK);
	});

	it("reports the instantaneous speed from the frame it becomes observable, not a ramp from zero", () => {
		const rows = stream(6, { observedStart: 0 });
		const values = rows.map((row) => row.recent);

		// 首帧还没有可用的观测时长 → null（不打点），而不是 0
		expect(values[0]).toBeNull();
		// 之后直接是稳态，不再逐帧爬升
		const steady = values.slice(1).filter((value): value is number => value !== null);
		expect(steady.length).toBeGreaterThan(0);
		expect(new Set(steady.map((value) => Math.round(value))).size).toBe(1);
		expect(steady[0]).toBeGreaterThan(50);
	});

	it("drops the instantaneous speed once the turn is no longer generating", () => {
		const state = createGenerationMetricsState(0);
		applyMetricsInput(state, conversation(), 0);
		applyMetricsInput(
			state,
			{ type: "rendered-reply", at: TICK, messageId: "m1", userMessageId: "u1", chars: CHUNK.length, deltaText: CHUNK, countExisting: false, streaming: false, observedStart: 0 },
			TICK,
		);
		const snapshot = sampleGenerationMetrics(state, TICK + RECENT_WINDOW_MS + 1_000);
		expect(snapshot.call?.recentTokensPerSecond ?? null).toBeNull();
	});
});
