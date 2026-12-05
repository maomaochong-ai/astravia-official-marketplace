import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button, cn } from "@astravia-org/ui";
import { useEffect, type JSX } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { MetricGrid } from "../../../shared/components/metric-grid.tsx";
import { MetricRow } from "../../../shared/components/metric-row.tsx";
import { PanelCard } from "../../../shared/components/panel-card.tsx";
import { StatusPill, type PillTone } from "../../../shared/components/status-pill.tsx";
import type { CanvasCatalogEntry } from "../canvas-media-provider.ts";
import { modesOf } from "../canvas-media-provider.ts";

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_52px_150px_112px] items-center gap-3 px-3.5";

/** 目录行的状态：先用模型自己的可用性，再看它有没有声明可用的生成模式。 */
function stateOf(model: CanvasCatalogEntry): { tone: PillTone; key: string } {
	if (!model.available) return { tone: "danger", key: "bridge.state.unavailable" };
	if (model.kind === "text") return { tone: "muted", key: "bridge.state.textOnly" };
	return modesOf(model).length > 0
		? { tone: "success", key: "bridge.state.usable" }
		: { tone: "warning", key: "bridge.state.noModes" };
}

/**
 * 模型桥页。
 *
 * 这一屏回答一个问题：画布里那些模型，哪些真的能用、哪些已经进了宿主。
 * 目录是数据，所以它是一张表——表头加行，行与行之间是卡片内部的横线，
 * 表格两端由卡片边框闭合，不会出现「表格结束了线还差一截」。
 */
