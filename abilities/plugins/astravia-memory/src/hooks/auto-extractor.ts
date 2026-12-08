import type { PluginAiCompleteRequest, PluginAiCompleteResult, PluginAiModelListResult } from "@astravia-org/plugin-sdk";
import { isMissingModelError, resolveAiModel } from "./ai-model";
import {
    buildExtractionPrompt,
    EXTRACTION_SYSTEM_PROMPT,
    parseExtraction,
    shouldExtract,
} from "../domain/memory-extraction";
import type { MemoryServices } from "../domain/memory-services";
import { isVisibleIn } from "../domain/memory-types";
import type { Exchange } from "../domain/session-tracker";

export interface AiDeps {
    services: MemoryServices;
    complete(request: PluginAiCompleteRequest): Promise<Pick<PluginAiCompleteResult, "text">>;
    /** 宿主当前可用的模型；缺省时退化为「按设置里的 modelKey 直接调用」。 */
    listModels?(): Promise<PluginAiModelListResult>;
    onError(message: string, error: unknown): void;
}

/**
 * 本轮要用的模型；返回 null 表示宿主没有任何可用模型，调用方应当安静跳过。
 *
 * 只问一次宿主（每次抽取都要问的话，长会话里白花 IPC）；旧宿主没有 `listModels`
 * 时返回 `configured`，保持「由宿主决定默认模型」的老行为。
 */
export async function pickModelKey(
    deps: AiDeps,
    configured: string | null,
): Promise<string | null | undefined> {
    if (!deps.listModels) return configured ?? undefined;
    try {
        return resolveAiModel(await deps.listModels(), configured).modelKey;
    } catch {
        return configured ?? undefined;
    }
}

/**
 * Extracts durable memories from one finished exchange. Never throws: model
 * failures go to `onError`, so a flaky model cannot break the chat. Returns
 * how many new memories were created.
 */
export async function extractMemories(deps: AiDeps, cwd: string, exchange: Exchange): Promise<number> {
    const { services } = deps;
    await services.loadAll();
    const settings = services.memories.getSettings();
    if (!settings.enabled || !settings.autoExtract || !shouldExtract(exchange.user)) return 0;

    const modelKey = await pickModelKey(deps, settings.modelKey);
    // `null`：一个模型都没有。安静跳过——每轮都弹「未配置模型」比不抽取更烦人。
    if (modelKey === null) return 0;

    try {
        const visible = services.memories.list().filter((record) => isVisibleIn(record, cwd));
        const result = await deps.complete({
            ...(modelKey ? { modelKey } : {}),
            systemPrompt: EXTRACTION_SYSTEM_PROMPT,
            prompt: buildExtractionPrompt(exchange.user, exchange.assistant, visible),
            temperature: 0,
            maxTokens: 500,
        });
        let created = 0;
        for (const input of parseExtraction(result.text, cwd)) {
            if ((await services.memories.add(input)).created) created++;
        }
        return created;
    } catch (error) {
        // 旧宿主仍可能因为没有默认模型在这里抛错：那同样是配置状态，不该报成失败。
        if (isMissingModelError(error)) return 0;
        deps.onError("Automatic memory extraction failed", error);
        return 0;
    }
}
