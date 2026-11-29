import type { ConversationEvent } from "@astravia-org/plugin-sdk";
import {
	applyGenerationEvent,
	createGenerationMetricsState,
	sampleGenerationMetrics,
	type GenerationMetricsSnapshot,
	type GenerationMetricsState,
} from "./generation-metrics";

/** 生成中每 250ms 采一次：与上游宿主的上报节奏一致，肉眼看到的是同一档平滑度。 */
const SAMPLE_INTERVAL_MS = 250;

/**
 * 会话事件 → 生成读数。卡片（React）只读快照，事件由 `activate` 统一灌进来：
 * 组件在宿主 footer 槽里挂载/卸载，订阅放在模块层才不会因为重挂而丢事件。
 *
 * 时钟只在「有轮次在跑」时开：空闲会话不开 interval，不做后台唤醒。
 */
class GenerationMetricsStore {
	private state: GenerationMetricsState = createGenerationMetricsState();
	private snapshot: GenerationMetricsSnapshot = sampleGenerationMetrics(this.state, this.state.sampledAt);
	private readonly listeners = new Set<() => void>();
	private timer: ReturnType<typeof setInterval> | null = null;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	getSnapshot = (): GenerationMetricsSnapshot => this.snapshot;

	handle = (event: ConversationEvent): void => {
		applyGenerationEvent(this.state, event);
		this.publish();
		this.syncClock();
	};

	/** 只推进时间再导快照：图表与实时读数靠它刷新。 */
	sample = (): void => {
		this.publish();
	};

	dispose(): void {
		this.stopClock();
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

