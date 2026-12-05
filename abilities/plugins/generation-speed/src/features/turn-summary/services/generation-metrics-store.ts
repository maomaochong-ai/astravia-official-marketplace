import type { ConversationEvent, ConversationMessage } from "@astravia-org/plugin-sdk";
import {
	applyMetricsInput,
	createGenerationMetricsState,
	sampleGenerationMetrics,
	type GenerationMetricsSnapshot,
	type GenerationMetricsState,
} from "./generation-metrics";
import { measureReplyTokens } from "./reply-token-estimate";
/** 生成中每 250ms 采一次：与上游宿主的上报节奏一致，肉眼看到的是同一档平滑度。 */
const SAMPLE_INTERVAL_MS = 250;

/** 会话里最后一条助手回复；还没有回复时为 null。 */
function lastAssistantMessage(messages: readonly ConversationMessage[]): { id: string; text: string } | null {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message?.role === "assistant") return { id: message.id, text: message.text };
	}
	return null;
}

/** 会话里最后一条用户消息；它变了就是新的一轮。 */
function lastUserMessage(messages: readonly ConversationMessage[]): { id: string } | null {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message?.role === "user") return { id: message.id };
	}
	return null;
}

/** 倒数第二条助手消息的正文：用来估「上一轮同样注入的上下文」（缓存可命中部分）。 */
function secondLastAssistantMessage(messages: readonly ConversationMessage[]): string | undefined {
	let seen = 0;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message?.role !== "assistant") continue;
		seen += 1;
		if (seen === 2) return message.text;
	}
	return undefined;
}

/**
 * 生成读数。三条来源都收在这里（顺序即可靠性，见 `session-feed.ts` 与 `generation-metrics.ts`）：
 *
 *   · `attach(sessionId)`：宿主会话事件流。真实 token、轮次身份、工具耗时都在这条上；
 *   · `handle(event)`：插件 SDK 事件。宿主没开那条 IPC 时的相位与边界来源；
 *   · `observe(active, messages)`：正文兜底。上面两条都没数据时，用正在长出来的回复估算。
 *
 * 状态放在模块层：卡片在宿主 footer 槽里随轮次挂载/卸载，订阅放在组件里会在重挂时丢事件。
 * 时钟只在「有轮次在跑」时开，空闲会话不做后台唤醒。
 */
class GenerationMetricsStore {
	private state: GenerationMetricsState = createGenerationMetricsState();
	private snapshot: GenerationMetricsSnapshot = sampleGenerationMetrics(this.state, this.state.sampledAt);
	private readonly listeners = new Set<() => void>();
	private timer: ReturnType<typeof setInterval> | null = null;
	/** 当前读数归属的会话：换会话时才清空读数。 */
	private attachedSessionId: string | null = null;
	private observedSignature = "";
	/** 上一帧 observe 的时刻：进入流式的那一帧拿它当本轮起点。 */
	private pendingStartAt: number | null = null;
	private observedActiveId: string | null = null;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	getSnapshot = (): GenerationMetricsSnapshot => this.snapshot;

	/**
	 * 记下宿主当前会话的模型名。
	 *
	 * 插件事件里不一定带 model（`conversation-changed` 才带），只靠它详情会显示「模型：—」。
	 * 宿主的 `useActiveConversation().model` 一直有值，这里补上。
	 */
	noteModel = (model: string | null): void => {
		if (!model) return;
		// 赋值与通知分开：即使值没变也要保证 state 里有（attach 可能刚重建过）。
		const changed = this.state.model !== model;
		this.state.model = model;
		if (changed) this.publish();
	};


	/**
	 * 切换到给定会话：清空本轮读数，保留会话级属性（模型名）。
	 *
	 * 不订阅任何东西：插件侧没有 `window.astravia.session` 的访问权（那个 API 每个函数
	 * 都要求宿主注入的 token，自行调用会抛 `Host API access denied`，渲染期抛错会把整张
	 * 卡片清空）。事件走 SDK 的 `ctx.conversation.on`（见 index.tsx），用量靠 `observe()`。
	 */
	attach = (sessionId: string | null): void => {
		if (sessionId === this.attachedSessionId) return;
		this.attachedSessionId = sessionId;
		// 重建时保留 model：它是会话级属性，不是本轮数据。
		this.state = { ...createGenerationMetricsState(), sessionId, model: this.state.model };
		this.publish();
		this.stopClock();
	};

	/** 插件 SDK 事件：相位、工具调用、轮次边界。 */
	handle = (event: ConversationEvent): void => {
		applyMetricsInput(this.state, event);
		this.publish();
		this.syncClock();
	};

