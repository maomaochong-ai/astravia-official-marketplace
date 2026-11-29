import type { ConversationEvent } from "@astravia-org/plugin-sdk";

/**
 * 生成速度的读数，全部由插件自己从会话事件里推导。
 *
 * 上游那版直接读宿主的 `useGenerationMetrics()`：宿主在生成中每 250ms 推一次
 * `recentTokensPerSecond`，结束时给出真实 token 数与缓存命中。本仓对应的宿主（0.5.6x / 0.6.x）
 * **没有**这套上报——`GenerationMetricsSnapshot` 在 SDK 0.3.13 与安装包 0.6.29 里都不存在。
 * 所以这里改成可观测等价物：
 *
 *   · 速度、token 数：由 `message-updated` 的 delta 按「约 4 个字符 = 1 token」折算；
 *   · 首字延迟、生成耗时、调用次数：由 turn-start / 首个 delta / tool-call-* 的时间戳推导；
 *   · 真实 token 构成：拿不到，`usage` 恒为 null，UI 相应位置写明「宿主不返回」。
 *
 * 推定出来的量一律带 `estimated: true`，界面上以 `≈` 呈现。这条边界不许偷偷抹平：
 * 编一个看起来精确的 token 数，比不显示更糟。
 */

export type GenerationPhase = "idle" | "waiting" | "thinking" | "text" | "tool-args" | "between-calls";

/** 一次调用（一次模型请求）的用量构成。当前宿主不返回，保留类型以便宿主补齐后直接接上。 */
export interface GenerationTokenUsage {
	input: number;
	cacheRead: number;
	cacheWrite: number;
	output: number;
}

export interface GenerationCallMetrics {
	status: "streaming" | "completed" | "cancelled" | "failed";
	tokensPerSecond: number | null;
	recentTokensPerSecond: number | null;
	/** 读数是否为估算（本实现恒为 true）。 */
	estimated: boolean;
	timeToFirstTokenMs: number | null;
	outputTokens: number | null;
	usage: GenerationTokenUsage | null;
	model: { id: string } | null;
}

export interface GenerationTurnMetrics {
	turnId: string;
	status: "running" | "completed" | "cancelled" | "failed";
	tokensPerSecond: number | null;
	estimated: boolean;
	outputTokens: number | null;
	generationMs: number | null;
	modelCalls: number;
}

export interface GenerationMetricsSnapshot {
	/** 没有活动会话时为 false：卡片据此隐藏，而不是显示 0。 */
	supported: boolean;
	sessionId: string | null;
	/** 采样时刻（ms），`useSpeedHistory` 用它去重。 */
	sampledAt: number;
	phase: GenerationPhase;
	call: GenerationCallMetrics | null;
	turn: GenerationTurnMetrics | null;
}

/** 实时窗口：宿主统计的是「最近 2 秒」。 */
export const RECENT_WINDOW_MS = 2_000;
/** 流式文本的 token 折算系数。 */
export const CHARS_PER_TOKEN = 4;

interface Sample {
	at: number;
	tokens: number;
}

export interface GenerationMetricsState {
	sessionId: string | null;
	model: string | null;
	phase: GenerationPhase;
	turnId: string | null;
	turnStatus: GenerationTurnMetrics["status"] | null;
	turnStartedAt: number | null;
	firstTokenAt: number | null;
	/** 累计生成时长（不含工具执行与等首字）。 */
	generatingMs: number;
	/** 上一次采样时刻：用于把两帧之间的时长记到生成时间里。 */
	lastSampledAt: number | null;
	modelCalls: number;
	turnTokens: number;
	callStartedAt: number | null;
	callFirstTokenAt: number | null;
	callTokens: number;
	/** 最近 2 秒内的 delta 采样。 */
	recent: Sample[];
	pendingChars: number;
	sampledAt: number;
}

const GENERATING_PHASES: readonly GenerationPhase[] = ["text", "tool-args"];

