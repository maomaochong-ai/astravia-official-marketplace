/**
 * 宿主会话事件 → 读数事件。
 *
 * **重要限制（实测）：插件不能直接调用 `window.astravia.session.*`。**
 * 宿主给插件暴露的每个 API 都是带 token 的守卫函数
 * （`(token, ...args) => { if (token !== 私有 token) throw new Error("Host API access denied") }`），
 * 那个 token 只由插件运行时在调用 SDK 方法时注入。插件侧自行访问 `window.astravia` 会把
 * 业务参数当成 token 传进去，直接抛 `Host API access denied`——渲染期抛错会让整张卡片
 * 被宿主的错误边界清空（用户看到的就是「回复下方什么都没有」）。
 *
 * 所以这里只保留**纯归一化**：把宿主 `SessionEvent` 的形状收窄成读数需要的那几种，
 * 供将来由 SDK 转发的同类事件复用，以及给测试用。当前真正的订阅走 SDK 的
 * `ctx.conversation.on`（见 `index.tsx`），用量由 `reply-token-estimate.ts` 从正文量。
 */

export type FeedEvent =
	| { type: "turn-started"; at: number; turnId: string }
	| { type: "call-started"; at: number; modelCallIndex: number }
	| { type: "thinking"; at: number }
	| { type: "text"; at: number; chars: number }
	| {
			type: "usage";
			at: number;
			input: number;
			output: number;
			cacheRead: number;
			cacheWrite: number;
			modelId: string | null;
	  }
	| { type: "tool-end"; at: number; durationMs: number }
	| { type: "turn-ended"; at: number; stopReason: string };

interface RawSessionEvent {
	readonly type?: unknown;
	readonly channel?: unknown;
	readonly timestamp?: unknown;
	readonly turnId?: unknown;
	readonly modelCallIndex?: unknown;
	readonly delta?: unknown;
	readonly phase?: unknown;
	readonly stopReason?: unknown;
	readonly input?: unknown;
	readonly output?: unknown;
	readonly cacheRead?: unknown;
	readonly cacheWrite?: unknown;
	readonly durationMs?: unknown;
	readonly model?: { readonly id?: unknown } | null;
}

function asNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
	return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * 从一条已提交的 AssistantMessage 里取用量。
 *
 * `messages` 与 `done` 事件都带完整的 message，而 `message.usage` 的字段是
 * `{ input, output, cacheRead, cacheWrite, totalTokens, cost }`（见 `@astravia/ai` 的
 * `Usage`）。只认 assistant：用户消息与工具结果消息没有 `usage`。
 */
function usageFromMessage(message: unknown, at: number): FeedEvent | null {
	if (!message || typeof message !== "object") return null;
	const candidate = message as {
		readonly role?: unknown;
		readonly model?: unknown;
		readonly usage?: {
			readonly input?: unknown;
			readonly output?: unknown;
			readonly cacheRead?: unknown;
			readonly cacheWrite?: unknown;
		};
	};
	if (candidate.role !== "assistant" || !candidate.usage) return null;
	const input = asNumber(candidate.usage.input);
	const output = asNumber(candidate.usage.output);
	if (input === null || output === null) return null;
	return {
		type: "usage",
		at,
		input,
		output,
		cacheRead: asNumber(candidate.usage.cacheRead) ?? 0,
		cacheWrite: asNumber(candidate.usage.cacheWrite) ?? 0,
		modelId: asString(candidate.model),
	};
}

/** 把一条宿主 SessionEvent 收窄成读数需要的那几种。未知事件一律忽略。 */
export function normalizeSessionEvent(raw: unknown, now = Date.now()): FeedEvent | null {
	if (!raw || typeof raw !== "object") return null;
	const event = raw as RawSessionEvent;
	const type = asString(event.type);
	if (!type) return null;
	const at = asNumber(event.timestamp) ?? now;

	// 模型流：思考只用来确认「已经出首字」，不计输出 token；正文 delta 才计入速度。
	if (type === "thinking_delta") return { type: "thinking", at };
	if (type === "text_delta") {
		const delta = asString(event.delta);
		return delta ? { type: "text", at, chars: delta.length } : null;
	}

	switch (type) {
		case "model.request.started": {
			const index = asNumber(event.modelCallIndex);
			if (index === null) return null;
			return { type: "call-started", at, modelCallIndex: index };
		}
		case "conversation.turn.started": {
			const turnId = asString(event.turnId);
			return turnId ? { type: "turn-started", at, turnId } : null;
		}
		case "conversation.turn.completed":
		case "conversation.turn.cancelled":
		case "conversation.turn.failed": {
			const stopReason =
				type === "conversation.turn.completed"
					? (asString(event.stopReason) ?? "stop")
					: type === "conversation.turn.cancelled"
						? "aborted"
						: "error";
			return { type: "turn-ended", at, stopReason };
		}
		case "usage.update": {
			const input = asNumber(event.input);
			const output = asNumber(event.output);
			if (input === null || output === null) return null;
			return {
				type: "usage",
				at,
				input,
				output,
				cacheRead: asNumber(event.cacheRead) ?? 0,
				cacheWrite: asNumber(event.cacheWrite) ?? 0,
				modelId: asString(event.model?.id) ?? null,
			};
		}
		// 真实用量的另外两条通路：已提交的助手消息、以及模型流的 done。
		case "conversation.message.appended":
			return usageFromMessage((event as { message?: unknown }).message, at);
		case "done":
			return event.channel === "assistant" ? usageFromMessage((event as { message?: unknown }).message, at) : null;
		case "tool.end":
			// 工具执行时间不进生成速度的分母；这里只用来把相位拨回「两次调用之间」。
			return { type: "tool-end", at, durationMs: asNumber(event.durationMs) ?? 0 };
		case "session.lifecycle": {
			// 兼容信号：新宿主用 conversation.turn.*，老宿主只有这一条。
			const phase = asString(event.phase);
			if (phase === "agent_end") return { type: "turn-ended", at, stopReason: "stop" };
			if (phase === "aborted") return { type: "turn-ended", at, stopReason: "aborted" };
			return null;
		}
		default:
			return null;
	}
}
