import { cn } from "@astravia-org/ui";
import type { JSX, ReactNode } from "react";

/**
 * 分区内部的次级容器。
 *
 * 外层 SectionCard 现在是 GitHub 式的「细线分区」而不是卡片，所以内层不再需要
 * 「圆角套圆角」：改用一档浅底色 + 小圆角就够了，不额外加边框。
 * 它与外层的关系是「一块内容」而不是「一张卡片」。
 */
export function InsetPanel({
  tone = "sunken",
  className,
  children,
}: {
  /** sunken 用于成组的行/日志，accent 用于需要一点强调的块。 */
  tone?: "sunken" | "accent";
  className?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div
      className={cn(
        "rounded-2xl p-3",
        tone === "accent" ? "bg-primary/[0.06]" : "bg-background/55",
        className,
      )}
    >
      {children}
    </div>
  );
}
