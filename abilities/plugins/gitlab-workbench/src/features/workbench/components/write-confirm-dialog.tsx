import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { planWrite, type WriteAction, type WriteRequest } from "../../../domain/write-actions";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * Confirm a write before it runs.
 *
 * The dialog shows the request itself — method, path and fields — because these actions change
 * state other people see. Retrying a pipeline is small, still confirmed: a preview is cheaper than
 * an explanation afterwards.
 */
export function WriteConfirmDialog({
    action,
    request,
    onCancel,
    onConfirm,
}: {
    action: WriteAction;
    request: WriteRequest;
    onCancel: () => void;
    onConfirm: (action: WriteAction) => Promise<void>;
}) {
    const { t } = useTranslation();
    const [body, setBody] = useState(action.kind === "comment" ? "" : "");
    const [sending, setSending] = useState(false);
    const effective: WriteAction = action.kind === "comment" ? { kind: "comment", body } : action;
    const plan = planWrite(effective, request);
    const canSend = action.kind !== "comment" || body.trim().length > 0;

    const send = async () => {
        if (!canSend) return;
        setSending(true);
        try {
            await onConfirm(effective);
        } finally {
            setSending(false);
        }
    };

    return (
        <PluginDialog
            title={t(`write.title.${action.kind}`)}
            onClose={onCancel}
            footer={
                <>
                    <button type="button" onClick={onCancel} className="rounded-md px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
                        {t("common.cancel")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void send()}
                        disabled={!canSend || sending}
                        className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {sending ? t("common.sending") : t("common.confirm")}
                    </button>
                </>
            }
        >
            <p className="m-0 text-[12px] text-muted-foreground">{t("write.explain")}</p>
            {action.kind === "comment" ? (
                <textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    rows={5}
                    aria-label={t("write.commentBody")}
                    placeholder={t("write.commentPlaceholder")}
                    className="mt-2 w-full resize-y rounded-lg bg-muted/60 p-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
            ) : null}
            <pre className="m-0 mt-2 overflow-x-auto rounded-lg bg-background/70 p-2 text-[11px] leading-relaxed whitespace-pre-wrap">{`${plan.method} /${plan.path}${
                Object.keys(plan.fields).length ? `\n${Object.entries(plan.fields).map(([key, value]) => `${key}=${value}`).join("\n")}` : ""
            }`}</pre>
        </PluginDialog>
    );
}
