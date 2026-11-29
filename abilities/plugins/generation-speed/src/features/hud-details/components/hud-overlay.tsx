import { useTranslation } from "@astravia-org/plugin-sdk";
import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * 自带遮罩与焦点管理的弹出层。
 *
 * 两个约束决定了它的形状：
 *   · 插件卡片挂在消息列表底部的插槽里，宿主那套 Dialog 走 Radix Portal 与宿主样式变量，
 *     在这层子树里点开后什么都不显示（用户看到的就是「点详情没反应」）；
 *   · 卡片外层可能带 transform / overflow，直接写 `fixed` 会被裁成卡片大小。
 * 所以用 React 自带的 `createPortal` 挂到 document.body：不进 Radix、不依赖宿主上下文，
 * 也不会被祖先的层叠上下文裁切。样式全部来自插件自己的 Tailwind 作用域。
 */
export function HudOverlay({
	title,
	tabs,
	children,
	onClose,
	width = 680,
	height = 456,
}: {
	title: string;
	tabs?: ReactNode;
	children: ReactNode;
	onClose: () => void;
	width?: number;
	height?: number;
}) {
	const card = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKey);
		card.current?.focus();
		// 打开期间锁滚动：内容比视口高时，背后列表跟着滚会很乱。
		const previous = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			document.removeEventListener("keydown", onKey);
			document.body.style.overflow = previous;
		};
	}, [onClose]);

	const overlay = (
		<div
			role="presentation"
			className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div
				ref={card}
				role="dialog"
				aria-modal="true"
				aria-label={title}
				tabIndex={-1}
				style={{ width, maxWidth: "calc(100% - 2rem)", height }}
				className="flex max-h-[calc(100%-2rem)] flex-col gap-3 overflow-hidden rounded-2xl bg-popover p-6 text-popover-foreground shadow-2xl outline-none"
			>
				<div className="flex shrink-0 flex-col gap-2">
					<div className="flex items-center justify-between gap-3">
						<h2 className="text-[17px] leading-snug font-semibold tracking-tight">{title}</h2>
						<button
							type="button"
							onClick={onClose}
							aria-label="Close"
							className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							<span aria-hidden="true" className="icon-[solar--close-circle-linear] block size-4" />
						</button>
					</div>
					{tabs}
				</div>
				<div className="min-h-0 flex-1 overflow-hidden">{children}</div>
			</div>
		</div>
	);

	// 宿主环境挂到 body：避开祖先的 transform / overflow / 层叠上下文。
	// 测试与非 DOM 环境直接就地渲染。
	return typeof document === "undefined" ? overlay : createPortal(overlay, document.body);
}

/** 弹出层里的标签组：与宿主那颗胶囊同样的外观，但不依赖它的组件。 */
export function HudTabs<T extends string>({
	value,
	items,
	onChange,
	label,
}: {
	value: T;
	items: readonly { value: T; label: string }[];
	onChange: (value: T) => void;
	label: string;
}) {
	return (
		<div
			role="tablist"
			aria-label={label}
			className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-full bg-foreground/[0.06] p-0.5"
		>
			{items.map((item) => (
				<button
					key={item.value}
					type="button"
					role="tab"
					aria-selected={value === item.value}
					onClick={() => onChange(item.value)}
					className={`inline-flex h-7 cursor-pointer items-center rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
						value === item.value
							? "bg-foreground/[0.1] text-foreground"
							: "text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
					}`}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}

/** 弹出层里的小按钮（复制等动作）。 */
export function HudButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="inline-flex h-6 shrink-0 cursor-pointer items-center rounded-[8px] bg-muted px-2 text-xs text-foreground transition-colors hover:bg-accent"
		>
			{children}
		</button>
	);
}
