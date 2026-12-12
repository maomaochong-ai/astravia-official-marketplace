import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { MetricPill, SectionHeading, SettingRow } from "../../../shared/components/setting-section.tsx";

/**
 * 模型桥。
 *
 * 与概览页同一版式：分区标题在卡片外，卡片里只有行。两个方向各一张卡，行左写「是什么 + 一句
 * 约束」，行右给读数或动作；不再有表头、指标网格与卡内标题栏。
 *
 * 两个方向的按钮**各接各的动作**：上一版文本通道那张卡的「接通模型」挂的是媒体 Provider 注册，
 * 点下去登记的是画布模型，宿主模型一条都没进画布——这就是「双向同步异常」的直接来源。
 * 卡片顶部另有一行「同步结果」，`bridge.noticeKey` / `detail` 以前只写进状态、界面上没有任何
 * 地方渲染，用户只能看到读数不动，看不到原因。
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
	const counts = bridge.counts;
	const projection = bridge.projection;
	const registered = bridge.mediaRegistered;
	/**
	 * 「已接入」以宿主读回为准，不是以发出去的条数为准。
	 *
	 * 三种情况要分得清：宿主确认了（hostVerified true）、插件发了但宿主列表里没有
	 * （false，权限被撤或 id 冲突）、还没读（undefined，未接入过）。
	 */
	const hostVerified = bridge.hostVerified;
	const hostState =
		hostVerified === true
			? { value: bridge.hostModels ?? registered ?? 0, unit: t("bridge.mediaRow.unitModels"), tone: "success" as const }
			: hostVerified === false
				? { value: t("bridge.mediaRow.unverified"), unit: undefined, tone: "warning" as const }
				: registered !== undefined
					? { value: t("bridge.mediaRow.unverified"), unit: undefined, tone: "warning" as const }
					: { value: t("bridge.mediaRow.idle"), unit: undefined, tone: "muted" as const };
	const hostHint = hostVerified === true ? t("bridge.hostConfirmed", { count: bridge.hostModels ?? 0 }) : t("bridge.mediaIdle");

	return (
		<div className="flex flex-col gap-6">
			{bridge.noticeKey || bridge.detail ? (
				<section>
					<SectionHeading title={t("bridge.notice.title")} hint={bridge.busy ? t("bridge.notice.running") : undefined} />
					<div className="overflow-hidden rounded-xl bg-card">
						<SettingRow
							title={bridge.noticeKey ? t(bridge.noticeKey) : t("bridge.notice.idle")}
							description={bridge.detail ?? undefined}
						/>
					</div>
				</section>
			) : null}

			<section>
				<SectionHeading title={t("bridge.channel.text")} hint={bridge.executorOnline ? t("bridge.online") : t("bridge.offline")} />
				<div className="overflow-hidden rounded-xl bg-card">
					<SettingRow title={t("bridge.metric.title")} description={t("bridge.description")}>
						<MetricPill value={projection?.usable ?? 0} unit={`/ ${projection?.requested ?? 0}`} tone={projection && projection.blocked > 0 ? "warning" : "success"} />
					</SettingRow>
					<SettingRow title={t("bridge.metric.blocked")} description={t("bridge.caveat")}>
						<MetricPill value={projection?.blocked ?? 0} tone={projection && projection.blocked > 0 ? "warning" : "muted"} />
					</SettingRow>
					<SettingRow title={t("bridge.metric.missing")}>
						<MetricPill value={projection?.missing ?? 0} tone="muted" />
					</SettingRow>
					<SettingRow title={t("bridge.connectHost")} description={t("bridge.projectionScope")}>
						<Button size="sm" variant="primary" disabled={busy || !running || bridge.busy} onClick={() => void controller.connectHostModelsToCanvas()}>
							{t("action.bridgeModels")}
						</Button>
					</SettingRow>
				</div>
			</section>

<section>
	<SectionHeading title={t("bridge.channel.media")} hint={hostHint} />
	<div className="overflow-hidden rounded-xl bg-card">
		<SettingRow title={t("bridge.mediaRow.state")} description={t("bridge.mediaRow.stateHint")}>
			<MetricPill value={hostState.value} unit={hostState.unit} tone={hostState.tone} />
		</SettingRow>
		<SettingRow title={t("bridge.mediaRow.kinds")} description={registered === undefined ? t("bridge.mediaIdle") : t("bridge.mediaRegisteredModels", { count: registered })}>
			<MetricPill value={counts ? counts.image : 0} unit={t("bridge.kind.image")} tone={counts && counts.image > 0 ? "success" : "muted"} />
			<MetricPill value={counts ? counts.video : 0} unit={t("bridge.kind.video")} tone={counts && counts.video > 0 ? "success" : "muted"} />
		</SettingRow>
		<SettingRow title={t("bridge.mediaRow.connect")} description={t("bridge.limitNoHostMedia")}>
			<Button size="sm" variant="primary" disabled={busy || !running || bridge.busy} onClick={() => void controller.connectCanvasMediaToHost()}>
				{hostVerified ? t("bridge.mediaRow.reconnect") : t("bridge.mediaRow.doConnect")}
			</Button>
			<Button size="sm" variant="destructive" disabled={busy || hostVerified === undefined} onClick={() => void controller.disconnectCanvasMediaFromHost()}>
				{t("bridge.disconnectMedia")}
			</Button>
		</SettingRow>
		<SettingRow
			title={t("bridge.catalogTitle")}
			description={counts ? t("bridge.catalogCounts", { image: counts.image, video: counts.video, text: counts.text }) : t("bridge.catalogEmpty")}
		>
			<Button size="sm" variant="outline" disabled={busy || !running || bridge.busy} onClick={() => void controller.refreshCanvasCatalog()}>
				{t("bridge.refreshCatalog")}
			</Button>
		</SettingRow>
		<SettingRow title={t("bridge.limitNoReference")} description={t("bridge.caveat")}>
			<MetricPill value={t("bridge.kind.image")} unit={`+ ${t("bridge.kind.video")}`} tone="muted" />
		</SettingRow>
	</div>
</section>

			{!running ? <p className="m-0 px-0.5 text-[11px] text-muted-foreground">{t("models.needsRunning")}</p> : null}
		</div>
	);
}
