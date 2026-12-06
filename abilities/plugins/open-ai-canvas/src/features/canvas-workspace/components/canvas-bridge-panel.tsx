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

/**
 * 目录表：宽容器是 4 列表格，窄容器换成两行式行（名字/状态在上，类别/模式在下）。
 *
 * 旧写法是 52+150+112 三个定宽列：定宽列不会随窗口变窄而缩小，只会互相覆盖，
 * 于是窗口一小就“线条挤在一起”。换版而不是压缩——窄的时候“列”这个形状不成立。
 */
const ROW_WIDE =
	"hidden h-9 items-center gap-3 px-3.5 @[720px]:grid @[720px]:grid-cols-[minmax(0,1fr)_52px_150px_112px]";
const ROW_NARROW = "grid gap-1 px-3.5 py-2 @[720px]:hidden";
const HEAD =
	"hidden h-8 items-center gap-3 border-b border-border bg-muted/40 px-3.5 text-[10.5px] text-muted-foreground @[720px]:grid @[720px]:grid-cols-[minmax(0,1fr)_52px_150px_112px]";

/** 目录行的状态：先用模型自己的可用性，再看它有没有声明可用的生成模式。 */
function stateOf(model: CanvasCatalogEntry): { tone: PillTone; key: string } {
	if (!model.available) return { tone: "danger", key: "bridge.state.unavailable" };
	if (model.kind === "text") return { tone: "muted", key: "bridge.state.textOnly" };
	return modesOf(model).length > 0
		? { tone: "success", key: "bridge.state.usable" }
		: { tone: "warning", key: "bridge.state.noModes" };
}

const TONE_DOT: Record<PillTone, string> = {
	success: "bg-emerald-500",
	warning: "bg-amber-500",
	danger: "bg-destructive",
	primary: "bg-primary",
	muted: "bg-muted-foreground/50",
};

const TONE_TEXT: Record<PillTone, string> = {
	success: "text-emerald-600 dark:text-emerald-400",
	warning: "text-amber-700 dark:text-amber-400",
	danger: "text-destructive",
	primary: "text-primary",
	muted: "text-muted-foreground",
};

/** 状态点 + 状态文字。宽/窄两种行共用，避免两套颜色分叉。 */
function StateCell({ state }: { state: { tone: PillTone; key: string } }): JSX.Element {
	const { t } = useTranslation();
	return (
		<span className="flex shrink-0 items-center gap-1.5">
			<span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[state.tone])} />
			<span className={cn("text-[10.5px] whitespace-nowrap", TONE_TEXT[state.tone])}>{t(state.key)}</span>
		</span>
	);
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
			<div className="grid min-h-0 grid-cols-1 items-start gap-4 @[900px]:grid-cols-[minmax(0,1fr)_340px]">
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
					<div role="row" className={HEAD}>
						<span role="columnheader">{t("bridge.table.model")}</span>
						<span role="columnheader">{t("bridge.table.kind")}</span>
						<span role="columnheader">{t("bridge.table.modes")}</span>
						<span role="columnheader">{t("bridge.table.state")}</span>
					</div>
					{catalog && catalog.length > 0 ? (
						<ul className="divide-y divide-border">
							{catalog.map((model) => {
								const rowState = stateOf(model);
								const modes = modesOf(model);
								return (
									<li key={model.id} className="border-b border-border last:border-b-0">
										{/* 宽容器：4 列表格 */}
										<div role="row" className={ROW_WIDE}>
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
											<StateCell state={rowState} />
										</div>

										{/* 窄容器：名字 + 状态一行，类别与模式一行 */}
										<div className={ROW_NARROW}>
											<div className="flex items-center gap-2">
												<span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-card-foreground">{model.name}</span>
												<StateCell state={rowState} />
											</div>
											<p className="truncate text-[10.5px] text-muted-foreground">
												{t(`bridge.kind.${model.kind}`)}
												{modes.length > 0 ? ` · ${modes.join(" · ")}` : ""}
											</p>
										</div>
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