export function CanvasBridgePanel({
	state,
	busy,
	controller,
}: {
	state: CanvasState;
	busy: boolean;
	controller: CanvasController;
}): JSX.Element {
	const { t } = useTranslation();
	const { bridge } = state;
	const running = state.phase === "running";
	const catalog = bridge.catalog;
	const counts = bridge.counts;
	const projection = bridge.projection;
	const registered = bridge.mediaRegistered;

	// 目录是只读的：进这一屏自己读一次，用户不该为了「看一眼有哪些模型」先点刷新。
	useEffect(() => {
		if (!running || bridge.busy || counts) return;
		void controller.refreshCanvasCatalog();
	}, [controller, running, bridge.busy, counts]);

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4">
			{/* 左表决定高度；右列 items-stretch + 最后一张卡 flex-1，底边与表格对齐。 */}
			<div className="grid min-h-0 grid-cols-1 items-stretch gap-4 min-[1100px]:grid-cols-[minmax(0,1fr)_360px]">
				<PanelCard
					title={t("bridge.catalogTitle")}
					meta={
						counts
							? t("bridge.catalogCounts", { image: counts.image, video: counts.video, text: counts.text })
							: undefined
					}
					actions={
						<>
							<StatusPill
								tone={bridge.executorOnline ? "success" : "muted"}
								dot={bridge.executorOnline ? "bg-emerald-500" : "bg-muted-foreground"}
							>
								{t(bridge.executorOnline ? "bridge.online" : "bridge.offline")}
							</StatusPill>
							<Button
								size="xs"
								variant="ghost"
								disabled={busy || !running || bridge.busy}
								onClick={() => void controller.refreshCanvasCatalog()}
							>
								{t("bridge.refreshCatalog")}
							</Button>
						</>
					}
					footer={t("models.direction2Body")}
				>
					<div
						className={cn(
							COLUMNS,
							"h-8 border-b border-border bg-muted/40 text-[10.5px] text-muted-foreground",
						)}
					>
						<span>{t("bridge.table.model")}</span>
						<span>{t("bridge.table.kind")}</span>
						<span>{t("bridge.table.modes")}</span>
						<span>{t("bridge.table.state")}</span>
					</div>
					{catalog && catalog.length > 0 ? (
						<ul className="divide-y divide-border">
							{catalog.map((model) => {
								const rowState = stateOf(model);
								const modes = modesOf(model);
								return (
									<li key={model.id} className={cn(COLUMNS, "h-[36px]")}>
										<span className="truncate font-mono text-[11.5px] text-card-foreground" title={model.description || model.name}>
											{model.name}
										</span>
										<span className="text-[10.5px] text-muted-foreground">{t(`bridge.kind.${model.kind}`)}</span>
										<span
											className={cn(
												"truncate text-[11px]",
												modes.length > 0 ? "text-card-foreground" : "text-muted-foreground",
											)}
										>
											{modes.length > 0 ? modes.join(" · ") : "—"}
										</span>
										<span className="flex items-center gap-1.5">
											<span
												aria-hidden
												className={cn(
													"size-1.5 shrink-0 rounded-full",
													rowState.tone === "success"
														? "bg-emerald-500"
														: rowState.tone === "warning"
															? "bg-amber-500"
															: rowState.tone === "danger"
																? "bg-destructive"
																: "bg-muted-foreground/50",
												)}
											/>
											<span
												className={cn(
													"text-[10.5px]",
													rowState.tone === "success"
														? "text-emerald-600 dark:text-emerald-400"
														: rowState.tone === "warning"
															? "text-amber-700 dark:text-amber-400"
															: rowState.tone === "danger"
																? "text-destructive"
																: "text-muted-foreground",
												)}
											>
												{t(rowState.key)}
											</span>
										</span>
									</li>
								);
							})}
						</ul>
					) : (
						<p className="px-3.5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
							{running ? (bridge.busy ? t("bridge.catalogLoading") : t("bridge.catalogEmpty")) : t("models.needsRunning")}
						</p>
					)}
				</PanelCard>

				<div className="flex h-full flex-col gap-4">
					<PanelCard title={t("bridge.metric.title")} meta={t("run.bridgeToCanvas")}>
						<MetricGrid
							items={[
								{ label: t("bridge.metric.requested"), value: String(projection?.requested ?? 0) },
								{ label: t("bridge.metric.usable"), value: String(projection?.usable ?? 0) },
								{ label: t("bridge.metric.blocked"), value: String(projection?.blocked ?? 0) },
								{ label: t("bridge.metric.missing"), value: String(projection?.missing ?? 0) },
							]}
						/>
						<div className="divide-y divide-border border-t border-border">
							<MetricRow
								label={t("run.registered")}
								value={
									typeof registered === "number"
										? t("bridge.mediaRegisteredModels", { count: registered })
										: t("bridge.mediaIdle")
								}
								tone={typeof registered === "number" ? "success" : "muted"}
							/>
							<MetricRow
								label={t("run.projected")}
								value={
									projection
										? t("bridge.projected", {
												usable: projection.usable,
												requested: projection.requested,
												blocked: projection.blocked,
												missing: projection.missing,
											})
										: t("bridge.projectionIdle")
								}
								tone="muted"
							/>
						</div>
					</PanelCard>

					<PanelCard
						title={t("bridge.registerTitle")}
						meta={t("bridge.mediaScope")}
						footer={t("bridge.projectionScope")}
					>
						<div className="flex flex-wrap items-center gap-1.5 px-3.5 py-3">
							{/* 目录为空时也允许点：会自动重读一次目录，而不是让按钮永久变灰。 */}
							<Button
								size="sm"
								variant="primary"
								disabled={bridge.busy}
								onClick={() => {
									void (async () => {
										if (state.phase !== "running") await controller.ensureRunning();
										if (!counts) await controller.refreshCanvasCatalog();
										await controller.connectCanvasMediaToHost();
									})();
								}}
							>
								{registered === undefined ? t("bridge.connectMedia") : t("bridge.reconnectMedia")}
							</Button>
							<Button
								size="sm"
								variant="ghost"
								disabled={registered === undefined}
								onClick={() => void controller.disconnectCanvasMediaFromHost()}
							>
								{t("bridge.disconnectMedia")}
							</Button>
						</div>
					</PanelCard>

					<PanelCard className="flex-1" title={t("bridge.boundaries")}>
						<ul className="divide-y divide-border">
							{[
								{ icon: "icon-[solar--key-minimalistic-square-linear]", body: t("bridge.projectionScope") },
								{ icon: "icon-[solar--cpu-bolt-linear]", body: t("bridge.mediaScope") },
								{ icon: "icon-[solar--gallery-wide-linear]", body: t("bridge.limitNoReference") },
							].map((item) => (
								<li key={item.icon} className="flex gap-2.5 px-3.5 py-2.5">
									<span aria-hidden className={cn(item.icon, "mt-0.5 size-3.5 shrink-0 text-muted-foreground")} />
									<p className="text-[11px] leading-relaxed text-muted-foreground">{item.body}</p>
								</li>
							))}
						</ul>
					</PanelCard>
				</div>
			</div>
		</div>
	);
}
