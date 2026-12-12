/**
 * 模型桥面板的两条契约。
 *
 * ① 两个方向的按钮各接各的动作。上一版「文本通道」那张卡的按钮挂的是媒体 Provider 注册，
 *    点下去登记的是画布模型，宿主文本模型一条都没进画布——「双向同步异常」就是这么来的。
 * ② 同步结果（`bridge.noticeKey` / `detail`）必须在界面上有落点。控制器把它写进状态之后
 *    没有任何组件渲染，用户只能看到读数不动，看不到原因。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@astravia-org/plugin-sdk", () => ({
	useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

vi.mock("@astravia-org/ui", () => ({
	cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" "),
	Button: ({ children, ...props }: Record<string, unknown>) => (
		<button type="button" {...props}>
			{children as never}
		</button>
	),
}));

const { CanvasBridgePanel } = await import("../features/canvas-workspace/components/canvas-bridge-panel");

function mount(overrides: Record<string, unknown> = {}) {
	const controller = {
		connectHostModelsToCanvas: vi.fn(async () => undefined),
		connectCanvasMediaToHost: vi.fn(async () => undefined),
		disconnectCanvasMediaFromHost: vi.fn(async () => undefined),
		refreshCanvasCatalog: vi.fn(async () => undefined),
	};
	const state = {
		phase: "running",
		bridge: { executorOnline: true, models: 3, ...(overrides.bridge as object | undefined) },
	};
	render(<CanvasBridgePanel state={state as never} busy={false} controller={controller as never} />);
	return { controller };
}

afterEach(cleanup);

describe("bridge panel", () => {
	it("wires each direction to its own action", () => {
		const { controller } = mount();
		screen.getByRole("button", { name: "action.bridgeModels" }).click();
		screen.getByRole("button", { name: "bridge.mediaRow.doConnect" }).click();
		expect(controller.connectHostModelsToCanvas).toHaveBeenCalledTimes(1);
		expect(controller.connectCanvasMediaToHost).toHaveBeenCalledTimes(1);
	});

	it("reads the media state back from the host instead of trusting what it sent", () => {
		mount({ bridge: { mediaRegistered: 8, hostVerified: false, hostModels: 0 } });
		// 插件发了 8 条，宿主列表里没有 → 必须显示「宿主未确认」，不能显示「已接入 8」
		expect(screen.getByText("bridge.mediaRow.unverified")).toBeTruthy();
	});

	it("shows the host-confirmed count when the host lists the provider", () => {
		mount({ bridge: { mediaRegistered: 8, hostVerified: true, hostModels: 6 } });
		expect(screen.getByText("6")).toBeTruthy();
		expect(screen.getByText("bridge.mediaRow.unitModels")).toBeTruthy();
	});

	it("renders the last sync outcome", () => {
		mount({ bridge: { noticeKey: "bridge.autoSynced", detail: "12/12 host→canvas · 8 canvas→host" } });
		expect(screen.getByText("bridge.notice.title")).toBeTruthy();
		expect(screen.getByText("bridge.autoSynced")).toBeTruthy();
		expect(screen.getByText("12/12 host→canvas · 8 canvas→host")).toBeTruthy();
	});

	it("hides the notice block when nothing has been synced yet", () => {
		mount();
		expect(screen.queryByText("bridge.notice.title")).toBeNull();
	});
});
