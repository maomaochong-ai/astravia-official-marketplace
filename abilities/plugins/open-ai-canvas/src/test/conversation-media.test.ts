import { describe, expect, it } from "vitest";
import { collectMedia, mediaFromResult } from "../features/conversation-media/components/canvas-media-tool-call";

describe("canvas media in the transcript", () => {
	it("finds image and video urls anywhere in a nested result", () => {
		const result = JSON.stringify({
			task: { id: "t1", output: [{ url: "https://cdn.example.com/a.png" }] },
			preview: "https://cdn.example.com/b.mp4?x=1",
		});
		expect(mediaFromResult(result)).toEqual([
			{ url: "https://cdn.example.com/a.png", kind: "image" },
			{ url: "https://cdn.example.com/b.mp4?x=1", kind: "video" },
		]);
	});

	it("trusts an explicit kind when the url has no extension", () => {
		const items = collectMedia({ artifacts: [{ url: "https://canvas.example.com/api/artifact/42", kind: "video" }] });
		expect(items).toEqual([{ url: "https://canvas.example.com/api/artifact/42", kind: "video" }]);
	});

	it("ignores local paths and non-media urls", () => {
		expect(mediaFromResult(JSON.stringify({ file: "/tmp/a.png", page: "https://example.com/index.html" }))).toEqual([]);
	});

	it("returns nothing for a broken payload instead of throwing", () => {
		expect(mediaFromResult("{not json")).toEqual([]);
		expect(mediaFromResult(undefined)).toEqual([]);
	});
});
