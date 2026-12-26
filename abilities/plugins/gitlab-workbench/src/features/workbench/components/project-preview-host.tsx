import { useTranslation } from "@astravia-org/plugin-sdk";
import { Button } from "@astravia-org/ui";
import { useEffect, useState } from "react";
import { fetchIssue } from "../../../domain/issues";
import { fetchMergeRequest } from "../../../domain/merge-requests";
import { itemFromIssue, itemFromMr, type WorkItem } from "../../../domain/work-item";
import type { MergeRequestRow } from "../../../domain/merge-requests";
import { PluginDialog } from "../../../shared/components/plugin-dialog";
import { ItemKindIcon } from "../../../shared/components/item-kind-icon";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { useStoreState } from "../../../shared/state/use-store-state";

/**
 * 预览浮层。
 *
 * 面板矩形内不能 portal 到 body，所以真正的浮层由 global slot 承载：调用方只写「要看哪一条」，
 * 这里把它取成一行并画出与 GitHub 插件同形的预览卡（标题 / 元信息 / 两个动作）。
 */
export function ProjectPreviewHost({ deps }: { deps: WorkbenchDeps }) {
    const { t } = useTranslation();
    const state = useStoreState(deps.store);
    const preview = state.preview;
    const [item, setItem] = useState<WorkItem | null>(null);
    const [error, setError] = useState<unknown>(null);

    useEffect(() => {
        if (!preview) {
            setItem(null);
            setError(null);
            return;
        }
        let live = true;
        setItem(null);
        setError(null);
        const work =
            preview.kind === "issue"
                ? fetchIssue(deps.client, preview.host, preview.project, preview.iid).then((row) =>
                      itemFromIssue(preview.host, preview.project, {
                          iid: preview.iid,
                          title: row.title ?? "",
                          state: row.state === "closed" ? "closed" : "opened",
                          labels: row.labels ?? [],
                          web_url: row.webUrl,
                          updated_at: row.updatedAt,
                          author: row.author ? { username: row.author } : undefined,
                          assignees: [],
                      }),
                  )
                : fetchMergeRequest(deps.client, preview.host, preview.project, preview.iid).then((row: MergeRequestRow) => itemFromMr(preview.host, preview.project, row));
        void work
            .then((next) => {
                if (live) setItem(next);
            })
            .catch((reason: unknown) => {
                if (live) setError(reason);
            });
        return () => {
            live = false;
        };
    }, [deps.client, preview]);

    if (!preview) return null;

    return (
        <PluginDialog title={t(preview.kind === "issue" ? "preview.title.issue" : "preview.title.mr")} onClose={() => deps.store.openPreview(null)} footer={
            <>
                <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                        deps.store.openProject(`${preview.host}:${preview.project}`);
                        deps.openWorkbench();
                        deps.store.openPreview(null);
                    }}
                >
                    {t("preview.openInWorkbench")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => deps.store.openPreview(null)}>
                    {t("common.close")}
                </Button>
            </>
        }>
            {error ? <p role="alert" className="m-0 rounded-xl bg-destructive/10 px-3 py-2 text-[12px] leading-5 text-destructive">{error instanceof Error ? error.message : String(error)}</p> : null}
            {item ? (
                <div className="glw-root flex items-start gap-3 rounded-2xl bg-muted/35 p-3.5">
                    <span className="pt-0.5">
                        <ItemKindIcon kind={item.kind} state={item.state} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="m-0 text-[14px] leading-[1.5] font-semibold tracking-[-0.01em]">
                            {item.title} <span className="font-normal tabular-nums text-muted-foreground">{item.kind === "mr" ? "!" : "#"}{item.number}</span>
                        </p>
                        <p className="m-0 mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] leading-5 text-muted-foreground">
                            <span className="truncate">{item.repo}</span>
                            {item.author ? <span>· @{item.author}</span> : null}
                        </p>
                    </div>
                </div>
            ) : (
                <p className="m-0 text-[12px] text-muted-foreground">{t("mr.loading")}</p>
            )}
        </PluginDialog>
    );
}
