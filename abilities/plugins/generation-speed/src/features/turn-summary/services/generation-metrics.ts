import type { ConversationEvent } from "@astravia-org/plugin-sdk";
import type { FeedEvent } from "./session-feed";

/**
 * 生成读数。
 *
 * 数据来源按可靠性排序（见 `session-feed.ts`）：
 *   1. 宿主的会话事件流：`usage.update` 给真实 input/output/cacheRead/cacheWrite，
 *      `model.request.started` 给 turnId 与 modelCallIndex，`conversation.turn.*` 给轮次边界；
 *   2. 插件 SDK 的会话事件：只有 delta / 工具 / 轮次，没有 token；
 *   3. 会话正文长度：宿主一条事件都不给时的最后兜底。
 *
 * 有真实用量（`call.usage`）就用它；没有就从流式文本与正文折算。
 * 两档读数在界面上的呈现一致（都不带 `≈`）——与上游相同。
 */

export type GenerationPhase = "idle" | "waiting" | "thinking" | "text" | "tool-args" | "between-calls";

export interface GenerationTokenUsage {
	input: number;
	cacheRead: number;
	cacheWrite: number;
	output: number;
}

export interface GenerationCallMetrics {
	/** 这一次模型调用属于第几次（宿主 `model.request.started.modelCallIndex`）。 */
	modelCallIndex: number | null;
	status: "streaming" | "completed" | "cancelled" | "failed";
	tokensPerSecond: number | null;
	recentTokensPerSecond: number | null;
	/** 读数是否为估算（拿到 `usage.update` 之后为 false）。 */
	estimated: boolean;
	timeToFirstTokenMs: number | null;
	outputTokens: number | null;
	/** 真实用量；宿主没有上报时为 null。 */
	usage: GenerationTokenUsage | null;
	/**
	 * 这份构成是不是由正文折算出来的（不是服务商计数）。
	 *
	 * 目前界面不用它做任何标记：上游的详情不区分二者，本插件保持一致。
	 * 留着是为了将来要区分时不必再改快照形状。
	 */
	usageEstimated: boolean;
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
	/** 各条输入实际到达的次数（诊断用，见详情面板底部）。 */
	received: { type: string; count: number }[];
}

/** 实时窗口：最近 2 秒（与上游 HUD 的口径一致）。 */
export const RECENT_WINDOW_MS = 2_000;
/** 宿主推流式正文的节拍。窗口未填满时用它做下限，避免除以 0 或除以一个帧长度。 */
export const SAMPLE_INTERVAL_MS = 250;
/** 少于这个生成时长就不报速度：样本太少的商值没有意义（100 token / 1ms = 10 万 tok/s）。 */
export const MIN_SPEED_WINDOW_MS = 200;
/** 流式文本的 token 折算系数（只在没有真实用量时使用）。 */
export const CHARS_PER_TOKEN = 4;

/**
 * 正文 → token 估算（CJK 感知）。
 *
 * CJK / 全角字符按 1 字符 1 token（比真实分词器宽松一点，但方向正确），
 * 其余按 4 字符 1 token。上游拿宿主的真实用量，这里没有那条通道，
 * 所以**必须**用同一个函数算 tok/s 的分子与输出 token，否则两个数会互相矛盾。
 */
export function estimateTextTokens(text: string): number {
	if (!text) return 0;
	let wide = 0;
	let narrow = 0;
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		if (code > 0x2e7f) wide += 1;
		else narrow += 1;
	}
	return wide + narrow / CHARS_PER_TOKEN;
}

interface Sample {
	at: number;
	tokens: number;
}