	/**
	 * 会话正文抽样（兜底）。只有在前两条来源都还没给数时才计入，避免与 delta 重复计数。
	 * 内容没长就不通知：这个方法在每次渲染后都会跑。
	 */
	observe = (
		active: { readonly id: string | null; readonly isStreaming: boolean },
		messages: readonly ConversationMessage[],
	): void => {
		// 宿主的消息列表随每个 delta 重渲染，这里被调得非常密。用「会话 + 条数 + 末条字数」
		// 做签名：既便宜，又不会像数组引用那样在「原地追加」时漏掉增长。
		const last = messages[messages.length - 1];
		const signature = `${active.id ?? ""}|${messages.length}|${last?.id ?? ""}|${last?.text.length ?? 0}|${active.isStreaming ? 1 : 0}`;
		if (signature === this.observedSignature) return;
		this.observedSignature = signature;

		if (active.id && this.state.sessionId === null) {
			this.state.sessionId = active.id;
			this.publish();
		}

		const now = Date.now();
		// 记录「上一次看到的时刻」：一旦本帧进入流式，它就是本轮的起点（首字之前的时刻）。
		const previousSeenAt = this.pendingStartAt;
		this.pendingStartAt = now;

		const reply = lastAssistantMessage(messages);
		const userMessage = lastUserMessage(messages);
		const before = `${this.state.turnTokens}:${this.state.realTurnOutput}:${this.state.renderedChars}:${this.state.turnStatus}`;
		// 本帧新增的正文：同一条消息就用截出来的尾巴，换了消息就是整段。
		// 摘要只用字符数时中文会被当成 4 字符 1 token，tok/s 直接小四倍。
		const sameMessage = reply?.id != null && reply.id === this.state.renderedMessageId;
		const deltaText = reply?.text
			? sameMessage
				? reply.text.slice(this.state.renderedChars)
				: reply.text
			: "";
		applyMetricsInput(this.state, {
			type: "rendered-reply",
			at: now,
			messageId: reply?.id ?? null,
			userMessageId: userMessage?.id ?? null,
			chars: reply?.text.length ?? 0,
			deltaText,
			// 中途挂上：宿主说在流式，这一轮还没接过读数——已有正文直接计入，别等下一帧。
			countExisting: active.isStreaming === true && this.state.turnStatus !== "running",
			streaming: active.isStreaming === true,
			// 本轮「开始」的可观测时刻：优先用「进入流式前一帧」的时刻。
			// 如果卡片是在流式开始之后才挂上的（首帧就已在流式，没有前一帧），
			// 退化为「本轮已观测到的最早时刻」——至少不会算出 0 ms。
			observedStart:
				active.isStreaming !== true
					? null
					: (previousSeenAt ?? this.state.turnStartedAt ?? now - SAMPLE_INTERVAL_MS),
		});

		// 宿主不给真实用量时，用正文量一份估算：`<system>` 段是本次发送的上下文，
		// 剩下的才是模型输出。写进 lastUsage，换轮后仍可展示「上一次调用」。
		if (reply?.text) {
			// 输入侧要算上这次请求带上的全部上下文：之前所有消息 + 本条里的注入段。
			const context = messages
				.filter((message) => message.id !== reply.id)
				.map((message) => message.text)
				.join("\n");
			const measured = measureReplyTokens(reply.text, context);
			this.state.lastUsage = {
				usage: {
					input: measured.input,
					output: measured.output,
					cacheRead: measured.cacheRead,
					cacheWrite: measured.cacheWrite,
				},
				modelId: this.state.model,
			};
		}
		const after = `${this.state.turnTokens}:${this.state.realTurnOutput}:${this.state.renderedChars}:${this.state.turnStatus}`;
		if (after === before) return;

		this.publish();
		this.syncClock();
	};

	/** 只推进时间再导快照：图表与实时读数靠它刷新。 */
	sample = (): void => {
		this.publish();
	};

	dispose(): void {
		this.stopClock();
		this.attachedSessionId = null;
		this.listeners.clear();
		this.state = createGenerationMetricsState();
		this.snapshot = sampleGenerationMetrics(this.state);
	}

	private publish(): void {
		this.snapshot = sampleGenerationMetrics(this.state);
		for (const listener of this.listeners) listener();
	}

	private syncClock(): void {
		if (this.state.turnStatus === "running") this.startClock();
		else this.stopClock();
	}

	private startClock(): void {
		if (this.timer !== null) return;
		this.timer = setInterval(this.sample, SAMPLE_INTERVAL_MS);
	}

	private stopClock(): void {
		if (this.timer === null) return;
		clearInterval(this.timer);
		this.timer = null;
	}
}

export const generationMetricsStore = new GenerationMetricsStore();