function callStatus(state: GenerationMetricsState, streaming: boolean): GenerationCallMetrics["status"] {
	if (streaming) return "streaming";
	if (state.turnStatus === "cancelled" || state.turnStatus === "failed") return state.turnStatus;
	return "completed";
}

function isGenerating(phase: GenerationPhase): boolean {
	return GENERATING_PHASES.includes(phase);
}

export function createGenerationMetricsState(now = Date.now()): GenerationMetricsState {
	return {
		sessionId: null,
		model: null,
		phase: "idle",
		turnId: null,
		turnStatus: null,
		turnStartedAt: null,
		firstTokenAt: null,
		generatingMs: 0,
		lastSampledAt: null,
		modelCalls: 0,
		turnTokens: 0,
		callStartedAt: null,
		callFirstTokenAt: null,
		callTokens: 0,
		recent: [],
		pendingChars: 0,
		sampledAt: now,
	};
}

/** 把一帧里积攒的字符折成 token（可带小数，出读时再取整）。 */
function drainTokens(state: GenerationMetricsState, now: number, chars: number): number {
	if (chars <= 0) return 0;
	state.pendingChars += chars;
	const tokens = state.pendingChars / CHARS_PER_TOKEN;
	if (tokens <= 0) return 0;
	state.pendingChars = 0;
	state.turnTokens += tokens;
	state.callTokens += tokens;
	state.recent.push({ at: now, tokens });
	return tokens;
}

/**
 * 没有 `turn-start` 时也要能开一轮：只在尚未进行时补开。
 * 已在进行中就不重置——否则每帧 delta 都会把本轮累计清零。
 */
function ensureTurn(state: GenerationMetricsState, now: number): void {
	if (state.turnStatus === "running") return;
	beginTurn(state, now);
}
function beginTurn(state: GenerationMetricsState, now: number): void {
	state.turnId = `turn-${now}`;
	state.turnStatus = "running";
	state.turnStartedAt = now;
	state.firstTokenAt = null;
	state.generatingMs = 0;
	state.lastSampledAt = now;
	state.modelCalls = 1;
	state.turnTokens = 0;
	state.callStartedAt = null;
	state.callFirstTokenAt = null;
	state.callTokens = 0;
	state.recent = [];
	state.pendingChars = 0;
	state.phase = "waiting";
}

function finishTurn(state: GenerationMetricsState, stopReason: string): void {
	state.turnStatus =
		stopReason === "aborted" || stopReason === "cancelled"
			? "cancelled"
			: stopReason === "error" || stopReason === "failed"
				? "failed"
				: "completed";
	state.phase = "idle";
	state.callStartedAt = null;
	state.lastSampledAt = null;
}

/**
 * 应用一个会话事件。纯函数式地改传入的 state（store 持有唯一实例）。
 * 未知事件原样忽略：宿主加事件不应该让读数炸掉。
 */
export function applyGenerationEvent(state: GenerationMetricsState, event: ConversationEvent, now = Date.now()): void {
	switch (event.type) {
		case "conversation-changed": {
			const nextId = event.conversation.id;
			if (nextId !== state.sessionId) {
				// 换会话：上一轮的量不属于这里，整段丢掉。
				Object.assign(state, createGenerationMetricsState(now), { sessionId: nextId, model: event.conversation.model });
				return;
			}
			state.model = event.conversation.model;
			return;
		}
		case "turn-start":
			beginTurn(state, now);
			return;
		case "message-updated": {
			// 不把 `turn-start` 当必需前提：宿主不一定把它送到插件（老构建的 session.lifecycle
			// 映射、或插件在轮次中途才挂上）。第一帧 delta 就开一轮，否则卡片会因为「少一个
			// 事件」永远空着——这正是 0.1.0 装上却不出字的原因。
			ensureTurn(state, now);
			if (state.turnStatus !== "running") return;
			// 第一个 delta 到手：记首字时间，并把它算作这次调用的开始。
			if (state.firstTokenAt === null) state.firstTokenAt = now;
			if (state.callStartedAt === null) {
				state.callStartedAt = now;
				state.callFirstTokenAt = now;
				state.callTokens = 0;
			}
			state.phase = "text";
			drainTokens(state, now, event.delta.length);
			return;
		}
		case "tool-call-args": {
			ensureTurn(state, now);
			if (state.firstTokenAt === null) state.firstTokenAt = now;
			state.phase = "tool-args";
			return;
		}
		case "tool-call-start": {
			ensureTurn(state, now);
			state.phase = "between-calls";
			// 工具跑完还会有一次模型请求：本次调用到此为止。
			state.callStartedAt = null;
			state.callFirstTokenAt = null;
			return;
		}
		case "tool-call-end": {
			ensureTurn(state, now);
			state.phase = "between-calls";
			// 下一次 delta 到来即视为新的一次调用。
			state.modelCalls += 1;
			return;
		}
		case "turn-end":
			finishTurn(state, event.stopReason);
			return;
		default:
			return;
	}
}

