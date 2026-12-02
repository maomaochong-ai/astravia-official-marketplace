import type { SpeedSample } from "../../turn-summary/hooks/use-speed-history";

const WIDTH = 320;
/** 横轴固定窗口：只画最近这么久，新点从右端进入而不是把整条曲线压扁。 */
const HISTORY_WINDOW_MS = 30_000;

/**
 * 实时速度走势，固定高度：数据不足时显示占位文字，不改变占位尺寸。
 * 对话框挂在 body 上，插件的作用域样式管不到，所以颜色与尺寸写在属性和内联样式里。
 */
export function SpeedSparkline({
	samples,
	label,
	emptyText,
	height,
}: {
	samples: readonly SpeedSample[];
	label: string;
	emptyText: string;
	height: number;
}) {
	if (samples.length < 2) {
		return (
			<div
				className="flex items-center justify-center rounded-xl bg-muted/50 text-xs text-muted-foreground"
				style={{ height }}
			>
				{emptyText}
			</div>
		);
	}

	// 纵轴上限只向上抬，不回落：否则新数据一多，已画出的历史点会跟着被压扁，
	// 看到的不是「走势」而是整条曲线在跳。
	const max = Math.max(...samples.map((sample) => sample.value), 1);
	// 横轴用固定窗口（最近 HISTORY_WINDOW_MS），而不是从首点伸缩：
	// 时间跨度一直在变，固定像素宽度才会让新点从左到右稳稳推进。
	const last = samples[samples.length - 1].at;
	const windowStart = Math.max(samples[0].at, last - HISTORY_WINDOW_MS);
	const span = Math.max(last - windowStart, 1);
	const points = samples
		.filter((sample) => sample.at >= windowStart)
		.map((sample) => {
			const x = ((sample.at - windowStart) / span) * WIDTH;
			const y = height - 4 - (sample.value / max) * (height - 8);
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		});
	const line = points.join(" ");
	const area = `0,${height} ${line} ${WIDTH},${height}`;

	return (
		<svg
			role="img"
			aria-label={label}
			viewBox={`0 0 ${WIDTH} ${height}`}
			preserveAspectRatio="none"
			width="100%"
			height={height}
			style={{ display: "block", color: "#0ea5e9" }}
		>
			<polygon points={area} fill="currentColor" fillOpacity={0.12} />
			<polyline
				points={line}
				fill="none"
				stroke="currentColor"
				strokeWidth={1.5}
				strokeLinejoin="round"
				strokeLinecap="round"
				vectorEffect="non-scaling-stroke"
			/>
		</svg>
	);
}
