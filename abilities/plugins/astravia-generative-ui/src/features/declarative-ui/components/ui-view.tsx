import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import type { UiDocument } from "../../../domain/ui-schema";
import { EnlargeButton } from "../../view-shell/components/enlarge-button";
import { EnlargedViewDialog } from "../../view-shell/components/enlarged-view-dialog";
import type { ViewEnv } from "../view-env";
import { BlockView } from "./block-view";

/**
 * 声明式视图。
 *
 * `surface`：
 * - `inline` —— 嵌在对话里，宽度受宿主消息列（约 768px）约束，所以只做「塞得下」的排版；
 * - `enlarged` —— 在放大查看的弹层里，拿到接近桌面的宽度，同一个 document 再渲染一遍。
 *
 * 两层都用 `@container`：块组件按实际可用宽度排版，而不是按视口宽度——对话列窄、弹层宽，
 * 用视口断点会让整条会话在同一个宽度下被切成两种排版。
 */
export function UiView({
    document,
    env,
    surface = "inline",
}: {
    document: UiDocument;
    env: ViewEnv;
    surface?: "inline" | "enlarged";
}) {
    const { t } = useTranslation();
    const [enlarged, setEnlarged] = useState(false);
    const inline = surface === "inline";
    const heading = document.title ?? t("view.untitled");

    return (
        <div
            className={
                inline
                    ? `relative my-2 w-full min-w-0 @container ${document.width === "wide" ? "max-w-5xl" : "max-w-3xl"}`
                    : "w-full min-w-0 @container"
            }
        >
            {document.title || document.description ? (
                <header className="mb-5 pr-9">
                    {document.title ? <h3 className="text-base font-semibold tracking-tight text-foreground">{document.title}</h3> : null}
                    {document.description ? <p className="mt-1 text-[13px] text-muted-foreground">{document.description}</p> : null}
                </header>
            ) : null}
            {inline ? (
                <div className="absolute top-0 right-0">
                    <EnlargeButton onExpand={() => setEnlarged(true)} label={t("view.expand")} />
                </div>
            ) : null}
            <div className={inline ? "flex flex-col gap-5" : "flex h-full flex-col gap-5 overflow-y-auto overscroll-contain pr-1"}>
                {document.blocks.map((block, index) => (
                    <BlockView key={index} block={block} path={String(index)} env={env} />
                ))}
            </div>
            {inline && enlarged ? (
                <EnlargedViewDialog title={heading} onClose={() => setEnlarged(false)}>
                    <UiView document={document} env={env} surface="enlarged" />
                </EnlargedViewDialog>
            ) : null}
        </div>
    );
}