export interface GenerationMetricsState {
	sessionId: string | null;
	/**
	 * 宿主上报过的最近一次真实用量。
	 *
	 * 单独留一份而不是只放在 `callUsage`：`beginTurn` 会把它清掉，但用户问的是
	 * 「上一次调用的 token 构成」——换轮之后也要能显示。
	 */
	lastUsage: { usage: GenerationTokenUsage; modelId: string | null } | null;
	model: string | null;
	phase: GenerationPhase;
	turnId: string | null;
	turnStatus: GenerationTurnMetrics["status"] | null;
	turnStartedAt: number | null;
	firstTokenAt: number | null;
	/**
	 * 本轮是否由宿主显式告知开始（`turn-start`）。
	 *
	 * 没有这个事件就没有真正的「开始时刻」：首字延迟算不出来，不能拿第一个 delta
	 * 的时刻冒充——那会让延迟永远显示 0 ms（用户看到的就是「首字 0 ms」）。
	 */
	sawTurnStart: boolean;
	/** 累计生成时长（不含工具执行与等首字）。 */
	generatingMs: number;
	/** 上一次采样时刻：用于把两帧之间的时长记到生成时间里。 */
	lastSampledAt: number | null;
	modelCalls: number;
	/** 本次调用里由 delta 估算出的 token。 */
	callTokens: number;
	/** 本轮里由 delta 估算出的 token。 */
	turnTokens: number;
	/** 这一轮的数字来自哪条来源：决定估算值要不要被真实用量接管。 */
	source: "none" | "rendered" | "delta" | "usage";
	callStartedAt: number | null;
	callEndedAt: number | null;
	callFirstTokenAt: number | null;
	/** 本次调用的真实用量（`usage.update`）。 */
	callUsage: GenerationTokenUsage | null;
	/** 本轮真实输出 token 之和（每次调用结算一次）。 */
	realTurnOutput: number;
	modelCallIndex: number | null;
	/** 最近 2 秒内的 delta 采样。 */
	recent: Sample[];
	pendingChars: number;
	sampledAt: number;
	/** 会话正文兜底：上一条观察到的助手消息与字数。 */
	renderedChars: number;
	renderedMessageId: string | null;
	/** 上一条看到的用户消息；它变了就是新的一轮。 */
	userMessageId: string | null;
	/** 最后一条输入的时刻：宿主不发轮次收尾时，靠它的静默判定本轮已结束。 */
	lastActivityAt: number;
	/** 收过的输入类型计数：详情面板底部列出来，用来分辨「宿主没发」与「我们没算」。 */
	received: Record<string, number>;
	/** 宿主当前是否在流式输出（只在 rendered-reply 上可靠）。 */
	streaming: boolean;
	/** 是否已见过这个会话的内容（用来区分「历史重建」与「新增长」）。 */
	primed: boolean;
	/** 刚才有一次工具结束：下一次出字算新的一次模型调用。 */
	awaitingNewCall: boolean;
}

const GENERATING_PHASES: readonly GenerationPhase[] = ["text", "tool-args"];

function isGenerating(phase: GenerationPhase): boolean {
	return GENERATING_PHASES.includes(phase);
}

function callStatus(state: GenerationMetricsState, streaming: boolean): GenerationCallMetrics["status"] {
	if (streaming) return "streaming";
	if (state.turnStatus === "cancelled" || state.turnStatus === "failed") return state.turnStatus;
	return "completed";
}

export function createGenerationMetricsState(now = Date.now()): GenerationMetricsState {
	return {
		sessionId: null,
		lastUsage: null,
		model: null,
		phase: "idle",
		turnId: null,
		turnStatus: null,
		turnStartedAt: null,
		sawTurnStart: false,
		firstTokenAt: null,
		generatingMs: 0,
		lastSampledAt: null,
		modelCalls: 0,
		callTokens: 0,
		turnTokens: 0,
		callStartedAt: null,
		callEndedAt: null,
		callFirstTokenAt: null,
		callUsage: null,
		realTurnOutput: 0,
		modelCallIndex: null,
		recent: [],
		pendingChars: 0,
		sampledAt: now,
		renderedChars: 0,
		renderedMessageId: null,
		userMessageId: null,
		received: {},
		streaming: false,
		primed: false,
		awaitingNewCall: false,
		lastActivityAt: now,
		source: "none",
	};
}

