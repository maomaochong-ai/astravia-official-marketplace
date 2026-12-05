import { useCallback, useEffect, useState, useSyncExternalStore, type JSX } from "react";
import { getCanvasSettings, setExternalBrowser, subscribeCanvasSettings } from "../../../embed-settings.ts";
import type { CanvasController } from "../../../runtime.ts";
import { CanvasBridgePanel } from "./canvas-bridge-panel.tsx";
import { CanvasCapabilitiesPanel } from "./canvas-capabilities-panel.tsx";
import { CanvasDiagnosticsPanel } from "./canvas-diagnostics-panel.tsx";
import { CanvasRunPanel } from "./canvas-run-panel.tsx";
import { CanvasTabStrip, type CanvasTab } from "./canvas-tab-strip.tsx";
import { CanvasToolbar } from "./canvas-toolbar.tsx";

/**
 * 画布工作区视图（宿主 registerWorkspaceView 贡献的整页 surface）。
 *
 * 这里只做三件事：订阅控制器状态、钉住内容级工具条、切 Tab。具体内容交给
 * 各自的 panel，避免重新长成一个什么都管的单文件。
 *
 * 版式对齐 gh-workbench：一条工具条 + 一行胶囊 Tab + 两列闭合卡片，全部使用宿主
 * 语义令牌（`bg-card` / `border-border` / `text-muted-foreground`），主题随宿主
 * `data-mode` 切换，组件里不出现任何色值。
 */
export function CanvasView({ controller }: { controller: CanvasController }): JSX.Element {
	const subscribe = useCallback(
		(onChange: () => void) => {
			const subscription = controller.subscribe(() => onChange());
			return () => subscription.dispose();
		},
		[controller],
	);
	const getSnapshot = useCallback(() => controller.getState(), [controller]);
	const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

	// 「同时在系统浏览器打开」是工具条上唯一的持久化偏好；输入栏开关读同一份设置。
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

	const busy = state.busy;

	return (
		<div className="flex h-full w-full flex-1 flex-col overflow-hidden bg-background">
			<div className="drag-region h-6 shrink-0" />

			<CanvasToolbar
				state={state}
				busy={busy}
				externalBrowser={externalBrowser}
				onExternalBrowserChange={setExternalBrowser}
				onStart={() => void controller.ensureRunning()}
				onStop={() => void controller.stop()}
				onRestart={() => void controller.restart()}
				onOpen={() => void controller.openInBrowser()}
				onGoModels={() => setTab("models")}
			/>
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
