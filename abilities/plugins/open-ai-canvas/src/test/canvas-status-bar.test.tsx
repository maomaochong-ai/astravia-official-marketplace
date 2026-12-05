/**
 * 状态条里那个「同时在系统浏览器打开」开关的位置与契约。
 *
 * 它曾经被挂在 CanvasView 的根 div 上（任何 ContentColumn 之外），于是贴在窗口最左边缘、
 * 与居中的状态条和内容列完全对不齐 —— 用户看到的就是「UI 位置不对」。
 *
 * 这条测试钉住三件事：
 *   ① 开关在状态条**内部**（状态条本身被 ContentColumn 包着，位置自然对齐）；
 *   ② 用宿主的 Switch（`role="switch"`），不是裸 checkbox；
 *   ③ 点击它真的把值写回设置，输入栏开关读的是同一份。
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

const { CanvasStatusBar } = await import("../features/canvas-workspace/components/canvas-status-bar");

const idle = {
	phase: "idle",
	busy: false,
	origin: undefined,
	baseUrl: undefined,
	detail: undefined,
	messageKey: undefined,
} as unknown as Parameters<typeof CanvasStatusBar>[0]["state"];

function renderBar(overrides: Partial<Parameters<typeof CanvasStatusBar>[0]> = {}) {
	const onExternalBrowserChange = vi.fn();
	render(
		<CanvasStatusBar
			state={idle}
			busy={false}
			externalBrowser={false}
			onExternalBrowserChange={onExternalBrowserChange}
			onStart={vi.fn()}
			onStop={vi.fn()}
			onRestart={vi.fn()}
			onOpen={vi.fn()}
			controller={{ clearPayloadResidue: async () => undefined } as never}
			{...overrides}
		/>,
	);
	return { onExternalBrowserChange };
}

afterEach(cleanup);

describe("canvas status bar", () => {
	it("puts the external-browser switch inside the status bar, as a host switch", () => {
		renderBar();
		const toggle = screen.getByRole("switch", { name: "settings.externalBrowser" });
		// 状态条本体是 role=status 之外的一层常驻条；开关必须在它内部而不是页面根节点。
		expect(toggle.closest(".bg-card\\/70")).toBeTruthy();
	});

	it("reports the new value when the switch is clicked", async () => {
		const { onExternalBrowserChange } = renderBar();
		screen.getByRole("switch", { name: "settings.externalBrowser" }).click();
		expect(onExternalBrowserChange).toHaveBeenCalledWith(true);
	});

	it("reflects the stored value", () => {
		renderBar({ externalBrowser: true });
		expect(screen.getByRole("switch", { name: "settings.externalBrowser" }).getAttribute("aria-checked")).toBe("true");
	});
});