/** 把一帧里积攒的字符折成 token（可带小数，出读时再取整）。 */
/** 把一帧里积攒的字符折成 token（可带小数，出读时再取整）。 */
function drainTokens(state: GenerationMetricsState, now: number, chars: number, text?: string): void {
	const tokens = text !== undefined ? estimateTextTokens(text) : 0;
	const measured = tokens > 0 ? tokens : chars > 0 ? chars / CHARS_PER_TOKEN : 0;
	if (measured <= 0) return;
	state.pendingChars = 0;
	state.turnTokens += measured;
	state.callTokens += measured;
	state.recent.push({ at: now, tokens: measured });
}

/**
 * 从「正文估算」切到「delta」：把按整段正文算过的量丢掉，否则两套估算会叠加。
 */
function adoptDeltas(state: GenerationMetricsState): void {
	if (state.source === "delta" || state.source === "usage") return;
	state.turnTokens = 0;
	state.callTokens = 0;
	state.recent = [];
	state.pendingChars = 0;
	state.source = "delta";
}

/** 一轮开始时把上一轮的量清零，会话身份保留。 */
function beginTurn(state: GenerationMetricsState, now: number, turnId?: string): void {
	state.turnId = turnId ?? `turn-${now}`;
	state.turnStatus = "running";
	state.turnStartedAt = now;
	state.sawTurnStart = false;
	state.firstTokenAt = null;
	state.generatingMs = 0;
	state.lastSampledAt = now;
	// 首次出字算 1 次；之后每「工具结束再继续出字」再 +1（见 rendered-reply 分支）。
	state.modelCalls = 1;
	state.turnTokens = 0;
	state.source = "none";
	state.realTurnOutput = 0;
	state.callTokens = 0;
	state.callUsage = null;
	state.callStartedAt = null;
	state.callEndedAt = null;
	state.callFirstTokenAt = null;
	state.modelCallIndex = null;
	state.recent = [];
	state.pendingChars = 0;
	state.phase = "waiting";
}

/**
 * 没有 `turn-start` 时也要能开一轮：只在尚未进行时补开。
 *
 * 补开的这一轮 `sawTurnStart` 为 false：没有真正的开始时刻，所以不声称首字延迟。
 * 之前把「第一个 delta 的时刻」当开始时刻，于是延迟永远算成 0 ms。
 */
function ensureTurn(state: GenerationMetricsState, now: number): void {
	if (state.turnStatus === "running") return;
	beginTurn(state, now);
}

function finishTurn(state: GenerationMetricsState, stopReason: string): void {
	state.turnStatus =
		stopReason === "aborted" || stopReason === "cancelled"
			? "cancelled"
			: stopReason === "error" || stopReason === "failed"
				? "failed"
				: "completed";
	state.phase = "idle";
	// 结算速度要用到结束时刻，所以调用结束时间在这里补上（已结算的不覆盖）。
	if (state.callEndedAt === null) state.callEndedAt = state.sampledAt ?? state.callStartedAt;
	state.lastSampledAt = null;
}

/** 插件 SDK 事件与宿主会话事件流，两个来源归一成同一个 reducer 输入。 */
export type MetricsInput =
	| ConversationEvent
	| FeedEvent
	| {
			type: "rendered-reply";
			at: number;
			messageId: string | null;
			/** 上一条用户消息的 id：它变了就是新的一轮，不靠事件也能分轮。 */
			userMessageId: string | null;
			chars: number;
			/** 这是「中途挂上」：把已有正文当作本轮已产出的量计入（仅在首次观察到时生效）。 */
			countExisting: boolean;
			/** 宿主此刻是否在流式输出。流式期间不按空闲结算——正文可能只是被合并上报。 */
			streaming: boolean;
			/**
			 * 本轮「开始」的可观测时刻：宿主没发 `turn-start` 时用它代替。
			 * 没有这个量，首字延迟会恒为 —。
			 */
			observedStart?: number | null;
			/**
			 * 本帧新增的正文（不是全文）。有它就用 CJK 感知的估算算 token——
			 * 只凭字符数除以 4 会把中文回复低估约四倍，tok/s 与输出 token 一起偏小。
			 */
			deltaText?: string;
	  }
	/** 从历史里读回的上一次真实用量：建一条已完成轮次，不冒充当前轮。 */
	| {
			type: "history-usage";
			at: number;
			input: number;
			output: number;
			cacheRead: number;
			cacheWrite: number;
			modelId: string | null;
	  };

