import type { PluginAiModelListResult } from "@astravia-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";
import { isMissingModelError, resolveAiModel } from "../hooks/ai-model";
import { extractMemories, type AiDeps } from "../hooks/auto-extractor";
import { MemoryServices } from "../domain/memory-services";
import { summarizeSession } from "../hooks/session-summarizer";
import { FakeStorage } from "./fake-storage";

const MODELS = {
	defaultModel: "anthropic/claude-opus-5-5",
	models: [
		{ modelKey: "anthropic/claude-opus-5-5", provider: "anthropic", id: "claude-opus-5-5", name: "Claude", api: "anthropic", reasoning: true, input: ["text"], contextWindow: 200_000 },
		{ modelKey: "ds/deepseek-flash", provider: "ds", id: "deepseek-flash", name: "Flash", api: "openai-completions", reasoning: false, input: ["text"], contextWindow: 128_000 },
	],
} as const;

describe("resolveAiModel", () => {
	it("keeps the configured model when the host still has it", () => {
		expect(resolveAiModel(MODELS as never, "ds/deepseek-flash")).toEqual({ modelKey: "ds/deepseek-flash", source: "settings" });
	});

	it("falls back to the host default when the configured model is gone", () => {
		expect(resolveAiModel(MODELS as never, "gone/model")).toEqual({ modelKey: "anthropic/claude-opus-5-5", source: "default" });
	});

	it("uses the first available model when the host has no default", () => {
		expect(resolveAiModel({ defaultModel: null, models: MODELS.models } as never, null)).toEqual({
			modelKey: "anthropic/claude-opus-5-5",
			source: "first",
		});
	});

	it("reports no model when the host has none", () => {
		expect(resolveAiModel({ defaultModel: null, models: [] } as never, null)).toEqual({ modelKey: null, source: "none" });
		expect(resolveAiModel(undefined, null)).toEqual({ modelKey: null, source: "none" });
	});
});

describe("isMissingModelError", () => {
	it("recognises the host's unconfigured-model error", () => {
		expect(isMissingModelError(new Error("CapabilityError: No default AI model is configured"))).toBe(true);
		expect(isMissingModelError(new Error("No AI model is configured"))).toBe(true);
	});

	it("leaves real failures alone", () => {
		expect(isMissingModelError(new Error("429 rate limited"))).toBe(false);
	});
});

function setup(options: { models?: PluginAiModelListResult | Error; failure?: Error } = {}): {
	services: MemoryServices;
	complete: ReturnType<typeof vi.fn>;
	onError: ReturnType<typeof vi.fn>;
	listModels: ReturnType<typeof vi.fn>;
	ai: AiDeps;
} {
	const services = new MemoryServices(new FakeStorage());
	const complete = vi.fn(async () => {
		if (options.failure) throw options.failure;
		return { text: "{}" };
	});
	const onError = vi.fn();
	const listModels = vi.fn(async (): Promise<PluginAiModelListResult> => {
		if (options.models instanceof Error) throw options.models;
		return (options.models ?? { defaultModel: null, models: [] }) as PluginAiModelListResult;
	});
	return { services, complete, onError, listModels, ai: { services, complete, listModels, onError } as AiDeps };
}

describe("extraction without a usable model", () => {
	it("skips silently and never notifies when the host has no model", async () => {
		const t = setup({ models: { defaultModel: null, models: [] } });
		await t.services.loadAll();
		await t.services.memories.updateSettings({ autoExtract: true });

		const created = await extractMemories(t.ai, "/work/api", { user: "Remember that I use pnpm in this repo", assistant: "Noted." });

		expect(created).toBe(0);
		expect(t.complete).not.toHaveBeenCalled();
		expect(t.onError).not.toHaveBeenCalled();
	});

	it("treats the host's unconfigured-model error as a skip, not a failure", async () => {
		const t = setup({ failure: new Error("CapabilityError: No default AI model is configured") });
		await t.services.loadAll();
		await t.services.memories.updateSettings({ autoExtract: true });

		await extractMemories(t.ai, "/work/api", { user: "Remember that I use pnpm in this repo", assistant: "Noted." });

		expect(t.onError).not.toHaveBeenCalled();
	});
});
