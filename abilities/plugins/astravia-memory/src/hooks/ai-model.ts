import type { PluginAiModelListResult } from "@astravia-org/plugin-sdk";

/** 记忆侧一次模型调用的目标。`modelKey` 为 null 表示宿主当前没有任何可用模型。 */
export interface ResolvedAiModel {
	modelKey: string | null;
	/** 为什么选它，便于在设置页与日志里解释（不做展示文案，只做排查）。 */
	source: "settings" | "default" | "first" | "none";
}

/**
 * 选出这次抽取/摘要要用的模型。
 *
 * 之前直接把 `settings.modelKey`（缺省 null）交给 `ctx.ai.complete`，依赖宿主
 * 「没有 modelKey 就用默认模型」；宿主没配置默认模型时它会直接抛
 * `No default AI model is configured`，插件再把这条当成失败弹给用户——
 * 每轮对话都弹一次，看着像插件坏了。
 *
 * 这里改成先问宿主有哪些模型：
 * - 设置里指定了且确实存在 → 用它；
 * - 指定的已经不可用（换过 provider / 删过模型）→ 不报错，退到默认模型；
 * - 没有默认模型 → 用第一个可用模型；
 * - 一个都没有 → `null`，调用方跳过这一次抽取，不发通知。
 */
export function resolveAiModel(
	models: PluginAiModelListResult | undefined,
	preferred: string | null | undefined,
): ResolvedAiModel {
	const available = models?.models ?? [];
	const keys = new Set(available.map((model) => model.modelKey));
	const wanted = preferred?.trim();
	if (wanted && keys.has(wanted)) return { modelKey: wanted, source: "settings" };
	if (models?.defaultModel) return { modelKey: models.defaultModel, source: "default" };
	const first = available[0]?.modelKey;
	if (first) return { modelKey: first, source: "first" };
	return { modelKey: null, source: "none" };
}

const NO_MODEL_PATTERN = /no (default )?ai model|model is not configured|no model configured/i;

/** 宿主「没配模型」这一类错误：属于配置状态，不是一次失败的抽取。 */
export function isMissingModelError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
	return NO_MODEL_PATTERN.test(message);
}
