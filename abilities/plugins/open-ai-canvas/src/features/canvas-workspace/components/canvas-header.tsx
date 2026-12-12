import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import type { JSX } from "react";
import type { CanvasState } from "../../../runtime.ts";
import { StatusPill } from "../../../shared/components/status-pill.tsx";
import { PHASE_DOT, PHASE_TONE } from "../format.ts";

/**
 * 工作区视图的页头内容（搬进宿主那条标题栏）。
 *
 * 刻意只留两样：**状态**与**在浏览器打开**。地址、载荷版本、重启、停止、切到模型页这些
 * 都在概览/诊断/模型桥里有各自的行——页头再来一份，同一条信息在一屏里出现三次，而且
 * 页头每轮都要重挂，塞得越多越容易抖。
 */
export type CanvasHeaderState = Pick<CanvasState, "phase" | "origin" | "baseUrl" | "busy">;

export function CanvasHeaderLeft({ state }: { state: CanvasHeaderState }): JSX.Element {
	const { t } = useTranslation();
	return (
		<div className="flex min-w-0 items-center gap-2">
			<StatusPill tone={PHASE_TONE[state.phase]} dot={PHASE_DOT[state.phase]}>
				{t(`status.${state.phase}`)}
			</StatusPill>
		</div>
	);
}

export function CanvasHeaderActions({
	state,
	busy,
	onOpen,
}: {
	state: CanvasHeaderState;
	busy: boolean;
	onOpen: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const reachable = state.phase === "running" || Boolean(state.origin ?? state.baseUrl);
	return (
		<Button size="sm" variant="primary" disabled={busy || !reachable} onClick={onOpen}>
			{t("action.openBrowser")}
		</Button>
	);
}
