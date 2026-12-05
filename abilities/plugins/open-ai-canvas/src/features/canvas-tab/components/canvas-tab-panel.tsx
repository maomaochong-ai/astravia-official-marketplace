import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useCallback, useSyncExternalStore, type JSX } from "react";
import type { CanvasController } from "../../../runtime.ts";

/**
 * 活动面板里的画布。
 *
 * 画布本身是一个本地 web 应用（受管服务在随机端口上跑），所以这里就是它的窗口：
 * 服务没起来时先给一个「启动」按钮（顺手把服务拉起来），起来之后嵌 iframe。
 * 不在 tab 里塞控制台——控制台在侧栏视图那边，两者职责不重叠。
 */
export function CanvasTabPanel({ controller }: { controller: CanvasController }): JSX.Element {
	const { t } = useTranslation();
	const subscribe = useCallback(
		(onChange: () => void) => {
			const subscription = controller.subscribe(() => onChange());
			return () => subscription.dispose();
		},
		[controller],
	);
	const getSnapshot = useCallback(() => controller.getState(), [controller]);
	const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

	const baseUrl = state.phase === "running" ? controller.getBaseUrl() : undefined;

	if (!baseUrl) {
		return (
			<div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
				<p className="text-[13px] text-muted-foreground">{t("tab.notRunning")}</p>
				<Button size="sm" disabled={state.busy} onClick={() => void controller.ensureRunning()}>
					{t("tab.start")}
				</Button>
			</div>
		);
	}

	return (
		<div className="flex h-full min-h-0 flex-col">
			<div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-2">
				<span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{baseUrl}</span>
				<Button variant="ghost" size="sm" onClick={() => void controller.openInBrowser()}>
					{t("tab.openInBrowser")}
				</Button>
			</div>
			<iframe
				title="Open AI Canvas"
				src={baseUrl}
				className="min-h-0 w-full flex-1 border-0 bg-background"
				// 画布要读写自己的 localStorage / 剪贴板；不给 allow-same-origin 会变成不透明源，
				// 前端路由与本地存储全部失效。父页面是 astravia-plugin://，跨源隔离仍然成立。
				sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
			/>
		</div>
	);
}
