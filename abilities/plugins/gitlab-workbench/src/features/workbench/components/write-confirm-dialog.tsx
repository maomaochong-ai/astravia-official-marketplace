import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState } from "react";
import { planWrite, type WriteAction, type WriteRequest } from "../../../domain/write-actions";
import { PluginDialog } from "../../../shared/components/plugin-dialog";

/**
 * Confirm a write before it runs.
 *
 * The dialog shows the request itself — method, path and fields — because these actions change
 * state other people see. A merge also exposes the two options GitLab applies silently otherwise:
 * squashing and deleting the source branch.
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
    const [body, setBody] = useState("");
    const [squash, setSquash] = useState(false);
    const [removeSource, setRemoveSource] = useState(true);
    const [sending, setSending] = useState(false);

    const effective: WriteAction = action.kind === "comment" ? { kind: "comment", body } : action.kind === "merge" ? { kind: "merge", squash, removeSourceBranch: removeSource } : action;
    const plan = planWrite(effective, request);
    const canSend = action.kind !== "comment" || body.trim().length > 0;
    const mergeOptions = action.kind === "merge";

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
            {mergeOptions ? (
                <fieldset className="m-0 mt-2 flex flex-col gap-1 border-0 p-0">
                    <legend className="p-0 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t("write.mergeOptions")}</legend>
                    <label className="flex items-center gap-2 text-[12px] text-foreground">
                        <input type="checkbox" checked={squash} onChange={(event) => setSquash(event.target.checked)} />
                        {t("write.squash")}
                    </label>
                    <label className="flex items-center gap-2 text-[12px] text-foreground">
                        <input type="checkbox" checked={removeSource} onChange={(event) => setRemoveSource(event.target.checked)} />
                        {t("write.removeSource")}
                    </label>
                </fieldset>
            ) : null}
            <pre className="m-0 mt-2 overflow-x-auto rounded-lg bg-background/70 p-2 text-[11px] leading-relaxed whitespace-pre-wrap">{`${plan.method} /${plan.path}${
                Object.keys(plan.fields).length ? `\n${Object.entries(plan.fields).map(([key, value]) => `${key}=${value}`).join("\n")}` : ""
            }`}</pre>
        </PluginDialog>
    );
}
