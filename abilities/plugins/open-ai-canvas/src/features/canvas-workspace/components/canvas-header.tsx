import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button, Switch } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasState } from "../../../runtime.ts";
import { CopyButton } from "../../../shared/components/copy-button.tsx";
import { StatusPill } from "../../../shared/components/status-pill.tsx";
import { PHASE_DOT, PHASE_TONE } from "../format.ts";

/**
 * 工作区视图的页头内容：搬进宿主那条标题栏（`setWorkspaceViewHeader`）。
 *
 * 为什么不再画自己的顶栏：宿主在工作区视图路由上本来就会渲染一条窗口顶部栏，
 * 缺省写应用名。插件再加一条，用户看到的是「两条叠在一起」，而且自己那条的
 * 下边框永远对不齐窗口右缘——它比内容区窄。把内容搬进宿主栏之后，标题由宿主收掉
 * （hideTitle），这里只放状态与动作。
 */
/**
 * 页头只读这几个字段：把它写成窄类型，调用方就不能把整个 state 当 props 传进来——
 * 那会让任何字段变化都导致宿主页头重挂（准备阶段每秒一次。见 canvas-view 的说明）。
 */
export type CanvasHeaderState = Pick<CanvasState, "phase" | "origin" | "baseUrl" | "payloadVersion" | "busy">;

export function CanvasHeaderLeft({ state }: { state: CanvasHeaderState }): JSX.Element {
	const { t } = useTranslation();
	const origin = state.origin ?? state.baseUrl;
	return (
		<div className="flex min-w-0 items-center gap-2">
			<StatusPill tone={PHASE_TONE[state.phase]} dot={PHASE_DOT[state.phase]}>
				{t(`status.${state.phase}`)}
			</StatusPill>
			{state.payloadVersion ? (
				<StatusPill tone="muted">{t("run.payloadTag", { version: state.payloadVersion })}</StatusPill>
			) : null}
			{origin ? (
				<span className="flex min-w-0 items-center gap-0.5">
					<span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">{origin}</span>
					<CopyButton
						text={origin}
						label={t("bar.copyAddress")}
						copiedLabel={t("bar.copied")}
						failedLabel={t("bar.copyFailed")}
						className="h-6 shrink-0 px-1.5 text-[11px]"
					/>
				</span>
			) : null}
		</div>
	);
}

export function CanvasHeaderActions({
	state,
	busy,
	externalBrowser,
	onExternalBrowserChange,
	onRestart,
	onStop,
	onOpen,
	onGoModels,
}: {
  state: CanvasHeaderState;
	busy: boolean;
	externalBrowser: boolean;
	onExternalBrowserChange: (enabled: boolean) => void;
	onRestart: () => void;
	onStop: () => void;
	onOpen: () => void;
	onGoModels: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const running = state.phase === "running";
	const reachable = running || Boolean(state.origin ?? state.baseUrl);

	return (
		<div className="flex items-center gap-1.5">
			<label className="mr-1 hidden items-center gap-1.5 text-[11px] text-muted-foreground xl:flex">
				<Switch
					size="sm"
					checked={externalBrowser}
					onCheckedChange={onExternalBrowserChange}
					aria-label={t("settings.externalBrowser")}
				/>
				{t("settings.externalBrowser")}
			</label>
			<Button size="sm" variant="ghost" disabled={busy} onClick={onGoModels}>
				{t("action.bridgeModels")}
			</Button>
			<Button size="sm" variant="primary" disabled={busy || !reachable} onClick={onOpen}>
				{t("action.openBrowser")}
			</Button>
			<Button
				size="icon-sm"
				variant="ghost"
				aria-label={t("action.restart")}
				title={t("action.restart")}
				disabled={busy}
				onClick={onRestart}
			>
				<span aria-hidden className="icon-[solar--restart-circle-linear] size-4" />
			</Button>
			<Button
				size="icon-sm"
				variant="ghost"
				aria-label={t("action.stop")}
				title={t("action.stop")}
				disabled={busy}
				onClick={onStop}
			>
				<span aria-hidden className="icon-[solar--power-linear] size-4" />
			</Button>
		</div>
	);
}