/**
 * 采样：推进时间、结算最近 2 秒，导出快照。
 *
 * 生成时间只能靠采样累加——事件本身不带耗时。所以「本轮平均」的分母是
 * 「生成阶段的采样时长之和」，工具执行与等首字都不计入。
 */
export function sampleGenerationMetrics(state: GenerationMetricsState, now = Date.now()): GenerationMetricsSnapshot {
	if (state.lastSampledAt !== null && isGenerating(state.phase)) {
		state.generatingMs += Math.max(0, now - state.lastSampledAt);
	}
	if (state.turnStatus === "running") state.lastSampledAt = now;
	state.sampledAt = now;

	state.recent = state.recent.filter((sample) => now - sample.at <= RECENT_WINDOW_MS);

	const recentTokens = state.recent.reduce((sum, sample) => sum + sample.tokens, 0);
	const streaming = state.turnStatus === "running" && isGenerating(state.phase);
	const recentTokensPerSecond = streaming ? recentTokens / (RECENT_WINDOW_MS / 1000) : null;

	const callWindowMs = state.callStartedAt === null ? 0 : Math.max(now - state.callStartedAt, 1);
	const callTokensPerSecond = state.callStartedAt === null ? null : state.callTokens / (callWindowMs / 1000);
	const turnTokensPerSecond =
		state.generatingMs > 0 && state.turnTokens > 0 ? state.turnTokens / (state.generatingMs / 1000) : null;

	const hasCall = state.callStartedAt !== null || state.callTokens > 0;
	const call: GenerationCallMetrics | null = hasCall
		? {
				status: callStatus(state, streaming),
				tokensPerSecond: finalizeSpeed(callTokensPerSecond),
				recentTokensPerSecond: finalizeSpeed(recentTokensPerSecond),
				estimated: true,
				timeToFirstTokenMs:
					state.turnStartedAt !== null && state.firstTokenAt !== null
						? Math.max(0, state.firstTokenAt - state.turnStartedAt)
						: null,
				outputTokens: Math.round(state.callTokens) || null,
				usage: null,
				model: state.model ? { id: state.model } : null,
			}
		: null;

	const turn: GenerationTurnMetrics | null = state.turnId
		? {
				turnId: state.turnId,
				status: state.turnStatus ?? "completed",
				tokensPerSecond: finalizeSpeed(turnTokensPerSecond),
				estimated: true,
				outputTokens: Math.round(state.turnTokens) || null,
				generationMs: state.generatingMs > 0 ? Math.round(state.generatingMs) : null,
				modelCalls: state.modelCalls,
			}
		: null;

	return {
		supported: state.sessionId !== null,
		sessionId: state.sessionId,
		sampledAt: now,
		phase: state.phase,
		call,
		turn,
	};
}

/** 读数太短时没有意义：小于 0.1 取整到 0，避免「0.04 tok/s」这种噪声。 */
function finalizeSpeed(value: number | null): number | null {
	if (value === null || !Number.isFinite(value)) return null;
	return value < 0.1 ? 0 : Math.round(value * 10) / 10;
}
