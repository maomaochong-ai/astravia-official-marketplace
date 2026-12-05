/**
 * 页头动作区的两条契约，以及「同步按钮不该被阶段置灰」。
 *
 * ① 外部浏览器开关必须落在页头动作区里（宿主页头由 setWorkspaceViewHeader 接管，
 *    插件不再自绘顶栏）。它曾经被挂在视图根 div 上，贴在窗口最左边缘、与工具条对不齐。
 * ② 未就绪时主按钮切换成「启动」语义由页头决定；只要画布可达（有 origin），
 *    「打开画布」就不该因为 phase 还没翻成 running 而永久置灰。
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

const { CanvasHeaderActions, CanvasHeaderLeft } = await import("../features/canvas-workspace/components/canvas-header");

const idle = {
	phase: "idle",
	busy: false,
	origin: undefined,
	baseUrl: undefined,
	detail: undefined,
	messageKey: undefined,
} as unknown as Parameters<typeof CanvasHeaderLeft>[0]["state"];

function renderHeader(overrides: Partial<Parameters<typeof CanvasHeaderActions>[0]> = {}) {
	const onExternalBrowserChange = vi.fn();
	render(
		<CanvasHeaderActions
			state={idle}
			busy={false}
			externalBrowser={false}
			onExternalBrowserChange={onExternalBrowserChange}
			onRestart={vi.fn()}
			onStop={vi.fn()}
			onOpen={vi.fn()}
			onGoModels={vi.fn()}
			{...overrides}
		/>,
	);
	return { onExternalBrowserChange };
}

afterEach(cleanup);

describe("canvas header", () => {
	it("shows the phase pill and the address", () => {
		render(<CanvasHeaderLeft state={{ ...idle, origin: "http://127.0.0.1:47811" } as never} />);
		expect(screen.getByText("status.idle")).toBeTruthy();
		expect(screen.getByText("http://127.0.0.1:47811")).toBeTruthy();
	});

	it("keeps the external-browser switch in the header actions", () => {
		renderHeader();
		expect(screen.getByRole("switch", { name: "settings.externalBrowser" })).toBeTruthy();
	});

	it("reports the new value when the switch is clicked", () => {
		const { onExternalBrowserChange } = renderHeader();
		screen.getByRole("switch", { name: "settings.externalBrowser" }).click();
		expect(onExternalBrowserChange).toHaveBeenCalledWith(true);
	});

	it("enables open as soon as the canvas is reachable, even before phase flips", () => {
		renderHeader({ state: { ...idle, baseUrl: "http://127.0.0.1:47811" } as never });
		expect((screen.getByRole("button", { name: "action.openBrowser" }) as HTMLButtonElement).disabled).toBe(false);
	});

	it("disables open when the canvas has no address at all", () => {
		renderHeader();
		expect((screen.getByRole("button", { name: "action.openBrowser" }) as HTMLButtonElement).disabled).toBe(true);
	});
});
