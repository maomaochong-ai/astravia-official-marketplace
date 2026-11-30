import { describe, expect, it } from "vitest";
import { estimateTokens, measureReplyTokens } from "../features/turn-summary/services/reply-token-estimate";

/**
 * 宿主不向插件暴露真实 token 用量，所以「上一次调用的 token 构成」只能由正文折算。
 * 这里钉住折算口径与四个分量的关系，避免它退化成「永远显示不返回」。
 */

describe("estimateTokens", () => {
	it("counts ASCII at 4 characters per token", () => {
		expect(estimateTokens("")).toBe(0);
		expect(estimateTokens("abcd")).toBe(1);
		expect(estimateTokens("a".repeat(400))).toBe(100);
	});

	it("counts CJK at roughly one token per character", () => {
		expect(estimateTokens("你好世界")).toBe(4);
		// 全角标点也按宽字符算，不能折成 1/4。
		expect(estimateTokens("你好，世界！")).toBe(6);
	});

	it("mixes both scripts without collapsing either side", () => {
		// 2 个汉字 + 4 个 ASCII = 2 + 1
		expect(estimateTokens("模型token")).toBe(4);
	});
});

describe("measureReplyTokens", () => {
	const system = "<system>你是一个助手，遵守格式。</system>";

	it("splits the injected context from the model output", () => {
		const breakdown = measureReplyTokens(`${system}好的，这是回答。`);
		expect(breakdown.input).toBeGreaterThan(0);
		expect(breakdown.output).toBeGreaterThan(0);
		// 注入段本身不应算进输出。
		expect(breakdown.output).toBeLessThan(breakdown.input + breakdown.output);
		expect(breakdown.estimated).toBe(true);
	});

	it("never counts the system block as output", () => {
		const onlySystem = measureReplyTokens(system);
		expect(onlySystem.output).toBe(0);
		expect(onlySystem.input).toBeGreaterThan(0);
	});

	it("splits the sent context into cache read and cache write", () => {
		// 输入 = 上一轮的上下文 + 本条注入段；其中「上一轮也发过的那段」算缓存读，
		// 新增的部分算缓存写。没有上下文时全部算写。
		const first = measureReplyTokens(`${system}第一轮回答`);
		expect(first.cacheRead).toBe(0);
		expect(first.cacheWrite).toBe(first.input);

		const second = measureReplyTokens(`${system}第二轮回答`, `${system}第一轮回答`);
		expect(second.cacheRead).toBeGreaterThan(0);
		expect(second.cacheRead + second.cacheWrite).toBe(second.input);
	});

	it("reports everything as estimated — never as provider counts", () => {
		expect(measureReplyTokens("hi").estimated).toBe(true);
	});
});
