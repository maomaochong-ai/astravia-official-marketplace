import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button, Switch, cn } from "@astravia-org/ui";
import { useState, type JSX } from "react";
import type { CanvasController, CanvasState } from "../../../runtime.ts";
import { ContentColumn } from "../../../shared/components/content-column.tsx";
import { CopyButton } from "../../../shared/components/copy-button.tsx";

const PHASE_TONE: Record<CanvasState["phase"], { dot: string; text: string }> = {
  idle: { dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
  installing: { dot: "bg-primary animate-pulse", text: "text-primary" },
  starting: { dot: "bg-primary animate-pulse", text: "text-primary" },
  running: { dot: "bg-emerald-500", text: "text-emerald-600" },
  stopping: { dot: "bg-muted-foreground/50 animate-pulse", text: "text-muted-foreground" },
  error: { dot: "bg-destructive", text: "text-destructive" },
};

/**
 * 顶部常驻状态条。
 *
 * 为什么钉在顶上：改版前「在跑没有」只写在第一张卡里，往下滚到模型桥或日志就看不见了，
 * 而这个页面每个按钮的含义都依赖那个状态。状态和主操作必须一直在视野里。
 */
export function CanvasStatusBar({
  state,
  busy,
  onStart,
  onStop,
  onRestart,
  onOpen,
  controller,
  externalBrowser,
  onExternalBrowserChange,
}: {
  state: CanvasState;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onOpen: () => void;
  /** 「清理」需要控制器：清残留是它的能力，不属于单个按钮的状态。 */
  controller: CanvasController;
  /** 打开画布时是否同时推到系统浏览器。侧栏是它唯一的写入方。 */
  externalBrowser: boolean;
  onExternalBrowserChange: (enabled: boolean) => void;
}): JSX.Element {
  const { t } = useTranslation();
  // 清理结果需要当场反馈：它是破坏性动作，不能静默。
  const [hint, setHint] = useState<string | null>(null);
  const tone = PHASE_TONE[state.phase];
  const running = state.phase === "running";
  const working =
    state.phase === "installing" || state.phase === "starting" || state.phase === "stopping";
  // 地址优先用 shim 自述的固定 origin（ADR-0010），退回宿主端口。
  const address = state.origin ?? state.baseUrl;

  return (
    // 固定的是外层，卡片自己带圆角与底色；不加 border-b，改用渐变遮盖滚动内容。
    <div className="sticky top-0 z-10 bg-gradient-to-b from-background via-background/92 to-transparent pb-2">
      <ContentColumn>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-card/70 px-4 py-2.5 backdrop-blur">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", tone.dot)} aria-hidden />
				<span className={cn("text-[13px] font-medium", tone.text)}>
					{t(`status.${state.phase}`)}
					{/* 准备期间把百分比贴在状态后面：单独一句「启动中…」看不出还在不在跑。 */}
					{(state.progress?.percent ?? 0) > 0 && state.phase !== "running"
						? ` ${Math.min(100, Math.round(state.progress?.percent ?? 0))}%`
						: null}
				</span>
        {state.messageKey ? (
          <span className="truncate text-[11px] text-destructive/80">{t(state.messageKey)}</span>
        ) : null}
        {address ? (
          <code className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">{address}</code>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {/* 打开方式与地址同排：它只影响「打开」，不属于任何一个 Tab 的内容。 */}
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Switch
              size="sm"
              checked={externalBrowser}
              onCheckedChange={onExternalBrowserChange}
              aria-label={t("settings.externalBrowser")}
            />
            {t("settings.externalBrowser")}
          </label>
			{running ? (
				<>
					<Button size="sm" disabled={busy} onClick={onOpen}>
						{t("action.openBrowser")}
					</Button>
					<Button size="sm" variant="secondary" disabled={busy} onClick={onRestart}>
						{t("action.restart")}
					</Button>
				</>
			) : (
				<Button size="sm" disabled={busy || working} onClick={onStart}>
					{working ? t(`status.${state.phase}`) : t("action.start")}
				</Button>
			)}
			{/* 「停止」与「清理」不看当前阶段：下载中、解包中、跑起来之后都可能需要停手，
			    把按钮藏在所谓「合适」的阶段后面只会让人在卡住时找不到出口。 */}
			<Button size="sm" variant="secondary" disabled={busy} onClick={onStop}>
				{t("action.stop")}
			</Button>
			<Button
				size="sm"
				variant="ghost"
				disabled={busy}
				title={t("action.clearResidueHint")}
				onClick={async () => {
					const result = await controller.clearPayloadResidue();
					if (!result) {
						setHint(t("action.residueFailed"));
						return;
					}
					setHint(
						result.removed > 0
							? t("action.residueCleared", { count: result.removed, mb: (result.freedBytes / 1048576).toFixed(1) })
							: t("action.residueNone"),
					);
				}}
			>
				{t("action.clearResidue")}
			</Button>
          {address ? (
            <CopyButton
              text={address}
              label={t("bar.copyAddress")}
              copiedLabel={t("bar.copied")}
              failedLabel={t("bar.copyFailed")}
              className="h-7"
            />
          ) : null}
        </div>
        </div>
      </ContentColumn>
    </div>
  );
}
