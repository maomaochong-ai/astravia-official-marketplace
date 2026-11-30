/**
 * 从会话正文里量 token 构成。
 *
 * **为什么需要**：宿主当前版本（0.6.1）不向插件暴露真实 token 用量——`usage.update` 在插件
 * bridge 里被丢弃，`window.astravia.session.*` 又要宿主注入的 token（插件侧调用会抛
 * `Host API access denied`）。但用量在会话正文里是可量的：正文里的 `<system>` 段就是这次
 * 调用随请求发送的上下文（输入侧），剥掉它剩下的才是模型输出。
 *
 * **怎么量**：真实 tokenizer 拿不到，按字符折算（CJK 1 字 ≈ 1 token、ASCII 4 字符 ≈ 1 token）。
 * 这是估算，界面必须标 ≈；但四个分量之间的相对关系与真实值同向。
 *
 * **边界**：只读正文文本，不读任何宿主内部状态。
 */

/** 与生成速度同一口径：ASCII 4 字符 1 token，CJK 1 字 1 token。 */
export function estimateTokens(text: string): number {
	if (!text) return 0;
	let cjk = 0;
	let ascii = 0;
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		const wide =
			(code >= 0x3040 && code <= 0x30ff) || // 日文假名
			(code >= 0x3400 && code <= 0x4dbf) || // CJK 扩展 A
			(code >= 0x4e00 && code <= 0x9fff) || // CJK 基本区
			(code >= 0xac00 && code <= 0xd7af) || // 韩文
			(code >= 0xf900 && code <= 0xfaff) || // CJK 兼容
			(code >= 0xff00 && code <= 0xffef); // 全角标点
		if (wide) cjk += 1;
		else ascii += 1;
	}
	return cjk + Math.ceil(ascii / 4);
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
 * @param previousText 同一会话里上一条助手消息的正文，用来估「可复用的前缀」
 */
export function measureReplyTokens(text: string, previousText?: string): ReplyTokenBreakdown {
	const injected = estimateTokens(injectedContext(text));
	const output = estimateTokens(text.replace(SYSTEM_BLOCK, ""));

	// 前缀复用：上一轮同样注入的那段，这一轮多半能命中缓存。
	const previousInjected = estimateTokens(injectedContext(previousText ?? ""));
	const cacheRead = Math.min(injected, previousInjected);

	return {
		input: injected,
		output,
		cacheRead,
		cacheWrite: Math.max(0, injected - cacheRead),
		estimated: true,
	};
}
