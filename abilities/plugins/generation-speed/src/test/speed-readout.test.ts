import { describe, expect, it } from "vitest";
import { formatDuration, formatSpeed, formatTokens } from "../shared/formatters/metric-format";
import { toSpeedReadout } from "../domain/speed-readout";
import { makeCall, makeSnapshot } from "./metrics-fixtures";

describe("toSpeedReadout", () => {
	it("hides the readout when there is no active conversation", () => {
		expect(toSpeedReadout(makeSnapshot({ supported: false }))).toBeNull();
	});

	it("uses the recent 2-second speed while text is streaming", () => {
		const snapshot = makeSnapshot({
			phase: "text",
			call: makeCall({ status: "streaming", recentTokensPerSecond: 123, tokensPerSecond: 90, estimated: true }),
		});
		expect(toSpeedReadout(snapshot)).toEqual({ state: "live", tokensPerSecond: 123, approximate: true });
	});

	it("treats thinking as live generation but not the tool phases", () => {
		// thinking 确实在出 token；tool-args / between-calls 没有正文 token，
		// 拿 2 秒窗口当实时速度只会得到 ≈0 tok/s（截图里那个值）。
		expect(
			toSpeedReadout(makeSnapshot({ phase: "thinking", call: makeCall({ status: "streaming", recentTokensPerSecond: 60 }) }))
				?.state,
		).toBe("live");
		for (const phase of ["tool-args", "between-calls"] as const) {
			const snapshot = makeSnapshot({ phase, call: makeCall({ status: "streaming", recentTokensPerSecond: 60 }) });
			expect(toSpeedReadout(snapshot)?.state).toBe("between-calls");
		}
	});

	it("falls back to the call average when the live window has no tokens yet", () => {
		// 刚出首字、两帧之间：窗口里是 0，不能把 0 当读数。
		const snapshot = makeSnapshot({
			phase: "text",
			call: makeCall({ status: "streaming", recentTokensPerSecond: 0, tokensPerSecond: 88, estimated: true }),
		});
		expect(toSpeedReadout(snapshot)).toEqual({ state: "live", tokensPerSecond: 88, approximate: true });
	});

	it("settles on the call average after the call ends", () => {
		expect(toSpeedReadout(makeSnapshot())).toEqual({ state: "settled", tokensPerSecond: 120, approximate: false });
	});

	it("keeps the last call average while tools run between calls", () => {
		expect(toSpeedReadout(makeSnapshot({ phase: "between-calls" }))).toEqual({
			state: "between-calls",
			tokensPerSecond: 120,
			approximate: false,
		});
	});

	it("reports waiting before the first token and empty before any generation", () => {
		expect(toSpeedReadout(makeSnapshot({ phase: "waiting" }))?.state).toBe("waiting");
		expect(toSpeedReadout(makeSnapshot({ call: null }))?.state).toBe("empty");
	});
});

describe("formatters", () => {
	it("formats speed with an estimate marker", () => {
		expect(formatSpeed(123.4, true)).toBe("≈123 tok/s");
		expect(formatSpeed(42.25, false)).toBe("42.3 tok/s");
		expect(formatSpeed(null, true)).toBe("—");
	});

	it("formats durations and token counts", () => {
		expect(formatDuration(420)).toBe("420 ms");
		expect(formatDuration(3210)).toBe("3.2 s");
		expect(formatDuration(null)).toBe("—");
		expect(formatTokens(1500)).toBe("1,500");
		expect(formatTokens(12_345, true)).toBe("≈12.3k");
	});
});
