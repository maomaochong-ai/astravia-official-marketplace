import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { JSX } from "react";
import { useState } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { CopyButton } from "../../../shared/components/copy-button.tsx";
import { MetricRow } from "../../../shared/components/metric-row.tsx";
import { PanelCard } from "../../../shared/components/panel-card.tsx";
import { StatusPill } from "../../../shared/components/status-pill.tsx";
import { PHASE_TONE } from "../format.ts";

/**
 * 诊断页。阅读顺序就是排查顺序：结论横幅 → 环境账本 → 维护动作 → 日志。
 *
 * 这些字段以前散在状态卡和日志里，用户报障时只能截图。现在每一行都能单独复制，
 * 同时提供一个「整段复制」的纯文本版本；日志单独一张卡片吃满剩余高度。
 */
export function CanvasDiagnosticsPanel({
	state,
	busy,
	controller,
}: {
	state: CanvasState;
	busy: boolean;
	controller: CanvasController;
}): JSX.Element {
	const { t } = useTranslation();
	const [hint, setHint] = useState<string | null>(null);

	const diagnosticsText = [
		`phase: ${state.phase}`,
		`message: ${state.messageKey ?? ""}`,
		`detail: ${state.detail ?? ""}`,
		`origin: ${state.origin ?? ""}`,
		`platform: ${state.platform ?? ""}`,
		`supported: ${(state.supportedPlatforms ?? []).join(",")}`,
		`upstream: ${state.canvasVersion ?? ""}`,
		`commit: ${state.canvasCommit ?? ""}`,
		`payload: ${state.payloadVersion ?? ""}`,
		`loginRequired: ${String(state.loginRequired)}`,
		`bridge: online=${String(state.bridge.executorOnline)} models=${state.bridge.models}`,
		`tools: ${state.tools?.length ?? 0}`,
		"log:",
		state.log ?? "(empty)",
	].join("\n");

	const failed = state.phase === "error";
	const loginRequired = state.loginRequired === true;
	const reason = state.messageKey ? t(state.messageKey) : undefined;

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4">
			{failed || loginRequired ? (
				<div
					className={`flex shrink-0 items-start gap-2.5 rounded-lg border px-3.5 py-2.5 ${
						failed ? "border-destructive/40 bg-destructive/10" : "border-amber-500/40 bg-amber-500/10"
					}`}
				>
					<span
						aria-hidden
						className={`mt-0.5 size-3.5 shrink-0 ${
							failed
								? "icon-[solar--danger-triangle-linear] text-destructive"
								: "icon-[solar--shield-warning-linear] text-amber-600 dark:text-amber-400"
						}`}
					/>
					<div className="min-w-0 flex-1">
						<p className="text-[12px] font-medium text-foreground">
							{t(failed ? "next.error.title" : "login.title")}
						</p>
						<p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
							{failed ? (reason ?? t("next.error.body")) : t("login.description")}
						</p>
						{state.detail ? (
							<p className="mt-1 font-mono text-[10.5px] break-all text-muted-foreground/80">{state.detail}</p>
						) : null}
					</div>
					<div className="flex shrink-0 items-center gap-1.5">
						<CopyButton
							text={() => diagnosticsText}
							label={t("action.copyDiagnostics")}
							copiedLabel={t("action.diagnosticsCopied")}
							failedLabel={t("action.diagnosticsFailed")}
						/>
						<Button size="xs" variant="primary" disabled={busy} onClick={() => void controller.restart()}>
							{t("action.restart")}
						</Button>
					</div>
				</div>
			) : null}

			<div className="grid shrink-0 grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-2">
				<PanelCard
					title={t("diag.title")}
					meta={t("diag.description")}
					actions={
						<>
							<StatusPill tone={PHASE_TONE[state.phase]}>{t(`status.${state.phase}`)}</StatusPill>
							<CopyButton
								text={() => diagnosticsText}
								label={t("action.copyDiagnostics")}
								copiedLabel={t("action.diagnosticsCopied")}
								failedLabel={t("action.diagnosticsFailed")}
							/>
						</>
					}
				>
					<div className="divide-y divide-border">
						<MetricRow label={t("diag.address")} value={state.origin ?? state.baseUrl ?? "—"} mono />
						<MetricRow label={t("diag.platform")} value={state.platform ?? "—"} mono />
						{state.supportedPlatforms?.length ? (
							<MetricRow label={t("diag.platforms")} value={state.supportedPlatforms.join(" / ")} mono />
						) : null}
						<MetricRow label={t("diag.upstream")} value={state.canvasVersion ?? "—"} mono />
						<MetricRow label={t("diag.commit")} value={state.canvasCommit?.slice(0, 12) ?? "—"} mono />
						<MetricRow label={t("diag.payload")} value={state.payloadVersion ?? "—"} mono />
						<MetricRow
							label={t("diag.session")}
							value={t(state.loginRequired ? "diag.sessionMissing" : "diag.sessionReady")}
							tone={state.loginRequired ? "warning" : "success"}
						/>
						<MetricRow
							label={t("diag.bridge")}
							value={`${t(state.bridge.executorOnline ? "bridge.online" : "bridge.offline")} · ${t("bridge.modelCount", { count: state.bridge.models })}`}
							tone={state.bridge.executorOnline ? "success" : "muted"}
						/>
						<MetricRow label={t("diag.tools")} value={state.tools ? String(state.tools.length) : "—"} mono />
					</div>
				</PanelCard>

				<PanelCard title={t("diag.actionsTitle")} meta={t("diag.actionsDescription")}>
					<div className="flex flex-wrap items-center gap-1.5 px-3.5 py-3">
						<Button size="sm" variant="outline" disabled={busy} onClick={() => void controller.restart()}>
							{t("action.restart")}
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={async () => {
								const result = await controller.clearPayloadResidue();
								if (!result) {
									setHint(t("action.residueFailed"));
									return;
								}
								setHint(
									result.removed > 0
										? t("action.residueCleared", {
												count: result.removed,
												mb: (result.freedBytes / 1048576).toFixed(1),
											})
										: t("action.residueNone"),
								);
							}}
						>
							{t("action.clearResidue")}
						</Button>
						{loginRequired ? (
							<Button size="sm" variant="outline" disabled={busy} onClick={() => void controller.openInBrowser()}>
								{t("login.action")}
							</Button>
						) : null}
						{hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
					</div>
					<p className="border-t border-border px-3.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
						{t("action.clearResidueHint")}
					</p>
				</PanelCard>
			</div>

			<PanelCard
				className="min-h-0 flex-1"
				title={t("log.title")}
				meta={state.log ? t("log.expand") : undefined}
				bodyClassName="min-h-0 overflow-hidden bg-background"
				footer={t("tips.dataDir")}
			>
				{state.log ? (
					<pre className="h-full overflow-auto whitespace-pre-wrap break-words px-3.5 py-2.5 font-mono text-[10.5px] leading-[1.55] text-card-foreground/90">
						{state.log}
					</pre>
				) : (
					<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("diag.logEmpty")}</p>
				)}
			</PanelCard>
		</div>
	);
}
