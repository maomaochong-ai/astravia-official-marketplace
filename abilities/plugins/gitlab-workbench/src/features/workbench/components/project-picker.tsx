import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type ProjectRow, listProjects } from "../../../domain/projects";
import { type RemoteTarget, projectKey } from "../../../domain/instance";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Pick the project every tab talks to.
 *
 * "Recent" alone is not a picker: on a fresh install nothing has been opened yet, so the list was
 * empty and the panel looked like it could not see any repository at all. This searches the instance
 * instead, and keeps recents as shortcuts.
 */
export function ProjectPicker({
    deps,
    project,
    hosts,
    onPick,
}: {
    deps: WorkbenchDeps;
    project: RemoteTarget | null;
    hosts: string[];
    onPick: (target: RemoteTarget) => void;
}) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [host, setHost] = useState(project?.host ?? hosts[0] ?? "");
    const [items, setItems] = useState<ProjectRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const box = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (project?.host) setHost(project.host);
    }, [project?.host]);

    const load = useCallback(
        async (needle: string) => {
            if (!host) return;
            setLoading(true);
            setError(null);
            try {
                const page = await listProjects(deps.client, host, { search: needle });
                setItems(page.items);
            } catch (reason) {
                setItems([]);
                setError(reason instanceof Error ? reason.message : String(reason));
            } finally {
                setLoading(false);
            }
        },
        [deps.client, host],
    );

    // 打开时先列一次；输入时去抖，避免每敲一个字就打一次 API。
    useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => void load(query), query ? SEARCH_DEBOUNCE_MS : 0);
        return () => clearTimeout(timer);
    }, [open, query, load]);

    useEffect(() => {
        if (!open) return;
        const onDown = (event: MouseEvent) => {
            if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    const recents = useMemo(
        () =>
            deps.store
                .getSettings()
                .recentProjects.map((key) => {
                    const [keyHost, ...rest] = key.split(":");
                    return { host: keyHost, path: rest.join(":") };
                })
                .filter((entry) => entry.path !== "" && (host === "" || entry.host === host)),
        [deps.store, host, open],
    );

    const label = project ? project.path : t("picker.project.select");

    return (
        <div ref={box} className="relative shrink-0">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
                aria-haspopup="listbox"
                className="flex h-8 max-w-[22rem] items-center gap-1.5 rounded-md bg-muted/60 px-2 text-[12px] text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                title={project ? `${project.host}:${project.path}` : t("picker.project.select")}
            >
                <span aria-hidden="true" className="icon-[solar--folder-with-files-linear] size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-left">{label}</span>
                <span aria-hidden="true" className="icon-[solar--alt-arrow-down-linear] size-3.5 shrink-0 text-muted-foreground" />
            </button>

            {open ? (
                <div
                    role="listbox"
                    aria-label={t("picker.project.select")}
                    className="absolute right-0 z-50 mt-1 flex w-[min(26rem,80vw)] flex-col gap-1.5 rounded-xl border border-border/60 bg-popover p-2 shadow-lg"
                >
                    {hosts.length > 1 ? (
                        <select
                            value={host}
                            onChange={(event) => {
                                setHost(event.target.value);
                                setQuery("");
                            }}
                            aria-label={t("picker.project.instance")}
                            className="h-7 rounded-md bg-muted/60 px-1.5 text-[11px] text-foreground outline-none"
                        >
                            {hosts.map((entry) => (
                                <option key={entry} value={entry}>
                                    {entry}
                                </option>
                            ))}
                        </select>
                    ) : null}
                    <input
                        autoFocus
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t("picker.project.search")}
                        aria-label={t("picker.project.search")}
                        className="h-7 w-full rounded-md bg-muted/60 px-2 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    />

                    <div className="max-h-72 min-h-16 overflow-y-auto">
                        {loading && !items.length ? (
                            <p className="m-0 px-1 py-1 text-[11px] text-muted-foreground">{t("project.loading")}</p>
                        ) : items.length ? (
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {items.map((row) => {
                                    const active = project?.host === host && project.path === row.path;
                                    return (
                                        <li key={`${host}:${row.path}`}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    onPick({ host, path: row.path });
                                                    setOpen(false);
                                                }}
                                                aria-selected={active}
                                                className={`flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left ${active ? "bg-accent" : "hover:bg-accent/60"}`}
                                            >
                                                <span className="w-full truncate text-[12px] font-medium text-foreground">{row.name}</span>
                                                <span className="flex w-full items-center gap-1.5 text-[10px] text-muted-foreground">
                                                    <span className="min-w-0 truncate">{row.namespace ?? host}</span>
                                                    {row.archived ? <span className="shrink-0 rounded-full bg-muted px-1">{t("picker.project.archived")}</span> : null}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <p className="m-0 px-1 py-1 text-[11px] text-muted-foreground">{error ?? t("picker.project.empty")}</p>
                        )}
                    </div>

                    {!query && recents.length ? (
                        <div className="border-t border-border/50 pt-1">
                            <p className="m-0 px-1 pb-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{t("picker.project.recent")}</p>
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {recents.slice(0, 5).map((entry) => (
                                    <li key={`${entry.host}:${entry.path}`}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onPick({ host: entry.host, path: entry.path });
                                                setOpen(false);
                                            }}
                                            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-accent/60"
                                            title={projectKey(entry.host, entry.path)}
                                        >
                                            <span aria-hidden="true" className="icon-[solar--history-linear] size-3 shrink-0 text-muted-foreground" />
                                            <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">{entry.path}</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
