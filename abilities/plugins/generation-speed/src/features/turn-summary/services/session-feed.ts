/**
 * 会话事件流：宿主自己的 IPC（`window.astravia.session.subscribe`）。
 *
 * 为什么绕开插件 SDK：SDK 的 `ctx.conversation.on` 只转发少数几种事件，宿主在
 * `plugin-host-bridge.ts#translate` 里把 `usage.update` 整个丢掉了——所以走 SDK 拿不到真实
 * token。可是**数据本身是有的**：`SessionEvent` 里带 `usage.update`（input/output/cacheRead/cacheWrite、
 * model）、`model.request.started`（turnId + modelCallIndex）、`conversation.turn.*`、
 * `tool.end`（durationMs）。这里把它们归一成读数自己的小事件集，就不再是「只靠估算」。
 *
 * 宿主没暴露这条 IPC 时返回 null，调用方回退到 SDK 事件 + 文本长度估算。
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
		readonly usage?: { readonly input?: unknown; readonly output?: unknown; readonly cacheRead?: unknown; readonly cacheWrite?: unknown };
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
		// 真实用量的第二条通路：每条已提交的助手消息自带 `usage`。
		// `usage.update` 是按调用汇总的遥测，某些宿主/会话形态下不发；而这条消息
		// 是渲染端重建历史必须的，一定会到，且一次调用一条。
		case "conversation.message.appended":
			return usageFromMessage((event as { message?: unknown }).message, at);

		// 第三条：模型流自带的 done —— 它携带的就是那次调用的完整 AssistantMessage。
		case "done":
			return event.channel === "assistant" ? usageFromMessage((event as { message?: unknown }).message, at) : null;
		case "tool.end": {
			// 工具执行时间不进生成速度的分母；这里只用来把相位拨回「两次调用之间」。
			return { type: "tool-end", at, durationMs: asNumber(event.durationMs) ?? 0 };
		}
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

interface HistoryEntry {
	readonly type?: unknown;
	readonly message?: {
		readonly role?: unknown;
		readonly model?: unknown;
		readonly usage?: {
			readonly input?: unknown;
			readonly output?: unknown;
			readonly cacheRead?: unknown;
			readonly cacheWrite?: unknown;
		};
	};
}

/**
 * 读回会话历史里最后一条助手消息的真实用量。
 *
 * 为什么需要：三条实时载体都只覆盖「卡片挂上以后的轮次」。重载插件、切回旧会话时，
 * 上一轮的 token 构成就无从得知——上游宿主因为是会话级度量所以不丢，本仓用一次
 * `getFullHistory` 读回来做对等实现。读失败一律当没有，不影响实时链路。
 */
export async function readLatestAssistantUsage(
	sessionId: string,
): Promise<{ input: number; output: number; cacheRead: number; cacheWrite: number; modelId: string | null } | null> {
	const bridge = sessionBridge() as (SessionBridge & { getFullHistory?: (id: string) => Promise<unknown> }) | null;
	if (!bridge?.getFullHistory) return null;
	try {
		const history = (await bridge.getFullHistory(sessionId)) as HistoryEntry[] | null;
		if (!Array.isArray(history)) return null;
		for (let index = history.length - 1; index >= 0; index -= 1) {
			const message = history[index]?.message;
			if (!message || message.role !== "assistant" || !message.usage) continue;
			const input = asNumber(message.usage.input);
			const output = asNumber(message.usage.output);
			if (input === null || output === null) continue;
			return {
				input,
				output,
				cacheRead: asNumber(message.usage.cacheRead) ?? 0,
				cacheWrite: asNumber(message.usage.cacheWrite) ?? 0,
				modelId: asString(message.model),
			};
		}
	} catch {
		/* 读不到就当没有：实时链路仍在。 */
	}
	return null;
}

interface SessionBridge {
	subscribe?: (sessionId: string, handler: (event: unknown) => void) => Promise<() => void>;
}

function sessionBridge(): SessionBridge | null {
	if (typeof window === "undefined") return null;
	const astravia = (window as unknown as { astravia?: { session?: SessionBridge } }).astravia;
	return astravia?.session ?? null;
}


/**
 * 订阅一个会话。返回 dispose；宿主没有这条 IPC 时返回 null（调用方回退）。
 *
 * `subscribe` 是异步的：在它 resolve 之前又换了一次会话时，这里会立刻退订，
 * 避免两个会话的读数混在一起。
 */
export function subscribeSession(sessionId: string, onEvent: (event: FeedEvent) => void): (() => void) | null {
	const bridge = sessionBridge();
	if (!bridge?.subscribe) return null;

	let disposed = false;
	let unsubscribe: (() => void) | null = null;

	void bridge
		.subscribe(sessionId, (raw) => {
			if (disposed) return;
			const event = normalizeSessionEvent(raw);
			if (event) onEvent(event);
		})
		.then((release) => {
			if (disposed) release();
			else unsubscribe = release;
		})
		.catch(() => {
			/* 订阅失败保持静默：调用方还有 SDK 事件与文本估算两条后备路径。 */
		});

	return () => {
		disposed = true;
		unsubscribe?.();
		unsubscribe = null;
	};
}
