import type { ConversationEvent, ConversationMessage } from "@astravia-org/plugin-sdk";
import {
	applyMetricsInput,
	createGenerationMetricsState,
	sampleGenerationMetrics,
	type GenerationMetricsSnapshot,
	type GenerationMetricsState,
} from "./generation-metrics";
import { readLatestAssistantUsage, subscribeSession } from "./session-feed";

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
	private detachFeed: (() => void) | null = null;
	private feedSessionId: string | null = null;
	/** 上一次 observe 的输入签名：会话 + 条数 + 末条字数 + 是否流式。 */
	private readonly hydrated = new Set<string>();
	private observedSignature = "";
	private observedActiveId: string | null = null;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	getSnapshot = (): GenerationMetricsSnapshot => this.snapshot;

	/**
	 * 把上一轮的真实用量补回来（重载 / 切回旧会话）。幂等：每个会话只读一次。
	 * 读失败不影响任何实时链路。
	 */
	hydrate = (sessionId: string | null): void => {
		if (!sessionId || this.hydrated.has(sessionId)) return;
		this.hydrated.add(sessionId);
		void readLatestAssistantUsage(sessionId).then((usage) => {
			if (!usage || this.state.sessionId !== sessionId) return;
			applyMetricsInput(this.state, {
				type: "history-usage",
				at: Date.now(),
				input: usage.input,
				output: usage.output,
				cacheRead: usage.cacheRead,
				cacheWrite: usage.cacheWrite,
				modelId: usage.modelId,
			});
			this.publish();
		});
	};

	/**
	 * 接到宿主会话事件流上（真实用量）。换会话时自动换订阅；同一会话重复调用是幂等的。
	 * 宿主没有这条 IPC 时 `subscribeSession` 返回 null，另两条来源照常工作。
	 */
	attach = (sessionId: string | null): void => {
		if (sessionId === this.feedSessionId) return;
		this.feedSessionId = sessionId;
		this.detachFeed?.();
		this.detachFeed = null;

		if (this.state.sessionId !== sessionId) {
			// 换会话：读数从零开始，但保留已建立的监听。
			this.state = { ...createGenerationMetricsState(), sessionId };
			this.publish();
			this.stopClock();
		}
		if (!sessionId) return;

		this.detachFeed = subscribeSession(sessionId, (event) => {
			applyMetricsInput(this.state, event);
			this.publish();
			this.syncClock();
		});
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

		const reply = lastAssistantMessage(messages);
		const userMessage = lastUserMessage(messages);
		const before = `${this.state.turnTokens}:${this.state.realTurnOutput}:${this.state.renderedChars}:${this.state.turnStatus}`;
		applyMetricsInput(this.state, {
			type: "rendered-reply",
			at: Date.now(),
			messageId: reply?.id ?? null,
			userMessageId: userMessage?.id ?? null,
			chars: reply?.text.length ?? 0,
			// 中途挂上：宿主说在流式，这一轮还没接过读数——已有正文直接计入，别等下一帧。
			countExisting: active.isStreaming === true && this.state.turnStatus !== "running",
			streaming: active.isStreaming === true,
		});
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
		this.detachFeed?.();
		this.detachFeed = null;
		this.feedSessionId = null;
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
