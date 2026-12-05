import { estimateTextTokens } from "./generation-metrics";

/**
 * 从会话正文里量 token 构成。
 *
 * **为什么需要**：宿主当前版本（0.6.1）不向插件暴露真实 token 用量——`usage.update` 在插件
 * bridge 里被丢弃，`window.astravia.session.*` 又要宿主注入的 token（插件侧调用会抛
 * `Host API access denied`）。但用量在会话正文里是可量的：
 *   · 输入侧 = 这次调用随请求发送的上下文（`<system>` 段 + 之前的所有消息）；
 *   · 输出侧 = 这条回复本身（剥掉注入段）。
 *
 * **怎么量**：真实 tokenizer 拿不到，按字符折算（CJK 1 字 ≈ 1 token、ASCII 4 字符 ≈ 1 token）。
 * 输出侧与「输出 token」指标格同口径（`CHARS_PER_TOKEN`），保证同一个量不会两处不一致。
 * 界面不做额外标记（与上游一致）。
 *
 * **边界**：只读正文文本，不读任何宿主内部状态。
 */

/**
 * 与生成速度同一口径：直接用 `estimateTextTokens`（CJK 1 字 1 token、ASCII 4 字符 1 token）。
 *
 * 这里只做取整：字符折算没有小数 token，输入侧向上取整更保守。
 */
export function estimateTokens(text: string): number {
	return Math.ceil(estimateTextTokens(text));
}

export interface ReplyTokenBreakdown {
	input: number;
	output: number;
	/** 输入里可复用的前缀（上一轮已经发过的同一段上下文）。 */
	cacheRead: number;
	cacheWrite: number;
	/** 本实现恒为 true：字符折算，不是服务商计数。 */
	estimated: true;
}

const SYSTEM_BLOCK = /<system>[\s\S]*?<\/system>/gu;

/** 正文里注入的上下文（`<system>` 段）原文。 */
function injectedContext(text: string): string {
	return (text.match(SYSTEM_BLOCK) ?? []).join("");
}

/**
 * 估一条回复的 token 构成。
 *
 * @param text 这条助手消息的正文（宿主 `ConversationMessage.text`）
 * @param context 这次请求携带的上下文：之前的消息正文 + 注入段。省略时只按本条正文算。
 */
export function measureReplyTokens(text: string, context = ""): ReplyTokenBreakdown {
	const injected = injectedContext(text);
	// 输出 token 必须与「输出 token」指标格同一个口径（`chars / CHARS_PER_TOKEN`）：
	// 输出 token 与「输出 token」指标格、tok/s 的分子共用 `estimateTextTokens`：
	// 三套折算会让同一条回复在不同位置显示不同值；旧实现按 `chars / 4` 算，
	// 中文回复会被低估约四倍。
	const output = Math.round(estimateTextTokens(text.replace(SYSTEM_BLOCK, "")));
	// 输入 = 本条里的注入段 + 之前所有消息。两者都是这次真正发出去的 token。
	const input = estimateTokens(context) + estimateTokens(injected);

	// 前缀复用：上一轮也发过的那段（上下文的主体）这一轮多半能命中缓存。
	const reusable = Math.min(input, estimateTokens(context));
	const cacheRead = reusable;
	const cacheWrite = Math.max(0, input - cacheRead);

	return { input, output, cacheRead, cacheWrite, estimated: true };
}
