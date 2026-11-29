import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const readJson = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));

const manifest = readJson("plugin.json");
const ability = readJson("ability.json");

describe("plugin identity", () => {
	it("names the same plugin in the manifest and the market entry", () => {
		expect(ability.type).toBe("plugin");
		expect(ability.slug).toBe(manifest.id);
		expect(ability.version).toBe(manifest.version);
	});

	it("declares the host API version this product actually serves", () => {
		// 宿主 `PLUGIN_API_VERSION` 是 2.10.0：上游的 ^2.12.0 在这里会被清单校验直接拒掉。
		expect(manifest.pluginApiVersion).toBe("^2.0.0");
	});

	it("does not keep upstream branding in its own files", () => {
		for (const file of ["plugin.json", "ability.json", "locales/en.json", "locales/zh.json", "detail.json"]) {
			expect(readFileSync(join(root, file), "utf8")).not.toMatch(/vetta/i);
		}
	});

	it("asks only for the slots and permissions the code uses", () => {
		expect(manifest.permissions).toEqual([
			"ui.slot.turn-card",
			"agent.session.read",
			"shell.openExternal",
			"network.fetch",
		]);
	});
});

describe("locales", () => {
	const en = readJson("locales/en.json") as Record<string, string>;
	const zh = readJson("locales/zh.json") as Record<string, string>;

	it("carries the same keys in both languages", () => {
		expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
	});

	it("never ships an empty string", () => {
		for (const [key, value] of Object.entries(en)) {
			expect(value.trim().length, `en: ${key}`).toBeGreaterThan(0);
			expect(zh[key].trim().length, `zh: ${key}`).toBeGreaterThan(0);
		}
	});

	it("keeps every key the UI looks up at runtime", () => {
		for (const key of [
			"plugin.name",
			"plugin.description",
			"card.openDetails",
			"details.estimatedNote",
			"details.usageUnavailable",
			"sources.collapsed",
		]) {
			expect(en[key], key).toBeTruthy();
			expect(zh[key], key).toBeTruthy();
		}
	});
});
