import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, type JSX } from "react";
import type { CanvasController, CanvasState, ToolSummary } from "../../../runtime.ts";
import { CopyButton } from "../../../shared/components/copy-button.tsx";
import { PanelCard } from "../../../shared/components/panel-card.tsx";
import { StatusPill } from "../../../shared/components/status-pill.tsx";

/** 展示顺序 = 使用顺序：先找项目，再摆节点，接起来，跑生成，最后才是批量与工作区。 */
const GROUP_ORDER = ["projects", "nodes", "connections", "generation", "skills", "batch", "workspace", "other"];

/** 拼一段可直接粘给智能体的说明：比让用户自己念工具名有用得多。 */
function briefText(
	tools: ToolSummary[],
	header: string,
	describe: (tool: ToolSummary) => string,
): string {
	const lines = [header, ""];
	for (const group of GROUP_ORDER) {
		const items = tools.filter((tool) => tool.group === group);
		if (items.length === 0) continue;
		lines.push(`## ${group}`);
		for (const item of items) lines.push(`- ${item.name}: ${describe(item)}`);
		lines.push("");
	}
	return lines.join("\n").trim();
}

/**
 * 工具描述的唯一来源：英文原文由服务端下发，页面和「复制说明」必须用同一份文案，
 * 否则同一句话在界面上是中文、粘给智能体又变回英文。SDK 的 `t()` 缺键时原样返回键名。
 */
function describeTool(translate: (key: string) => string, tool: ToolSummary): string {
	const key = `tool.${tool.name}.description`;
	const translated = translate(key);
	return translated === key ? tool.description : translated;
}

function featureLabel(translate: (key: string) => string, key: string): string {
	const translated = translate(`features.name.${key}`);
	return translated === `features.name.${key}` ? key : translated;
}

/**
 * 能力页：把「画布开了哪些功能」和「智能体能拿这张画布做什么」放在一张屏幕上。
 *
 * 两件事都属于「这台画布对外提供什么」，此前分散在概览和工具两个 Tab 里：
 * 用户在概览看到「图片生成已关闭」时，往往正是因为找不到对应工具。
 */
export function CanvasCapabilitiesPanel({
	state,
	busy,
	controller,
}: {
	state: CanvasState;
	busy: boolean;
	controller: CanvasController;
}): JSX.Element {
	const { t } = useTranslation();
	const tools = state.tools;
	const failed = state.toolsError === "unreachable";
	const describe = (tool: ToolSummary): string => describeTool(t, tool);
	const featureItems = Object.entries(state.features?.items ?? {});
	const featureOff = featureItems.filter(([, on]) => !on);
	const running = state.phase === "running";

	useEffect(() => {
		void controller.loadToolCatalog();
	}, [controller, state.phase]);

	const groups = GROUP_ORDER.map((group) => ({
		group,
		items: (tools ?? []).filter((tool) => tool.group === group),
	})).filter((entry) => entry.items.length > 0);

	return (
		<div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-4 overflow-y-auto p-4 min-[1100px]:grid-cols-2">
			<PanelCard
				className="h-full"
				title={t("features.title")}
				meta={
					featureItems.length > 0
						? t("features.count", { enabled: featureItems.length - featureOff.length, total: featureItems.length })
						: undefined
				}
				actions={
					<>
						<Button
							size="xs"
							variant="ghost"
							disabled={busy || state.featuresError === "pending"}
							onClick={() => void controller.loadFeatures(true)}
						>
							{t("features.retry")}
						</Button>
						<Button
							size="xs"
							variant="ghost"
							disabled={busy}
							onClick={() => void controller.openCanvasPath(state.features?.settingsPath ?? "/admin/settings/features")}
						>
							{t("features.openSettings")}
						</Button>
					</>
				}
				footer={t("features.settingsHint")}
			>
				{state.featuresError === "pending" ? (
					<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("features.loading")}</p>
				) : state.featuresError === "loginRequired" ? (
					<p className="px-3.5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">{t("features.loginRequired")}</p>
				) : state.featuresError ? (
					<p className="px-3.5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">{t("features.unavailable")}</p>
				) : featureItems.length === 0 ? (
					<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">
						{running ? t("features.loading") : t("features.unavailable")}
					</p>
				) : (
					<>
						<ul className="divide-y divide-border">
							{featureItems.map(([key, on]) => (
								<li key={key} className="flex h-[28px] items-center gap-2 px-3.5">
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
						{state.features?.configured ? null : (
							<p className="border-t border-border px-3.5 py-2 text-[11px] text-muted-foreground">{t("features.defaults")}</p>
						)}
					</>
				)}
			</PanelCard>

			<PanelCard
				className="h-full"
				title={t("tools.title")}
				meta={tools && tools.length > 0 ? t("tools.count", { count: tools.length }) : undefined}
				actions={
					<>
						{tools && tools.length > 0 ? (
							<CopyButton
								text={() => briefText(tools, t("tools.briefHeader"), describe)}
								label={t("tools.copyBrief")}
								copiedLabel={t("action.diagnosticsCopied")}
								failedLabel={t("action.diagnosticsFailed")}
							/>
						) : null}
						{!tools && failed ? (
							<Button size="xs" variant="ghost" onClick={() => void controller.loadToolCatalog()}>
								{t("tools.retry")}
							</Button>
						) : null}
					</>
				}
				footer={t("tools.usageHint")}
			>
				{!tools && !failed ? (
					<p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("tools.loading")}</p>
				) : null}
				{failed ? (
					<p className="px-3.5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">{t("tools.unreachable")}</p>
				) : null}
				{groups.map((entry) => (
					<div key={entry.group}>
						<div className="flex h-8 items-center gap-2 border-y border-border bg-muted/40 px-3.5 text-[10.5px] text-muted-foreground">
							<span className="min-w-0 flex-1 truncate">{t(`tools.group.${entry.group}`)}</span>
							<span className="font-mono tabular-nums">{entry.items.length}</span>
						</div>
						<ul className="divide-y divide-border">
							{entry.items.map((tool) => (
								<li key={tool.name} className="px-3.5 py-2">
									<p className="truncate font-mono text-[11px] text-card-foreground">{tool.name}</p>
									<p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{describe(tool)}</p>
								</li>
							))}
						</ul>
					</div>
				))}
				{tools && tools.length > 0 ? (
					<div className="flex items-center gap-2 border-t border-border px-3.5 py-2">
						<StatusPill tone="primary">{t("tools.count", { count: tools.length })}</StatusPill>
						<span className="truncate text-[11px] text-muted-foreground">{t("tools.description")}</span>
					</div>
				) : null}
			</PanelCard>
		</div>
	);
}