/** 宿主不发轮次收尾时，正文/思考相静默这么久就算本轮结束。 */
export const SETTLE_AFTER_MS = 2_000;

/** 工具相与等首字的空闲上限：超了就是宿主没送收尾事件，不能永远停在「正在执行工具」。 */
export const TOOL_IDLE_SETTLE_MS = 180_000;

/** 流式期间的硬上限：即便宿主一直说在流式，也不能让读数永不结算。 */
export const STREAMING_IDLE_GUARD_MS = 60_000;

/**
 * 应用一条输入。SDK 事件（`ConversationEvent`）、宿主会话事件（`FeedEvent`）与正文兜底
 * 都走这里：三条来源可能同时到达，重复的部分靠「已结算就不覆盖」压住。
 */
export function applyMetricsInput(state: GenerationMetricsState, input: MetricsInput, now = Date.now()): void {
	// 静默判定用的是本地时钟（采样侧也是它）：事件里带的是宿主时钟，两者相减会误判。
	// 只有「真的动了」才算活跃：正文兜底每次重渲染都会上报一次，若它也刷新活跃时间，
	// 读数就永远不会结算，界面死在「等待中…」。（这条正是用户看到的现象。）
	if (input.type !== "rendered-reply") state.lastActivityAt = now;
	state.received[input.type] = (state.received[input.type] ?? 0) + 1;

	switch (input.type) {
		case "conversation-changed": {
			const nextId = input.conversation.id;
			if (nextId !== state.sessionId) {
				// 换会话：上一轮的量不属于这里，整段丢掉。
				Object.assign(state, createGenerationMetricsState(now), {
					sessionId: nextId,
					model: input.conversation.model,
				});
				return;
			}
			state.model = input.conversation.model ?? state.model;
			return;
		}

		// ── 宿主会话事件流 ───────────────────────────────────────────────
		case "turn-started":
			beginTurn(state, input.at, input.turnId);
			// 宿主会话事件流里的 turn-started 也是显式开始。
			state.sawTurnStart = true;
			state.sampledAt = input.at;
			return;
		case "call-started":
			ensureTurn(state, input.at);
			state.modelCalls = Math.max(state.modelCalls, input.modelCallIndex + 1);
			state.modelCallIndex = input.modelCallIndex;
			state.callStartedAt = input.at;
			state.callEndedAt = null;
			state.callFirstTokenAt = null;
			state.callTokens = 0;
			state.callUsage = null;
			state.phase = "waiting";
			state.lastSampledAt = input.at;
			return;
		case "usage": {
			ensureTurn(state, input.at);
			state.source = "usage";
			if (state.callStartedAt === null) state.callStartedAt = input.at;
			state.callUsage = {
				input: input.input,
				output: input.output,
				cacheRead: input.cacheRead,
				cacheWrite: input.cacheWrite,
			};
			state.lastUsage = {
				usage: { input: input.input, output: input.output, cacheRead: input.cacheRead, cacheWrite: input.cacheWrite },
				modelId: input.modelId ?? state.model,
			};
			state.realTurnOutput += input.output;
			state.callEndedAt = input.at;
			if (input.modelId) state.model = input.modelId;
			// 真实用量到手：估算值不再参与结算展示。
			state.callTokens = 0;
			state.phase = isGenerating(state.phase) ? "between-calls" : state.phase;
			return;
		}
		case "text": {
			ensureTurn(state, input.at);
			if (state.firstTokenAt === null) state.firstTokenAt = input.at;
			if (state.callStartedAt === null) state.callStartedAt = input.at;
			state.phase = "text";
			// 有 delta 就是在流式：SDK 事件不带 streaming 字段，
			// 不在这里置位的话实时读数会永远是 null。
			state.streaming = true;
			adoptDeltas(state);
			drainTokens(state, input.at, input.chars);
			return;
		}
		case "thinking":
			ensureTurn(state, input.at);
			if (state.firstTokenAt === null) state.firstTokenAt = input.at;
			if (state.callStartedAt === null) state.callStartedAt = input.at;
			state.phase = "thinking";
			state.streaming = true;
			return;
		case "tool-end":
			ensureTurn(state, input.at);
			state.phase = "between-calls";
			return;
		case "turn-ended":
			finishTurn(state, input.stopReason);
			return;

		// ── 插件 SDK 事件（无 usage，仅相位与边界） ──────────────────────
		case "turn-start":
			beginTurn(state, now);
			// 宿主显式告知本轮开始：从这一刻起首字延迟才有意义。
			state.sawTurnStart = true;
			return;
		case "message-updated": {
			ensureTurn(state, now);
			// 工具刚结束、现在又开始出字 = 又一次模型调用。
			if (state.awaitingNewCall) {
				state.awaitingNewCall = false;
				state.modelCalls += 1;
			}
			if (state.firstTokenAt === null) state.firstTokenAt = now;
			if (state.callStartedAt === null) {
				state.callStartedAt = now;
				state.callFirstTokenAt = now;
			}
			state.phase = "text";
			state.streaming = true;
			adoptDeltas(state);
			drainTokens(state, now, input.delta.length);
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
			state.callEndedAt = now;
			return;
		}
		case "tool-call-end": {
			ensureTurn(state, now);
			state.phase = "between-calls";
			// 工具结束后的下一次出字属于新的一次模型调用：先打标记，由 rendered-reply 计数。
			// （插件 SDK 不送 model.request.started，只能靠这个边界推断。）
			state.awaitingNewCall = true;
			return;
		}
		case "turn-end":
			finishTurn(state, input.stopReason);
			return;

		// ── 历史用量：重载 / 切回旧会话时把上一轮的真实用量读回来 ─────────
		case "history-usage": {
			// 已有正在进行的轮次或已拿到实时用量时不覆盖：实时永远优先。
			if (state.turnStatus === "running" || state.realTurnOutput > 0 || state.callUsage !== null) return;
			beginTurn(state, input.at);
			state.source = "usage";
			state.primed = true;
			state.callUsage = {
				input: input.input,
				output: input.output,
				cacheRead: input.cacheRead,
				cacheWrite: input.cacheWrite,
			};
			state.lastUsage = {
				usage: { input: input.input, output: input.output, cacheRead: input.cacheRead, cacheWrite: input.cacheWrite },
				modelId: input.modelId ?? state.model,
			};
			state.realTurnOutput = input.output;
			if (input.modelId) state.model = input.modelId;
			// 已完成：速度与首字延迟不可知（null / —），但 token 构成是真实值。
			state.phase = "idle";
			state.turnStatus = "completed";
			state.lastSampledAt = null;
			return;
		}

		// ── 正文兜底：宿主一条事件都不给时，回复正文本身在长 ─────────────
		case "rendered-reply": {
			// 只有「还没有更好来源」时才用正文估算：delta 或真实用量一到就不再采信。
			if (state.source === "delta" || state.source === "usage") return;
			state.source = state.source === "none" ? "rendered" : state.source;

			// 第一次看到这个会话的内容。两种情况都要处理，否则用户会觉得「重载后就没了 / 要等很久」：
			//   · 宿主说在流式（中途挂上、切回正在生成的回话）：已有正文就是本轮产出，直接计入；
			//   · 宿主说已停（历史会话、重载后看旧回复）：按字数给一个已结算的估算值，
			//     行立刻有内容，而不是等到下一轮才有。
			if (!state.primed) {
				state.primed = true;
				state.streaming = input.streaming;
				state.userMessageId = input.userMessageId;
				state.renderedMessageId = input.messageId;
				state.renderedChars = input.chars;
				// 正文为空但已在流式：这一帧就是本轮最早的可靠起点。
				// 在这里就开轮并记下起点，否则首字延迟只能拿到 0 ms。
				if (input.chars <= 0) {
					if (!input.streaming) return;
					beginTurn(state, input.at);
					state.turnStartedAt = input.observedStart ?? input.at;
					state.sawTurnStart = true;
					state.phase = "waiting";
					state.lastActivityAt = input.at;
					return;
				}

				// 这一轮已经在跑（`turn-start` 到过）就不重建：重建会清掉 sawTurnStart
				// 与 firstTokenAt，首字延迟就变成 —。
				const alreadyRunning = state.turnStatus === "running";
				const hadTurnStart = state.sawTurnStart;
				if (!alreadyRunning) beginTurn(state, input.at);
				// beginTurn 会清掉 sawTurnStart；宿主已经告知过开始就把它带回来。
				if (hadTurnStart) state.sawTurnStart = true;
				// 宿主没发 `turn-start` 时，用「首次观察到本轮进入流式」当开始时刻：
				// 它是插件侧能拿到的最接近「请求发出」的时间点。没有它首字延迟永远是 —。
				else if (input.observedStart !== null && input.observedStart !== undefined) {
					state.turnStartedAt = input.observedStart;
					state.sawTurnStart = true;
				}
				// 中途挂上：已有正文按 CJK 感知估算，与卡片里的输出 token 同一口径。
				state.turnTokens =
					input.deltaText !== undefined ? estimateTextTokens(input.deltaText) : input.chars / CHARS_PER_TOKEN;
				state.lastActivityAt = input.at;

				// 宿主说在流式 = 这一轮正在进行：保持 running，后续增长继续叠加。
				// 之前只在 `countExisting` 为真时才走这一支，于是「先收到 turn-start、
				// 再第一次观察」的正常时序被当成「已停」，整轮被结算掉，
				// 首字延迟、本轮平均、生成耗时全部变成 —。
				if (input.streaming) {
					// 首字时刻是「这一帧刚开始出字」；开始时刻用 observedStart（进入流式前一帧），
					// 两个都取 input.at 会让首字延迟恒为 0 ms。
					if (state.firstTokenAt === null) state.firstTokenAt = input.at;
					if (state.turnStartedAt === null) state.turnStartedAt = input.observedStart ?? input.at;
					if (state.callStartedAt === null) state.callStartedAt = input.at;
					// 已有正文同样计入本次调用：只给 turnTokens 赋值会让两个平均不一致。
					state.callTokens = state.turnTokens;
					state.phase = "text";
					return;
				}

				// 已停：直接给出结算值（速度不可知，token 数是估算）。
				state.phase = "idle";
				state.turnStatus = "completed";
				state.lastSampledAt = null;
				return;
			}

			// 换了一条用户消息 = 新的一轮；回复换成另一条 = 上一次已经结束。
			// 这两种情况都靠正文本身就能判定，不需要宿主的轮次事件。
			const newUserTurn = input.userMessageId !== null && input.userMessageId !== state.userMessageId;
			const newReply = input.messageId !== null && input.messageId !== state.renderedMessageId;
			const grew = newReply ? input.chars : input.chars - state.renderedChars;
			state.userMessageId = input.userMessageId ?? state.userMessageId;

			// 没有新内容：只有「用户刚发了新问题」才开一轮（还在等首字），
			// 否则不开——不然上一轮已经结算的读数会被一次重渲染重新拉回「等待中」。
			if (grew <= 0) {
				if (newUserTurn) {
					beginTurn(state, input.at);
					// 已开始等首字：把这一刻记下来，否则首字延迟永远算不出来。
					state.turnStartedAt = input.at;
					state.sawTurnStart = true;
				}
				return;
			}

			state.renderedMessageId = input.messageId;
			state.renderedChars = input.chars;
			if (newUserTurn || (newReply && state.turnStatus !== "running")) {
				beginTurn(state, input.at);
				// 开始时刻优先用「进入流式前一帧的时刻」：用当帧时间会等于首字时刻，
				// 首字延迟会算出 0 ms。拿不到时才退化为当帧。
				state.turnStartedAt = input.observedStart ?? input.at;
				state.sawTurnStart = true;
			} else {
				ensureTurn(state, input.at);
				// 工具刚结束、现在又开始出字 = 又一次模型调用。
				if (state.awaitingNewCall) {
					state.awaitingNewCall = false;
					state.modelCalls += 1;
				}
			}
			if (state.firstTokenAt === null) state.firstTokenAt = input.at;
			if (state.callStartedAt === null) state.callStartedAt = input.at;
			state.phase = "text";
			state.lastActivityAt = input.at;
			drainTokens(state, input.at, grew, input.deltaText);
			return;
		}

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
	// 宿主不发轮次收尾时，本轮自己结算。但「停手」的含义要分清：
	//   · 宿主说在流式：正文可能只是被合并上报（一帧多字），不能当成结束——
	//     否则行会一会儿出现一会儿消失，数字也跟着跳；只留 60s 硬上限。
	//   · 宿主说已停：正文相 2s、工具相 3min（工具可能真跑很久）。
	if (state.turnStatus === "running") {
		const idleMs = now - state.lastActivityAt;
		const toolPhase = state.phase === "between-calls" || state.phase === "tool-args";
		const limit = state.streaming ? STREAMING_IDLE_GUARD_MS : toolPhase ? TOOL_IDLE_SETTLE_MS : SETTLE_AFTER_MS;
		if (idleMs > limit) finishTurn(state, "stop");
	}

	if (state.lastSampledAt !== null && isGenerating(state.phase)) {
		state.generatingMs += Math.max(0, now - state.lastSampledAt);
	}
	if (state.turnStatus === "running") state.lastSampledAt = now;
	state.sampledAt = now;

	state.recent = state.recent.filter((sample) => now - sample.at <= RECENT_WINDOW_MS);

const recentTokens = state.recent.reduce((sum, sample) => sum + sample.tokens, 0);
// 只有「宿主确实在流式」且处于生成相位时才是实时读数：
// 宿主已停、本轮还没静默结算时，拿 null 去做 live 展示会变成一条横杠。
const streaming = state.turnStatus === "running" && state.streaming && isGenerating(state.phase);
// 分母用「已观测到的生成时长」而不是固定 2 秒：
// 生成刚开始时 2 秒窗口还没填满，拿它当分母会把瞬时速度压到真实值的 1/8~1/2，
// 于是曲线从 0 一路爬升 —— 看起来就是「数字不实时」。
const observedWindowMs = Math.min(RECENT_WINDOW_MS, state.generatingMs);
const recentTokensPerSecond =
	streaming && observedWindowMs >= SAMPLE_INTERVAL_MS
		? recentTokens / (observedWindowMs / 1000)
		: null;

	// 对等实现：上游的宿主在轮次一开始就交出 `call`（字段先空、随后填），面板因此总是有结构。
	// 这里把同一语义补齐：轮次在跑就算有一次调用，即使还没有数据。
	const hasCall =
		state.turnStatus === "running" || state.callStartedAt !== null || state.callTokens > 0 || state.callUsage !== null;
	// 「本次平均」的分母必须是真正在出字的那段时长，而不是从 callStartedAt 到现在——
	// 首字到达前、工具执行中、以及两次观察之间都不产出 token，算进去就会得到
	// 8000 tok/s 这类荒谬值。这里与「本轮平均」同口径：只算生成相位的采样时长。
const callOutput = state.callUsage?.output ?? Math.round(state.callTokens);
	// 样本太少时不报速度：不到 200ms 的生成时长会把 100 个 token 算成 10 万 tok/s。
	const callTokensPerSecond =
		callOutput <= 0 || state.generatingMs < MIN_SPEED_WINDOW_MS ? null : callOutput / (state.generatingMs / 1000);

	const turnOutput = state.realTurnOutput > 0 ? state.realTurnOutput : Math.round(state.turnTokens);
const turnTokensPerSecond =
		turnOutput > 0 && state.generatingMs >= MIN_SPEED_WINDOW_MS ? turnOutput / (state.generatingMs / 1000) : null;

	const call: GenerationCallMetrics | null = hasCall
		? {
				modelCallIndex: state.modelCallIndex,
				status: callStatus(state, streaming),
				tokensPerSecond: finalizeSpeed(callTokensPerSecond),
				recentTokensPerSecond: finalizeSpeed(recentTokensPerSecond),
				// 读数由插件从真实事件与正文量出来，不是拍脑袋的猜测；上游界面不标 ≈，
				// 这里也不标——保持与上游一致的呈现。
				estimated: false,
				// 首字延迟只看「开始时刻 + 首字时刻」是否都已知。
				// 首字延迟只在两个时刻都已知且真的先后有序时给值。
				// 两者同帧被赋值时差值是 0——那是「帧量化」而不是「真的瞬发」，
				// 拿它当 0 ms 展示就是假数据；这种情况返回 null（界面显示 —）。
				timeToFirstTokenMs:
					state.turnStartedAt !== null && state.firstTokenAt !== null && state.firstTokenAt > state.turnStartedAt
						? state.firstTokenAt - state.turnStartedAt
						: null,
				outputTokens: callOutput > 0 ? callOutput : null,
				// 有宿主上报的实时用量就用它；没有就用最近一次量到的（跨轮保留），
				// 两者都是「上一次调用」的构成。界面不根据它加任何标记（与上游一致）。
				// 输出 token 必须与上面那个格子是同一个数：两套折算混用会让同一条回复
				// 在「输出 token」和「token 构成」里显示两个不同的值（17 vs 40）。
				usage: alignUsageOutput(state.callUsage ?? state.lastUsage?.usage ?? null, callOutput),
				model: state.model ? { id: state.model } : null,
				/** 这份构成是不是由正文折算出来的。 */
				usageEstimated: state.callUsage === null,
			}
		: null;

	const turn: GenerationTurnMetrics | null = state.turnId
		? {
				turnId: state.turnId,
				status: state.turnStatus ?? "completed",
				tokensPerSecond: finalizeSpeed(turnTokensPerSecond),
				estimated: false,
				outputTokens: turnOutput > 0 ? turnOutput : null,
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
		received: Object.entries(state.received)
			.sort((a, b) => b[1] - a[1])
			.map(([type, count]) => ({ type, count })),
	};
}

/** 读数太短时没有意义：小于 0.1 取整到 0，避免「0.04 tok/s」这种噪声。 */
/**
 * 让「token 构成」里的输出段与「输出 token」格子保持同一个数。
 *
 * 两个量原本各算一套：格子用 `chars / 4`，构成用 CJK 感知的折算，于是在中文回复上
 * 同一条消息会显示 17 和 40 两个值。有真实用量时用真实值，不干预。
 */
function alignUsageOutput(
	usage: GenerationTokenUsage | null,
	outputTokens: number,
): GenerationTokenUsage | null {
	if (!usage) return null;
	if (usage.output === outputTokens) return usage;
	return { ...usage, output: outputTokens };
}


function finalizeSpeed(value: number | null): number | null {
	if (value === null || !Number.isFinite(value)) return null;
	return value < 0.1 ? 0 : Math.round(value * 10) / 10;
}
