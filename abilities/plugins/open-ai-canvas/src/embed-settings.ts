/**
 * 画布的打开方式：在活动面板的 tab 里看，还是推到系统浏览器。
 *
 * 这是**侧栏视图**的开关，不是每个入口各判一次。模块作用域而不是 React 状态：
 * 输入栏开关在组件树之外触发打开，读的是同一个值。
 *
 * 持久化到插件自己的存储（`settings.json`）；读不到就当关闭——默认不劫持用户的浏览器。
 */
import type { PluginContext } from "@astravia-org/plugin-sdk";

const FILE = "settings.json";

interface CanvasSettings {
	/** 打开画布时同时推到系统浏览器（默认关闭：先用面板里的 tab）。 */
	externalBrowser: boolean;
}

let settings: CanvasSettings = { externalBrowser: false };
let storage: Pick<PluginContext["storage"], "readFile" | "writeFile"> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of listeners) listener();
}

/** 激活时接线一次：读回上次的选择。失败不抛——开关回落默认值即可用。 */
export async function loadCanvasSettings(ctx: PluginContext): Promise<void> {
	storage = ctx.storage;
	try {
		const raw = await ctx.storage.readFile(FILE, "utf8");
		if (!raw) return;
		const parsed = JSON.parse(raw) as Partial<CanvasSettings>;
		settings = { externalBrowser: parsed.externalBrowser === true };
		emit();
	} catch {
		// 存储不可用或文件损坏：保持默认，不阻断激活。
	}
}

export function getCanvasSettings(): CanvasSettings {
	return settings;
}

export function setExternalBrowser(enabled: boolean): void {
	if (settings.externalBrowser === enabled) return;
	settings = { ...settings, externalBrowser: enabled };
	emit();
	void storage?.writeFile(FILE, JSON.stringify(settings), "utf8").catch(() => undefined);
}

export function subscribeCanvasSettings(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
