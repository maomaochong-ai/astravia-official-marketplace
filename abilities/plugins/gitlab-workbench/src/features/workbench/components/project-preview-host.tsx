import { useTranslation } from "@astravia-org/plugin-sdk";
import { useEffect, useState } from "react";
import { type MergeRequestRow, fetchMergeRequest } from "../../../domain/merge-requests";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useStoreState } from "../../../shared/state/use-store-state";
import { MergeRequestDetailPane, type PendingWrite } from "./merge-request-detail-pane";

/**
 * 合并请求预览浮层。
 *
 * 活动栏与收件箱都在面板矩形内，按规范不能自己 portal 到 body；所以真正的浮层由 global slot
 * 承载：它们只往 store 里写一个「要看哪一条」，这里负责把完整界面（改动、流水线、评论）画出来。
 */
export function ProjectPreviewHost({ deps }: { deps: WorkbenchDeps }) {
    const { t } = useTranslation();
    const state = useStoreState(deps.store);
    const preview = state.preview;
    const [mr, setMr] = useState<MergeRequestRow | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [pending, setPending] = useState<PendingWrite | null>(null);

    useEffect(() => {
        if (!preview) {
            setMr(null);
            setError(null);
            return;
        }
        let live = true;
        setError(null);
        void fetchMergeRequest(deps.client, preview.host, preview.project, preview.iid)
            .then((row) => {
                if (live) setMr(row);
            })
            .catch((reason: unknown) => {
                if (live) setError(reason);
            });
        return () => {
            live = false;
        };
    }, [deps.client, preview]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") deps.store.openPreview(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [deps.store]);

    if (!preview) return null;
    const title = `${preview.project}!${preview.iid}`;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={() => deps.store.openPreview(null)}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={t("preview.title", { item: title })}
                onMouseDown={(event) => event.stopPropagation()}
                className="flex h-[min(86vh,860px)] w-[min(1080px,calc(100vw-3rem))] flex-col overflow-hidden rounded-2xl border border-border/60 bg-popover text-popover-foreground shadow-2xl"
            >
                {error ? (
                    <div className="p-6 text-[12px] text-destructive">{error instanceof Error ? error.message : String(error)}</div>
                ) : mr ? (
                    <MergeRequestDetailPane
                        deps={deps}
                        host={preview.host}
                        project={preview.project}
                        mr={mr}
                        onWrite={setPending}
                        onClose={() => deps.store.openPreview(null)}
                    />
                ) : (
                    <div className="p-6 text-[12px] text-muted-foreground">{t("preview.loading")}</div>
                )}
            </div>
            {pending ? (
                <PluginDialog title={t("preview.actions")} onClose={() => setPending(null)}>
                    <p className="m-0 text-[12px] text-muted-foreground">{t("preview.confirmInWorkbench")}</p>
                </PluginDialog>
            ) : null}
        </div>
    );
}
