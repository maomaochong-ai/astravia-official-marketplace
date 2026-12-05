import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { MetricGrid } from "../../../shared/components/metric-grid.tsx";
import { MetricRow } from "../../../shared/components/metric-row.tsx";
import { PanelCard } from "../../../shared/components/panel-card.tsx";
import { ProgressMeter } from "../../../shared/components/progress-meter.tsx";
import { StatusPill } from "../../../shared/components/status-pill.tsx";
import { formatBytes, formatEta, formatRegisteredMedia, formatWhen } from "../format.ts";
import { ToolGroupRows } from "./tool-group-rows.tsx";

/** 开关名缺翻译时退回原始键，界面宁可显示 `fooEnabled` 也不留空白。 */
function featureLabel(translate: (key: string) => string, key: string): string {
	const translated = translate(`features.name.${key}`);
	return translated === `features.name.${key}` ? key : translated;
}


/**
 * 运行页：只回答「现在能不能用、桥通到哪、上次改了什么、版本旧不旧」。
 *
 * 两列卡片，四边闭合；数据全部来自控制器状态，没有写死的示例值。
 */
export function CanvasRunPanel({
	state,
	busy,
	controller,
	onGoTools,
}: {
	state: CanvasState;
	busy: boolean;
	controller: CanvasController;
	onGoTools: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const { bridge, progress, update, workflow } = state;
	const running = state.phase === "running";
	const features = state.features;
	const featureItems = Object.entries(features?.items ?? {});
	const featureOff = featureItems.filter(([, on]) => !on).length;
	const workbenchOff =
		features?.items.imageWorkbenchEnabled === false || features?.items.videoWorkbenchEnabled === false;
	const tools = state.tools ?? [];
	const toolGroupCount = new Set(tools.map((tool) => tool.group)).size;
	const counts = bridge.counts;
	const mediaRegistered = bridge.mediaRegistered;
	const eta = progress ? formatEta(progress.etaSeconds) : undefined;

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
			{state.loginRequired ? (
				<div className="flex shrink-0 items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5">
					<span
						aria-hidden
						className="icon-[solar--shield-warning-linear] mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
					/>
					<div className="min-w-0 flex-1">
						<p className="text-[12px] font-medium text-foreground">{t("login.title")}</p>
						<p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{t("login.description")}</p>
					</div>
					<Button size="xs" variant="outline" disabled={busy} onClick={() => void controller.openInBrowser()}>
						{t("login.action")}
					</Button>
				</div>
			) : null}

			{progress ? (
				<PanelCard
					title={t("progress.title")}
					meta={progress.stage}
					actions={
						<StatusPill tone="warning">
							{progress.percent > 0 ? `${Math.round(progress.percent)}%` : t("progress.indeterminate")}
						</StatusPill>
					}
					footer={
						<span className="flex flex-wrap gap-x-3 font-mono text-[10.5px]">
							{progress.totalBytes > 0 ? (
								<span>
									{t("progress.bytes", {
										done: formatBytes(progress.receivedBytes),
										total: formatBytes(progress.totalBytes),
									})}
								</span>
							) : null}
							{progress.speed > 0 ? <span>{t("progress.speed", { speed: formatBytes(progress.speed) })}</span> : null}
							{eta ? <span>{t("progress.eta", { eta })}</span> : null}
							{progress.fileName ? <span className="truncate">{progress.fileName}</span> : null}
						</span>
					}
				>
					<div className="px-3.5 py-3">
						<ProgressMeter percent={progress.percent} />
					</div>
				</PanelCard>
			) : null}

			<div className="grid grid-cols-1 items-start gap-4 min-[1100px]:grid-cols-[minmax(0,1fr)_360px]">
				<div className="flex flex-col gap-4">
					<PanelCard title={t("run.title")} meta={t("run.subtitle")}>
						<MetricGrid
							items={[
								{ label: t("run.metric.payload"), value: state.payloadVersion ?? "—" },
								{ label: t("run.metric.models"), value: String(bridge.models) },
								{
									label: t("run.metric.media"),
									value: formatRegisteredMedia(mediaRegistered),
									note: counts ? t("bridge.catalogCounts", { image: counts.image, video: counts.video, text: counts.text }) : undefined,
								},
								{
									label: t("run.metric.tools"),
									value: String(tools.length),
									note: t("run.metric.groups", { count: toolGroupCount }),
								},
							]}
						/>
						<div className="divide-y divide-border border-t border-border">
							<MetricRow label={t("run.row.origin")} value={state.origin ?? state.baseUrl ?? "—"} mono />
							<MetricRow
								label={t("run.row.upstream")}
								value={state.canvasVersion ?? state.canvasCommit?.slice(0, 12) ?? "—"}
								mono
								hint={update?.installedAt ? formatWhen(update.installedAt) : undefined}
							/>
							<MetricRow
								label={t("run.row.session")}
								value={t(state.loginRequired ? "run.session.missing" : "run.session.ready")}
								tone={state.loginRequired ? "warning" : "success"}
							/>
						</div>
					</PanelCard>

					<PanelCard
						title={t("bridge.title")}
						actions={
							<>
								<StatusPill
									tone={bridge.executorOnline ? "success" : "muted"}
									dot={bridge.executorOnline ? "bg-emerald-500" : "bg-muted-foreground"}
								>
									{t(bridge.executorOnline ? "bridge.online" : "bridge.offline")}
								</StatusPill>
								{/* 不用 !running 置灰：能不能打开是就绪判定的事，而能打开的画布必然能同步；
								    真没跑时先拉起来再同步，比把按钮变灰更有用。 */}
								<Button
									size="xs"
									variant="ghost"
									disabled={bridge.busy}
									onClick={() => {
										void (async () => {
											if (state.phase !== "running") await controller.ensureRunning();
											await controller.resyncModels();
										})();
									}}
								>
									{t("overview.syncResync")}
								</Button>
							</>
						}
						footer={t("overview.syncHint")}
					>
						<div className="grid grid-cols-2 divide-x divide-border">
							<div>
								<p className="px-3.5 pt-2.5 pb-1 text-[11px] text-muted-foreground">{t("run.bridgeToCanvas")}</p>
								<div className="divide-y divide-border">
									<MetricRow
										label={t("run.textModels")}
										value={String(bridge.models)}
										tone={bridge.models > 0 ? "success" : "muted"}
									/>
									<MetricRow
										label={t("run.projected")}
										value={
											bridge.projection
												? t("run.bridgeProjected", {
														usable: bridge.projection.usable,
														requested: bridge.projection.requested,
													})
												: t("overview.syncPending")
										}
										tone={bridge.projection ? "success" : "muted"}
									/>
								</div>
							</div>
							<div>
								<p className="px-3.5 pt-2.5 pb-1 text-[11px] text-muted-foreground">{t("run.bridgeToHost")}</p>
								<div className="divide-y divide-border">
									<MetricRow
										label={t("run.registered")}
										value={
											typeof mediaRegistered === "number"
												? t("run.bridgeRegistered", { count: mediaRegistered })
												: t("overview.syncPending")
										}
										tone={typeof mediaRegistered === "number" ? "success" : "muted"}
									/>
									<MetricRow
										label={t("run.catalog")}
										value={counts ? `${counts.image} / ${counts.video} / ${counts.text}` : "—"}
										mono
										tone="muted"
									/>
								</div>
							</div>
						</div>
					</PanelCard>

					<PanelCard
						title={t("workflow.title")}
						meta={workflow ? t("workflow.replay") : undefined}
						actions={
							workflow ? (
								<StatusPill tone="muted">
									{t("workflow.summary", {
										nodes: workflow.nodes,
										edges: workflow.edges,
										revision: workflow.revision,
									})}
								</StatusPill>
							) : null
						}
					>
						{workflow ? (
							<div className="divide-y divide-border">
								<MetricRow label={t("workflow.canvas")} value={workflow.canvasId} mono />
								<MetricRow
									label={t("workflow.generation")}
									value={
										workflow.generationCount > 0
											? t("workflow.generations", { count: workflow.generationCount })
											: t("run.workflowNoGeneration")
									}
									tone="muted"
									hint={workflow.at > 0 ? formatWhen(new Date(workflow.at).toISOString()) : undefined}
								/>
							</div>
						) : (
							<p className="px-3.5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">{t("run.workflowEmpty")}</p>
						)}
					</PanelCard>
				</div>

				<div className="flex flex-col gap-4">
					<PanelCard
						title={t("features.title")}
						meta={
							featureItems.length > 0
								? t("features.count", { enabled: featureItems.length - featureOff, total: featureItems.length })
								: undefined
						}
						actions={
							<Button size="xs" variant="ghost" onClick={onGoTools}>
								{t("run.openCapabilities")}
							</Button>
						}
						footer={workbenchOff ? t("features.workbenchOff") : t("features.description")}
					>
						{state.featuresError === "pending" ? (
							<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("features.loading")}</p>
						) : state.featuresError === "loginRequired" ? (
							<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("features.loginRequired")}</p>
						) : state.featuresError ? (
							<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("features.unavailable")}</p>
						) : featureItems.length === 0 ? (
							<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">
								{running ? t("features.loading") : t("features.unavailable")}
							</p>
						) : (
							<ul className="divide-y divide-border">
								{featureItems.slice(0, 8).map(([key, on]) => (
									<li key={key} className="flex h-[26px] items-center gap-2 px-3.5">
										<span
											className={`min-w-0 flex-1 truncate text-[12px] ${on ? "text-card-foreground" : "text-muted-foreground"}`}
										>
											{featureLabel(t, key)}
										</span>
										{on ? (
											<span aria-hidden className="size-1.5 rounded-full bg-emerald-500" />
										) : (
											<span className="text-[10.5px] text-amber-700 dark:text-amber-400">{t("features.off")}</span>
										)}
									</li>
								))}
							</ul>
						)}
					</PanelCard>

					<PanelCard
						title={t("update.title")}
						meta={update?.current ?? state.payloadVersion}
						actions={
							<Button
								size="xs"
								variant="ghost"
								disabled={busy || !running || update?.checking || update?.upgrading}
								onClick={() => void controller.checkForUpdates()}
							>
								{update?.checking ? t("update.checking") : t("update.check")}
							</Button>
						}
						footer={
							update?.bundled
								? t("update.bundled")
								: update?.upgradeAvailable
									? t("update.available", { version: update.available ?? "" })
									: update?.checkedAt
										? t("update.upToDate")
										: t("update.neverChecked")
						}
					>
						<div className="divide-y divide-border">
							<MetricRow label={t("update.current")} value={update?.current ?? state.payloadVersion ?? "—"} mono />
							<MetricRow
								label={t("update.upstreamTag")}
								value={update?.upstreamCurrent ?? state.canvasVersion ?? "—"}
								mono
								tone="muted"
							/>
							<MetricRow
								label={t("diag.commit")}
								value={state.canvasCommit ? state.canvasCommit.slice(0, 12) : "—"}
								mono
								tone="muted"
							/>
						</div>
						{update?.upgradeAvailable ? (
							<div className="border-t border-border px-3.5 py-2">
								<Button
									size="sm"
									variant="primary"
									disabled={busy || !running || update.upgrading}
									onClick={() => void controller.upgradeRuntime()}
								>
									{update.upgrading ? t("update.upgrading") : t("update.upgrade")}
								</Button>
							</div>
						) : null}
					</PanelCard>

					<PanelCard
						title={t("tools.title")}
						meta={tools.length > 0 ? t("tools.count", { count: tools.length }) : undefined}
						actions={
							<Button size="xs" variant="ghost" onClick={onGoTools}>
								{t("run.openCapabilities")}
							</Button>
						}
						footer={t("tools.usageHint")}
					>
						<ToolGroupRows state={state} onGoTools={onGoTools} />
					</PanelCard>
				</div>
			</div>
		</div>
	);
}
