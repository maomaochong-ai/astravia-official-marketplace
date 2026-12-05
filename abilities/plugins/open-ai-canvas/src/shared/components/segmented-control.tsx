import { ButtonGroup, ButtonGroupItem, cn } from "@astravia-org/ui";
import type { ReactElement, ReactNode } from "react";

export interface SegmentOption<T extends string> {
	value: T;
	label: string;
	icon?: ReactNode;
	/** 显示在标签后的计数或短提示。 */
	hint?: string;
}

/**
 * 单选胶囊，建立在宿主 `ButtonGroup` 上。
 *
 * 与 gh-workbench 的对应组件同款：侧栏视图之间用同一套分段控件，用户在不同插件里看到
 * 的切换手势才一致（手写 pill 会让字号、圆角、选中态各偏一点）。
 */
export function SegmentedControl<T extends string>({
	options,
	value,
	onChange,
	label,
	className,
}: {
	options: readonly SegmentOption<T>[];
	value: T;
	onChange: (value: T) => void;
	label: string;
	className?: string;
}): ReactElement {
	return (
		<ButtonGroup aria-label={label} className={cn("max-w-full", className)}>
			{options.map((option) => (
				<ButtonGroupItem
					key={option.value}
					active={option.value === value}
					aria-pressed={option.value === value}
					icon={option.icon}
					label={
						<>
							{option.label}
							{option.hint ? <span className="ml-1 text-muted-foreground tabular-nums">{option.hint}</span> : null}
						</>
					}
					onClick={() => onChange(option.value)}
				/>
			))}
		</ButtonGroup>
	);
}
