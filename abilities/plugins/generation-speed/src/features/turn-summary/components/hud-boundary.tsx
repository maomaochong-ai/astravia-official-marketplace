import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * 卡片自己的错误边界。
 *
 * 宿主在卡片外面也套了一层边界，但那一层「出错就返回 null」——表现正好是用户报的
 * 「回复下方什么都没有」。这里改成渲染一行可点的兜底：出问题时至少能打开详情看到
 * 诊断行，而不是整块消失、连入口都没有。
 */
export class HudBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };

	static getDerivedStateFromError(): { failed: boolean } {
		return { failed: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo): void {
		console.error("[reply-enhancement] turn card crashed", error, info.componentStack);
	}

	render(): ReactNode {
		if (!this.state.failed) return this.props.children;
		return (
			<div
				className="flex max-w-full min-w-0 items-center gap-2 px-1 py-1 text-[12px] leading-4 text-muted-foreground"
				title="reply-enhancement"
			>
				<span aria-hidden="true" className="icon-[solar--danger-triangle-linear] block size-3.5" />
				<span className="shrink-0">测量不可用</span>
			</div>
		);
	}
}
