import { useCallback, useEffect, useState, useSyncExternalStore, type JSX, type ReactNode } from "react";
import { getCanvasSettings, setExternalBrowser, subscribeCanvasSettings } from "../../../embed-settings.ts";
import type { CanvasController } from "../../../runtime.ts";
import { CanvasBridgePanel } from "./canvas-bridge-panel.tsx";
import { CanvasCapabilitiesPanel } from "./canvas-capabilities-panel.tsx";
import { CanvasDiagnosticsPanel } from "./canvas-diagnostics-panel.tsx";
import { CanvasHeaderActions, CanvasHeaderLeft } from "./canvas-header.tsx";
import { CanvasRunPanel } from "./canvas-run-panel.tsx";
import { CanvasTabStrip, type CanvasTab } from "./canvas-tab-strip.tsx";

export interface WorkspaceHeader {
	hideTitle?: boolean;
	left?: ReactNode;
	right?: ReactNode;
}

/**
 * 画布工作区视图（宿主 registerWorkspaceView 贡献的整页 surface）。
 *
 * 页头交给宿主那条标题栏（`setWorkspaceViewHeader` + `hideTitle`），不再自绘顶栏：
 * 两条顶栏叠在一起是上一版最明显的观感问题，而且自绘那条的边框永远比窗口窄。
 *
 * 就绪后主动补齐三份读数（功能开关 / 工具目录 / 模型目录）。上一版把它们留到
 * 「用户点进对应 Tab」才拉，于是运行页长期显示 0 与「加载中」——那不是数据缺失，
 * 是没去取。
 */
export function CanvasView({
	controller,
	setHeader,
}: {
	controller: CanvasController;
	setHeader: (header: WorkspaceHeader | null) => void;
}): JSX.Element {
	const subscribe = useCallback(
		(onChange: () => void) => {
			const subscription = controller.subscribe(() => onChange());
			return () => subscription.dispose();
		},
		[controller],
	);
	const getSnapshot = useCallback(() => controller.getState(), [controller]);
	const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

	// 「同时在系统浏览器打开」是页头动作区里唯一的持久化偏好；输入栏开关读同一份设置。
	const subscribeSettings = useCallback((onChange: () => void) => subscribeCanvasSettings(onChange), []);
	const externalBrowser = useSyncExternalStore(
		subscribeSettings,
		() => getCanvasSettings().externalBrowser,
		() => false,
	);

	const [tab, setTab] = useState<CanvasTab>("overview");

	// 补一次拉取，但不与渲染同相：同步触发的状态广播会让宿主在同一轮里再次入口。
	useEffect(() => {
		const timer = setTimeout(() => {
			void controller.ensureLoaded();
		}, 0);
		return () => clearTimeout(timer);
	}, [controller]);

	// 准备期间按秒自拉进度：宿主下载时不推 statusChange，只靠事件会让面板停在
	// 「进行中」而看不到百分比。就绪后自动停。
	useEffect(() => {
		if (state.phase === "running") return undefined;
		const timer = setInterval(() => void controller.refreshProgress(), 1000);
		return () => clearInterval(timer);
	}, [state.phase, controller]);

	// 三份读数各自幂等：重复调用只会命中控制器里的守卫，不会发重复请求。
	// 之所以放在视图层而不是面板里：用户可能从任何一屏进来，而运行页要用到全部三份。
	useEffect(() => {
		void controller.loadFeatures();
		void controller.loadToolCatalog();
		if (state.phase === "running") void controller.refreshCanvasCatalog();
	}, [controller, state.phase]);

	// 页头每次状态变化重挂一次内容：宿主只持有节点，不会自己订阅控制器。
	useEffect(() => {
		setHeader({
			hideTitle: true,
			left: <CanvasHeaderLeft state={state} />,
			right: (
				<CanvasHeaderActions
					state={state}
					busy={state.busy}
					externalBrowser={externalBrowser}
					onExternalBrowserChange={setExternalBrowser}
					onRestart={() => void controller.restart()}
					onStop={() => void controller.stop()}
					onOpen={() => void controller.openInBrowser()}
					onGoModels={() => setTab("models")}
				/>
			),
		});
	}, [controller, state, externalBrowser, setHeader]);

	useEffect(() => () => setHeader(null), [setHeader]);

	const busy = state.busy;

	return (
		<div className="@container flex h-full w-full flex-1 flex-col overflow-hidden bg-background">
			<CanvasTabStrip active={tab} onChange={setTab} />

			<div className="flex min-h-0 flex-1 flex-col">
				{tab === "overview" ? (
					<CanvasRunPanel state={state} busy={busy} controller={controller} onGoTools={() => setTab("tools")} />
				) : null}
				{tab === "models" ? <CanvasBridgePanel state={state} busy={busy} controller={controller} /> : null}
				{tab === "tools" ? <CanvasCapabilitiesPanel state={state} busy={busy} controller={controller} /> : null}
				{tab === "diagnostics" ? <CanvasDiagnosticsPanel state={state} busy={busy} controller={controller} /> : null}
			</div>
		</div>
	);
}
