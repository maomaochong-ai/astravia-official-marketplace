import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useState } from "react";
import { type FileText, type TreeEntry, listBranches, listTree, readRepositoryFile } from "../../../domain/repository";
import { EmptyState } from "../../../shared/components/empty-state";
import { InboxSkeleton } from "../../../shared/components/column-skeletons";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";
import { publicHost, webBase } from "../../../domain/web-links";
import { CodeView } from "./code-view";
import { RefSelect } from "./list-toolbar";

/**
 * The repository at a glance: folders you can walk into and files you can read without leaving.
 *
 * Reading is capped (`MAX_FILE_BYTES`) and binary files are named instead of being dumped — a panel
 * is not a terminal, and a 4 MB minified bundle helps nobody.
 */
export function ProjectFilesPanel({ deps, host, project, refName }: { deps: WorkbenchDeps; host: string; project: string; refName?: string }) {
    const { t } = useTranslation();
    const [dir, setDir] = useState("");
    const [entries, setEntries] = useState<TreeEntry[]>([]);
    const [file, setFile] = useState<{ path: string; text: FileText } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<unknown>(null);
    const [fileError, setFileError] = useState<string | null>(null);
    const [fileLoading, setFileLoading] = useState(false);
    const [branches, setBranches] = useState<string[]>([]);
    const [ref, setRef] = useState(refName ?? "");

    useEffect(() => {
        let live = true;
        void listBranches(deps.client, host, project).then((list) => {
            if (!live) return;
            setBranches(list);
            // 分支接口不排序，list[0] 可能是任意一条特性分支；默认分支才对应「仓库现在的样子」。
            const preferred = ["main", "master", "develop"].find((name) => list.includes(name)) ?? list[0] ?? refName ?? "";
            setRef((current) => (current && list.includes(current) ? current : preferred));
        });
        return () => {
            live = false;
        };
    }, [deps.client, host, project, refName]);

    const load = useCallback(
        async (path: string) => {
            setLoading(true);
            setError(null);
            try {
                setEntries(await listTree(deps.client, host, project, { path, ref: ref || undefined }));
            } catch (reason) {
                setError(reason);
            } finally {
                setLoading(false);
            }
        },
        [deps.client, host, project, ref],
    );

    useEffect(() => {
        setFile(null);
        void load("");
    }, [load]);

    const openFile = async (path: string, blobId?: string) => {
        setFile({ path, text: { content: t("files.loading"), truncated: false, binary: false } });
        setFileError(null);
        setFileLoading(true);
        try {
            const text = await readRepositoryFile(deps.client, host, project, path, ref || undefined, blobId);
            setFile({ path, text });
        } catch (reason) {
            // 失败不要伪装成「文件内容就是这句话」：单独留一条错误，正文区仍可重试。
            setFile({ path, text: { content: "", truncated: false, binary: false } });
            setFileError(reason instanceof Error ? reason.message : String(reason));
        } finally {
            setFileLoading(false);
        }
    };

    const crumbs = dir ? dir.split("/") : [];

    return (
        <div className="flex min-h-0 flex-col gap-1 px-1 pt-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1 px-1.5 text-[11px] text-muted-foreground">
                <button type="button" onClick={() => { setDir(""); setFile(null); void load(""); }} className="rounded px-1 hover:bg-accent hover:text-foreground">
                    {project.split("/").pop()}
                </button>
                {crumbs.map((part, index) => (
                    <span key={`${part}-${index}`} className="flex items-center gap-1">
                        <span aria-hidden="true">/</span>
                        <button
                            type="button"
                            onClick={() => {
                                const next = crumbs.slice(0, index + 1).join("/");
                                setDir(next);
                                setFile(null);
                                void load(next);
                            }}
                            className="rounded px-1 hover:bg-accent hover:text-foreground"
                        >
                            {part}
                        </button>
                    </span>
                ))}
                {branches.length ? (
                    <span className="ml-auto shrink-0">
                        <RefSelect value={ref} options={branches} onChange={setRef} />
                    </span>
                ) : refName ? (
                    <span className="ml-auto shrink-0 truncate">@ {refName}</span>
                ) : null}
            </div>

            {file ? (
                <div className="flex min-h-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-1 px-1">
                        <button
                            type="button"
                            onClick={() => {
                                setFile(null);
                                setFileError(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <span aria-hidden="true" className="icon-[solar--alt-arrow-left-linear] size-3" />
                            {t("files.back")}
                        </button>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground" title={file.path}>
                            {file.path}
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                void navigator.clipboard?.writeText(file.text.content).then(
                                    () => deps.notify(t("files.copied")),
                                    () => undefined,
                                );
                            }}
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            {t("files.copy")}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                // 分支名里的 `/` 不编码会被当成路径分隔符 → GitLab 直接 404。
                                const branch = (ref || "HEAD").split("/").map(encodeURIComponent).join("/");
                                const filePath = file.path.split("/").map(encodeURIComponent).join("/");
                                deps.openExternal(`${webBase(publicHost(host, deps.store.getSettings().instances))}/${project}/-/blob/${branch}/${filePath}`);
                            }}
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            {t("common.openInGitlab")}
                        </button>
                    </div>
                    {fileError ? (
                        <EmptyState
                            tone="warning"
                            title={t("files.loadFailed.title")}
                            actions={
                                <button type="button" onClick={() => void openFile(file.path)} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">
                                    {t("view.refresh")}
                                </button>
                            }
                        >
                            {fileError}
                        </EmptyState>
                    ) : file.text.binary ? (
                        <EmptyState title={t("files.binary")}>{t("files.binaryBody")}</EmptyState>
                    ) : (
                        <CodeView file={file.text} path={file.path} loading={fileLoading} />
                    )}
                </div>
            ) : error ? (
                <EmptyState tone="warning" title={t("files.loadFailed.title")} actions={<button type="button" onClick={() => void load(dir)} className="rounded-md bg-muted px-2.5 py-1 text-[12px]">{t("view.refresh")}</button>}>
                    {error instanceof Error ? error.message : String(error)}
                </EmptyState>
            ) : loading && !entries.length ? (
                <InboxSkeleton rows={6} />
            ) : entries.length ? (
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {entries.map((entry) => (
                        <li key={entry.path}>
                            <button
                                type="button"
                                onClick={() => {
                                    if (entry.type === "tree") {
                                        setDir(entry.path);
                                        void load(entry.path);
                                    } else {
                                        void openFile(entry.path, entry.id);
                                    }
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent/45"
                            >
                                <span
                                    aria-hidden="true"
                                    className={`size-3.5 shrink-0 ${entry.type === "tree" ? "icon-[solar--folder-linear] text-sky-500" : "icon-[solar--document-text-linear] text-muted-foreground"}`}
                                />
                                <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">{entry.name}</span>
                                {entry.type === "tree" ? <span aria-hidden="true" className="icon-[solar--alt-arrow-right-linear] size-3 text-muted-foreground/60" /> : null}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                <EmptyState title={t("files.empty.title")}>{t("files.empty.body")}</EmptyState>
            )}
        </div>
    );
}
