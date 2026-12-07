import {
	type SpeedSample,
	SPEED_HISTORY_WINDOW_MS,
} from "../../turn-summary/hooks/use-speed-history";

const WIDTH = 320;
/** 横轴窗口上限：与采样侧共用同一个时长（`use-speed-history` 的真源）。 */
const HISTORY_WINDOW_MS = SPEED_HISTORY_WINDOW_MS;
/** 只有一个采样点时也要有一个非零跨度，否则除零。 */
const MIN_SPAN_MS = 1_000;
/** 少于两个点画不出线，按空态处理。 */
const MIN_POINTS = 2;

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
	if (samples.length < MIN_POINTS) {
		return (
			<div
				className="flex items-center justify-center rounded-xl bg-muted/50 text-xs text-muted-foreground"
				style={{ height }}
			>
				{emptyText}
			</div>
		);
	}

	// 横轴跟随实际观测跨度（上限 30 秒）：采样是零星到达的，硬套一个固定窗口会让
	// 曲线只占右侧一小段，左边空出一大片。
	const first = samples[0].at;
	const last = samples[samples.length - 1].at;
	const observedSpan = last - first;
	const span = Math.max(Math.min(observedSpan, HISTORY_WINDOW_MS), MIN_SPAN_MS);
	const windowStart = last - span;

	const inWindow = samples.filter((sample) => sample.at >= windowStart);
	if (inWindow.length < MIN_POINTS) {
		return (
			<div
				className="flex items-center justify-center rounded-xl bg-muted/50 text-xs text-muted-foreground"
				style={{ height }}
			>
				{emptyText}
			</div>
		);
	}

	// 纵轴上限取「本窗口内最大值」并不低于 10 tok/s：
	// 全部点都很小（窗口里几乎没新 token）时，至少给 10 一个参照标尺，
	// 否则曲线会贴在底边、看起来像没有数据。
	const max = Math.max(...inWindow.map((sample) => sample.value), 10);
	const xOf = (at: number): number => ((at - windowStart) / span) * WIDTH;
	const yOf = (value: number): number => height - 4 - (value / max) * (height - 8);

	const points = inWindow.map((sample) => ({ x: xOf(sample.at), y: yOf(sample.value) }));
	const line = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
	/**
	 * 填充区的左右两个角必须落在**首尾采样点**上，不能直接用 `0` / `WIDTH`。
	 * 采样是零星到达的（工具执行期间没有任何点），首点常常在画布中段；把左角钉在 x=0
	 * 会凭空画出一条从底边升到首点的斜边——那条边没有描边，看起来就是「边框线断了」，
	 * 中间还多出一大块并不存在的面积。
	 */
	const head = points[0];
	const tail = points[points.length - 1];
	const area = `${head.x.toFixed(1)},${height} ${line} ${tail.x.toFixed(1)},${height}`;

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
