import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useSyncExternalStore, type JSX } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { getCanvasSettings, setExternalBrowser, subscribeCanvasSettings } from "../../../embed-settings.ts";
import { CopyButton } from "../../../shared/components/copy-button.tsx";
import { featureLabel } from "../feature-label.ts";
import { MetricPill, SectionHeading, SettingRow } from "../../../shared/components/setting-section.tsx";

/**
 * 运行（概览）。
 *
 * 版式照宿主设置页：分区标题在卡片外，卡片里只有行；行左是「标题 + 一行说明」，右是读数或动作。
 * 不再给每张卡套标题栏、不再摆六宫格指标。
 */
export function CanvasRunPanel({
	state,
	busy,
	controller,
	onGoTools,
	onGoModels,
}: {
	state: CanvasState;
	busy: boolean;
	controller: CanvasController;
	onGoTools: () => void;
	onGoModels: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const { bridge, progress, update, workflow } = state;
	const running = state.phase === "running";
	const features = state.features;
	const featureItems = Object.entries(features?.items ?? {});
	const featureOff = featureItems.filter(([, on]) => !on).length;
	const workbenchOff = features?.items.imageWorkbenchEnabled === false || features?.items.videoWorkbenchEnabled === false;
	const tools = state.tools ?? [];
	const toolGroupCount = new Set(tools.map((tool) => tool.group)).size;
	const counts = bridge.counts;
	const projection = bridge.projection;
	const origin = state.origin ?? state.baseUrl;

	const externalBrowser = useSyncExternalStore(
		subscribeCanvasSettings,
		() => getCanvasSettings().externalBrowser,
		() => false,
	);

	const blocked = projection ? projection.blocked : 0;
	/**
	 * 「需要登录」只在后端真的回了 401 时才当告警。
	 *
	 * shim 记的 session.present 只代表「它自己有没有捕获过会话」：浏览器里明明登录着，
	 * 换了端口或重启过 shim 就是 false。上一版据此无条件摆出登录提示，于是每次进页面
	 * 都被要求重新登录一次。会话状态照样在「浏览器会话」行里如实显示。
	 */
	const loginConfirmed = state.featuresError === "loginRequired";
	const attention = (loginConfirmed ? 1 : 0) + (workbenchOff ? 1 : 0) + blocked;

	return (
		<div className="flex flex-col gap-6">
			{attention > 0 ? (
				<section>
					<SectionHeading title={t("run.title")} hint={t("features.count", { enabled: featureItems.length - featureOff, total: featureItems.length })} />
					<div className="overflow-hidden rounded-xl bg-card">
						{loginConfirmed ? (
							<SettingRow title={t("login.title")} description={t("login.description")}>
								<Button size="sm" variant="primary" disabled={busy} onClick={() => void controller.openInBrowser()}>
									{t("login.action")}
								</Button>
							</SettingRow>
						) : null}
						{workbenchOff ? (
							<SettingRow title={t("features.workbenchOff")} description={t("features.settingsHint")}>
								<Button size="sm" variant="primary" disabled={busy} onClick={() => void controller.openInBrowser()}>
									{t("features.openSettings")}
								</Button>
							</SettingRow>
						) : null}
						{blocked > 0 ? (
							<SettingRow
								title={t("run.projected")}
								description={t("bridge.projected", { usable: projection?.usable ?? 0, requested: projection?.requested ?? 0, blocked, missing: projection?.missing ?? 0 })}
							>
								<MetricPill value={t("run.bridgeProjected", { usable: projection?.usable ?? 0, requested: projection?.requested ?? 0 })} tone="warning" />
								<Button size="sm" variant="outline" disabled={busy || !running} onClick={onGoModels}>
									{t("run.openCapabilities")}
								</Button>
							</SettingRow>
						) : null}
					</div>
				</section>
			) : null}

			{progress ? (
				<section>
					<SectionHeading title={t("tab.preparing")} hint={progress.stage ?? undefined} />
					<div className="overflow-hidden rounded-xl bg-card">
						<SettingRow title={progress.fileName ?? t("tab.preparing")} description={state.detail ?? undefined}>
							<MetricPill value={Math.round(progress.percent)} unit="%" />
						</SettingRow>
					</div>
				</section>
			) : null}

			<section>
				<SectionHeading title={t("run.title")} hint={t("run.subtitle")} />
				<div className="overflow-hidden rounded-xl bg-card">
					<SettingRow title={t(`status.${state.phase}`)} description={state.detail ?? undefined}>
						<Button size="sm" variant="outline" disabled={busy} onClick={() => void controller.restart()}>
							{t("action.restart")}
						</Button>
						<Button size="sm" variant="primary" disabled={!running} onClick={() => void controller.openInBrowser()}>
							{t("action.openBrowser")}
						</Button>
					</SettingRow>
					{origin ? (
						<SettingRow title={t("run.row.origin")}>
							<span className="max-w-[15rem] truncate font-mono text-[11.5px] text-muted-foreground">{origin}</span>
							<CopyButton
								text={origin}
								label={t("bar.copyAddress")}
								copiedLabel={t("bar.copied")}
								failedLabel={t("bar.copyFailed")}
								className="h-6 px-1.5 text-[11px]"
							/>
						</SettingRow>
					) : null}
					<SettingRow title={t("run.row.session")} description={t("run.session.hint")}>
						<MetricPill value={state.loginRequired ? t("run.session.missing") : t("run.session.ready")} tone={state.loginRequired ? "warning" : "success"} />
						<Button size="sm" variant="ghost" disabled={busy} onClick={() => void controller.reloadAll()}>
							{t("session.recheck")}
						</Button>
					</SettingRow>
					<SettingRow title={t("run.row.external")} description={t("run.row.externalHint")}>
						<label className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
							<input
							type="checkbox"
							role="switch"
							aria-label={t("run.row.external")}
							className="size-3.5 accent-[var(--primary)]"
							checked={externalBrowser}
							onChange={(event) => setExternalBrowser(event.target.checked)}
							/>
						</label>
					</SettingRow>
					<SettingRow title={t("run.metric.payload")}>
						<MetricPill value={state.payloadVersion ?? "—"} tone={state.payloadVersion ? "success" : "muted"} />
					</SettingRow>
					<SettingRow
						title={t("run.metric.tools")}
						description={
							tools.length
								? t("tools.count", { count: tools.length })
								: state.toolsError === "unreachable"
									? t("tools.unreachable")
									: t("tools.loading")
						}
					>
						<MetricPill value={toolGroupCount} unit={t("bridge.unitGroups")} />
						<Button size="sm" variant="ghost" onClick={onGoTools}>
							{t("run.openCapabilities")}
						</Button>
					</SettingRow>
					<SettingRow title={workflow ? t("run.workflowNoGeneration") : t("run.workflowEmpty")}>
						{workflow ? <MetricPill value={workflow.nodes} unit={t("run.catalog")} /> : <MetricPill value="—" tone="muted" />}
					</SettingRow>
				</div>
			</section>

			<section>
				<SectionHeading
					title={t("bridge.catalogTitle")}
					hint={counts ? t("bridge.catalogCounts", { image: counts.image, video: counts.video, text: counts.text }) : t("bridge.catalogEmpty")}
				/>
				<div className="overflow-hidden rounded-xl bg-card">
					<SettingRow title={t("bridge.channel.text")} description={t("run.metric.models", { count: bridge.models })}>
						<MetricPill
							value={projection ? t("run.bridgeProjected", { usable: projection.usable, requested: projection.requested }) : "—"}
							tone={projection && projection.blocked > 0 ? "warning" : "success"}
						/>
					</SettingRow>
					<SettingRow title={t("bridge.channel.media")} description={t("run.metric.media")}>
						<MetricPill value={bridge.mediaRegistered ?? 0} tone={bridge.mediaRegistered ? "success" : "muted"} />
					</SettingRow>
					<SettingRow title={t("run.catalog")} description={bridge.executorOnline ? t("bridge.online") : t("bridge.offline")}>
						<Button size="sm" variant="outline" disabled={busy || !running} onClick={() => void controller.refreshCanvasCatalog()}>
							{t("features.retry")}
						</Button>
						<Button size="sm" variant="ghost" onClick={onGoModels}>
							{t("run.openCapabilities")}
						</Button>
					</SettingRow>
				</div>
			</section>

			<section>
				<SectionHeading title={t("update.title")} hint={update?.detail ?? t("update.neverChecked")} />
				<div className="overflow-hidden rounded-xl bg-card">
					<SettingRow title={t("update.current")} description={update?.installedAt ? t("update.installedAt", { time: update.installedAt }) : undefined}>
						<MetricPill value={update?.current ?? state.payloadVersion ?? "—"} tone={update?.upgradeAvailable ? "warning" : "success"} />
					</SettingRow>
					<SettingRow title={update?.upgradeAvailable ? t("update.available", { version: update.available ?? "" }) : t("update.upToDate")}>
						<Button size="sm" variant="outline" disabled={busy || update?.checking === true || update?.bundled === true} onClick={() => void controller.checkForUpdates()}>
							{update?.checking ? t("update.checking") : t("update.check")}
						</Button>
					</SettingRow>
				</div>
			</section>

			<section>
				<SectionHeading
					title={t("features.title")}
					hint={features ? t("features.count", { enabled: featureItems.length - featureOff, total: featureItems.length }) : t("features.loading")}
				/>
				<div className="overflow-hidden rounded-xl bg-card">
					{featureItems.length ? (
						featureItems.slice(0, 6).map(([key, on]) => (
							<SettingRow key={key} title={featureLabel(t, key)}>
								<MetricPill value={on ? t("status.running") : t("features.off")} tone={on ? "success" : "muted"} />
							</SettingRow>
						))
					) : (
						<SettingRow title={t("features.unavailable")} description={t("features.loginRequired")}>
							<Button size="sm" variant="outline" onClick={onGoTools}>
								{t("features.retry")}
							</Button>
						</SettingRow>
					)}
				</div>
			</section>
		</div>
	);
}
