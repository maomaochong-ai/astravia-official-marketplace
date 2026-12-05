import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button, Switch } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasState } from "../../../runtime.ts";
import { CopyButton } from "../../../shared/components/copy-button.tsx";
import { StatusPill } from "../../../shared/components/status-pill.tsx";
import { PHASE_DOT, PHASE_TONE } from "../format.ts";

/**
 * 内容级工具条。
 *
 * 宿主自己画窗口标题栏，所以这里只承担四件事：是谁、跑没跑、地址在哪、下一个
 * 动作是什么。四个动作里只有一个填充色（打开画布），其余都是描边 / 幽灵按钮，
 * 与 gh-workbench 的按钮层级一致。
 *
 * 「同时在系统浏览器打开」开关留在这条工具条里（不另起一行）：它修饰的是
 * 「打开」这个动作本身。`canvas-toolbar.test` 钉住它必须落在 `[data-canvas-toolbar]` 内。
 */
export function CanvasToolbar({
	state,
	busy,
	externalBrowser,
	onExternalBrowserChange,
	onRestart,
	onStop,
	onStart,
	onOpen,
	onGoModels,
}: {
	state: CanvasState;
	busy: boolean;
	externalBrowser: boolean;
	onExternalBrowserChange: (enabled: boolean) => void;
	onRestart: () => void;
	onStop: () => void;
	onStart: () => void;
	onOpen: () => void;
	onGoModels: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const running = state.phase === "running";
	const origin = state.origin ?? state.baseUrl;

	return (
		<div
			data-canvas-toolbar
			className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2"
		>
			<span className="text-[13px] font-semibold text-foreground">{t("view.label")}</span>
			{state.payloadVersion ? (
				<StatusPill tone="muted">{t("run.payloadTag", { version: state.payloadVersion })}</StatusPill>
			) : null}
			<StatusPill tone={PHASE_TONE[state.phase]} dot={PHASE_DOT[state.phase]}>
				{t(`status.${state.phase}`)}
			</StatusPill>

			{origin ? (
				<span className="ml-1 flex min-w-0 items-center gap-0.5">
					<span className="truncate font-mono text-[11px] text-muted-foreground">{origin}</span>
					<CopyButton
						text={origin}
						label={t("bar.copyAddress")}
						copiedLabel={t("bar.copied")}
						failedLabel={t("bar.copyFailed")}
						className="h-6 shrink-0 px-1.5 text-[11px]"
					/>
				</span>
			) : null}

			<div className="ml-auto flex flex-wrap items-center gap-1.5">
				<label className="mr-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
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
				<Button size="sm" variant="primary" disabled={busy} onClick={running ? onOpen : onStart}>
					{running ? t("action.openBrowser") : t("action.start")}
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
		</div>
	);
}
