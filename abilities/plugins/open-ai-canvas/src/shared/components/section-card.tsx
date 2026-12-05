import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

/**
 * 视图里的统一卡片容器。
 *
 * 为什么抽出来：改版前每个区块都手写一遍 `rounded-xl border … p-4`，标题的字号
 * 和间距各写各的，同一个页面里出现三种卡片。这里只固定容器与标题层级，
 * 内容仍然由调用方决定。
 *
 * 为什么没有边框：区块之间的分界改用底色（`bg-card/55` 压在主背景上）与嵌套圆角
 * （内部成组的行用 `InsetPanel`）表达。线只留给真正需要断开的地方，例如表格。
 */
export function SectionCard({
  title,
  description,
  badge,
  actions,
  className,
  children,
}: {
  title?: string;
  description?: string;
  /** 标题右侧的状态胶囊，例如「桥在线」「20 个工具」。 */
  badge?: ReactNode;
  /** 标题行右侧的操作按钮。 */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    // GitHub 侧栏读法：细线分区 + 小号标题，不做卡片。
    // 卡片会把每一块变成独立的可操作对象，列表才读成一条从上到下的操作路径。
    <section className={cn("border-t border-border/60 pt-4 first:border-t-0 first:pt-0", className)}>
      {title ? (
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12px] font-semibold tracking-tight text-foreground">{title}</h2>
          {badge}
          {actions ? <div className="ml-auto flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {description ? (
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      <div className="mt-2">{children}</div>
    </section>
  );
}
