import type { PluginToolCallSlotProps } from "@astravia-org/plugin-sdk";
import type { JSX } from "react";

/**
 * 画布工具调用在对话里的显示。
 *
 * 宿主的默认渲染只给一段 JSON，用户看不到生成出来的图。这里把工具结果里出现的媒体
 * 地址挑出来内联成 `<img>` / `<video>`：只看**结果文本**，不额外请求画布接口，因此
 * 在任务成功与历史回放两种情况下都能显示。
 *
 * 权限：`ui.slot.tool-call`。没有这个权限时宿主不会挂载本组件，插件其余部分照常工作。
 */

export interface CanvasMediaItem {
	url: string;
	kind: "image" | "video";
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;

function httpUrl(value: unknown): string | null {
	if (typeof value !== "string") return null;
	if (!/^https?:\/\//i.test(value)) return null;
	return value;
}

/** 从任意 JSON 里递归收集媒体地址，去重后按出现顺序返回。 */
export function collectMedia(value: unknown, found: CanvasMediaItem[] = [], seen = new Set<string>()): CanvasMediaItem[] {
	if (value === null || value === undefined) return found;
	if (typeof value === "string") {
		const url = httpUrl(value);
		if (!url || seen.has(url)) return found;
		if (IMAGE_EXT.test(url)) {
			seen.add(url);
			found.push({ url, kind: "image" });
		} else if (VIDEO_EXT.test(url)) {
			seen.add(url);
			found.push({ url, kind: "video" });
		}
		return found;
	}
	if (Array.isArray(value)) {
		for (const entry of value) collectMedia(entry, found, seen);
		return found;
	}
	if (typeof value === "object") {
		const record = value as Record<string, unknown>;
		// `{ url, kind }` 这种显式声明优先：地址没有扩展名时也能判对类型。
		const url = httpUrl(record.url) ?? httpUrl(record.uri);
		const kind = typeof record.kind === "string" ? record.kind.toLowerCase() : typeof record.type === "string" ? record.type.toLowerCase() : "";
		if (url && !seen.has(url) && (kind === "image" || kind === "video")) {
			seen.add(url);
			found.push({ url, kind });
			return found;
		}
		for (const entry of Object.values(record)) collectMedia(entry, found, seen);
	}
	return found;
}

/** 工具结果是 JSON 文本；解析失败就当作没有媒体，不猜。 */
export function mediaFromResult(result: string | undefined): CanvasMediaItem[] {
	if (!result) return [];
	try {
		return collectMedia(JSON.parse(result));
	} catch {
		return collectMedia(result);
	}
}

export function CanvasMediaToolCall({ toolCall }: PluginToolCallSlotProps): JSX.Element | null {
	const items = mediaFromResult(toolCall.result);
	if (!items.length) return null;

	return (
		<div className="my-2 flex flex-wrap gap-2">
			{items.slice(0, 8).map((item) =>
				item.kind === "image" ? (
					<img
						key={item.url}
						src={item.url}
						alt=""
						loading="lazy"
						className="max-h-64 max-w-full rounded-lg bg-muted object-contain"
					/>
				) : (
					<video key={item.url} src={item.url} controls preload="metadata" className="max-h-64 max-w-full rounded-lg bg-muted" />
				),
			)}
		</div>
	);
}
