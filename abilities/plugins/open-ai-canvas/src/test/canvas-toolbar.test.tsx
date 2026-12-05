/**
 * 工具条的两条契约：外部浏览器开关的位置，以及主按钮随阶段变化。
 *
 * ① 开关必须落在 `[data-canvas-toolbar]` 内。它曾经被挂在 CanvasView 的根
 *    div 上（任何内容列之外），于是贴在窗口最左边缘、与工具条完全对不齐 ——
 *    用户看到的就是「UI 位置不对」。
 * ② 未运行时主按钮是「启动画布」，运行中才是「打开画布」；否则空状态下没有
 *    任何入口能把服务拉起来。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@astravia-org/plugin-sdk", () => ({
	useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

/**
 * 宿主 UI 是链接包，自带第二份 React：radix 的 Switch 在这里渲染会 `Cannot read` useMemo。
 * 替身只保留可访问语义与受控行为，prop 契约仍由 `tsc --noEmit` 对着真实类型检查。
 */
vi.mock("@astravia-org/ui", () => ({
	cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" "),
	Button: ({ children, ...props }: Record<string, unknown>) => (
		<button type="button" {...props}>
			{children as never}
		</button>
	),
	Switch: ({ checked, onCheckedChange, ...props }: Record<string, unknown>) => (
		<button
			type="button"
			role="switch"
			aria-checked={checked === true}
			{...props}
			onClick={() => (onCheckedChange as ((value: boolean) => void) | undefined)?.(checked !== true)}
		/>
	),
}));

const { CanvasToolbar } = await import("../features/canvas-workspace/components/canvas-toolbar");

const idle = {
	phase: "idle",
	busy: false,
	origin: undefined,
	baseUrl: undefined,
	detail: undefined,
	messageKey: undefined,
} as unknown as Parameters<typeof CanvasToolbar>[0]["state"];

function renderToolbar(overrides: Partial<Parameters<typeof CanvasToolbar>[0]> = {}) {
	const onExternalBrowserChange = vi.fn();
	render(
		<CanvasToolbar
			state={idle}
			busy={false}
			externalBrowser={false}
			onExternalBrowserChange={onExternalBrowserChange}
			onStart={vi.fn()}
			onStop={vi.fn()}
			onRestart={vi.fn()}
			onOpen={vi.fn()}
			onGoModels={vi.fn()}
			{...overrides}
		/>,
	);
	return { onExternalBrowserChange };
}

afterEach(cleanup);

describe("canvas toolbar", () => {
	it("puts the external-browser switch inside the toolbar, as a host switch", () => {
		renderToolbar();
		const toggle = screen.getByRole("switch", { name: "settings.externalBrowser" });
		expect(toggle.closest("[data-canvas-toolbar]")).toBeTruthy();
	});

	it("reports the new value when the switch is clicked", () => {
		const { onExternalBrowserChange } = renderToolbar();
		screen.getByRole("switch", { name: "settings.externalBrowser" }).click();
		expect(onExternalBrowserChange).toHaveBeenCalledWith(true);
	});

	it("reflects the stored value", () => {
		renderToolbar({ externalBrowser: true });
		expect(screen.getByRole("switch", { name: "settings.externalBrowser" }).getAttribute("aria-checked")).toBe("true");
	});

	it("offers start while idle and open while running", () => {
		renderToolbar();
		expect(screen.getByRole("button", { name: "action.start" })).toBeTruthy();
		cleanup();
		renderToolbar({ state: { ...idle, phase: "running" } as never });
		expect(screen.getByRole("button", { name: "action.openBrowser" })).toBeTruthy();
	});
});
