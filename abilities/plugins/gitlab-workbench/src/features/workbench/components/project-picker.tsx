import { useTranslation } from "@astravia-org/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type ProjectRow, listProjects } from "../../../domain/projects";
import { type RemoteTarget, isHostLike, normalizeHost, parseProjectKey } from "../../../domain/instance";
import type { WorkbenchDeps } from "../../../shared/state/workbench-deps";

const SEARCH_DEBOUNCE_MS = 250;
/** 打开下拉时先用上一次的结果铺出来，再在后台刷新——空白等两秒比旧数据更难用。 */
const PROJECT_CACHE = new Map<string, ProjectRow[]>();

/**
 * Pick the project every tab talks to.
 *
 * 「最近打开」不是选择器：新装的机器上它永远是空的，面板看起来就像「识别不到仓库」。所以这里直接
 * 查实例；而且**实例是逐个试的**——配置里有一台检查失败，不能把另外几台能读到的仓库一起藏起来。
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
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);
    const [adding, setAdding] = useState<string | null>(null);
    const box = useRef<HTMLDivElement | null>(null);

    /**
     * 去重后仍保持配置顺序：先试用户当前这台，再试其余。
     *
     * 用「拼好的字符串」当依赖：父组件每次渲染都会传一个新的 `hosts` 数组，若直接依赖数组，
     * 这里每帧都会产出新数组 → `refresh` 每帧换引用 → 生效中的 effect 每帧重跑 → 请求风暴。
     */
    const candidateKey = useMemo(() => {
        const seen = new Set<string>();
        const list: string[] = [];
        for (const entry of [project?.host ?? "", ...hosts, host]) {
            // `normalizeHost` 顺手挡掉旧数据：`https`、`//host`、带协议的整条地址都不会进请求。
            const value = normalizeHost(entry);
            if (value && isHostLike(value) && !seen.has(value)) {
                seen.add(value);
                list.push(value);
            }
        }
        return list.join("|");
    }, [project?.host, hosts, host]);
    const candidates = useMemo(() => (candidateKey ? candidateKey.split("|") : []), [candidateKey]);

    useEffect(() => {
        if (project?.host) setHost(project.host);
    }, [project?.host]);

    /**
     * 一次尝试所有实例：任一台返回了项目就用它的结果，并把这台设为当前实例。
     * 全部失败时保留第一条错误信息，而不是给一个空白列表。
     */
    const refresh = useCallback(
        async (needle: string) => {
            const order = candidateKey ? candidateKey.split("|") : [];
            if (!order.length) return;
            const cacheKey = `${order[0] ?? ""}|${needle}`;
            const cached = PROJECT_CACHE.get(cacheKey);
            if (cached) {
                setItems(cached);
                setHost(order[0]!);
                setErrors({});
                return;
            }
            setLoading(true);
            const failures: Record<string, string> = {};
            try {
                // 只查当前这一台：多实例是下拉里切换的事，不该用一次点击把每台都打一遍。
                const primary = order[0]!;
                try {
                    const page = await listProjects(deps.client, primary, { search: needle });
                    if (page.items.length || order.length === 1) {
                        setItems(page.items);
                        setErrors({});
                        setHost(primary);
                        PROJECT_CACHE.set(cacheKey, page.items);
                        return;
                    }
                    // 主实例能连但一条都没有（常见于没登录、或账号在该实例没项目）：
                    // 不要把其余实例的仓库一起藏起来，继续试。
                    failures[primary] = "";
                } catch (reason) {
                    failures[primary] = reason instanceof Error ? reason.message : String(reason);
                }
                // 当前这台不可用（没登录 / 域名打不开）时才退到其余实例。
                for (const entry of order.slice(1)) {
                    try {
                        const page = await listProjects(deps.client, entry, { search: needle });
                        setItems(page.items);
                        setErrors(failures);
                        setHost(entry);
                        PROJECT_CACHE.set(`${entry}|${needle}`, page.items);
                        return;
                    } catch (reason) {
                        failures[entry] = reason instanceof Error ? reason.message : String(reason);
                    }
                }
                setItems([]);
                setErrors(failures);
            } finally {
                setLoading(false);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 依赖用稳定 key，不依赖数组本身
        [candidateKey, deps.client],
    );

    // 打开时先列一次；输入时去抖，避免每敲一个字就打一次 API。
    useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => void refresh(query), query ? SEARCH_DEBOUNCE_MS : 0);
        return () => clearTimeout(timer);
    }, [open, query, refresh]);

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
                .recentProjects.map((key) => parseProjectKey(key))
                .filter((entry): entry is RemoteTarget => entry !== null)
                .filter((entry) => host === "" || entry.host === host),
        [deps.store, host, open],
    );

    const label = project ? project.path : t("picker.project.select");
    const failedHosts = Object.keys(errors);

    return (
        <div ref={box} className="relative min-w-0 flex-1">
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={open}
                aria-haspopup="listbox"
                className="flex h-7 w-full max-w-[22rem] items-center gap-1.5 rounded-md bg-muted/60 px-2 text-[12px] text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="absolute left-0 z-50 mt-1 flex w-[min(26rem,80vw)] flex-col gap-1.5 rounded-xl border border-border/60 bg-popover p-2 shadow-lg"
                >
                    {candidates.length > 1 ? (
                        <select
                            value={host}
                            onChange={(event) => {
                                setHost(event.target.value);
                                setQuery("");
                                setItems([]);
                            }}
                            aria-label={t("picker.project.instance")}
                            className="h-7 rounded-md bg-muted/60 px-1.5 text-[11px] text-foreground outline-none"
                        >
                            {candidates.map((entry) => (
                                <option key={entry} value={entry}>
                                    {errors[entry] ? `⚠ ${entry}` : entry}
                                </option>
                            ))}
                        </select>
                    ) : null}
                    <div className="flex items-center gap-1">
                        <input
                            autoFocus
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={t("picker.project.search")}
                            aria-label={t("picker.project.search")}
                            className="h-7 min-w-0 flex-1 rounded-md bg-muted/60 px-2 text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        <button
                            type="button"
                            onClick={() => void refresh(query)}
                            aria-label={t("view.refresh")}
                            title={t("view.refresh")}
                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <span aria-hidden="true" className={`icon-[solar--refresh-linear] size-3.5 ${loading ? "animate-spin" : ""}`} />
                        </button>
                    </div>

                    <div className="max-h-72 min-h-16 overflow-y-auto">
                        {loading && !items.length ? (
                            <p className="m-0 px-1 py-1 text-[11px] text-muted-foreground">{t("project.loading")}</p>
                        ) : items.length ? (
                            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {items.map((row) => {
                                    const active = project?.host === host && project.path === row.path;
                                    const busy = adding === `${host}:${row.path}`;
                                    return (
                                        <li key={`${host}:${row.path}`} className={`flex items-stretch gap-0.5 rounded-md ${active ? "bg-accent" : "hover:bg-accent/60"}`}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    onPick({ host, path: row.path });
                                                    setOpen(false);
                                                }}
                                                aria-selected={active}
                                                className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left"
                                            >
                                                <span className="w-full truncate text-[12px] font-medium text-foreground">{row.name}</span>
                                                <span className="flex w-full items-center gap-1.5 text-[10px] text-muted-foreground">
                                                    <span className="min-w-0 truncate">{row.namespace ?? host}</span>
                                                    {row.archived ? <span className="shrink-0 rounded-full bg-muted px-1">{t("picker.project.archived")}</span> : null}
                                                </span>
                                            </button>
                                            {/* 一键把这个仓库挂到宿主侧栏：没有本地克隆就先克隆到代码目录。 */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setAdding(`${host}:${row.path}`);
                                                    void deps
                                                        .addToSidebar({ host, path: row.path })
                                                        .then(() => {
                                                            deps.notify(t("picker.project.added", { path: row.path }));
                                                            setOpen(false);
                                                        })
                                                        .catch((reason: unknown) => deps.notify(reason instanceof Error ? reason.message : String(reason), reason))
                                                        .finally(() => setAdding(null));
                                                }}
                                                disabled={busy}
                                                aria-label={t("picker.project.add", { path: row.path })}
                                                title={t("picker.project.addHint")}
                                                className="my-0.5 mr-0.5 inline-flex w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background/80 hover:text-foreground disabled:opacity-50"
                                            >
                                                <span aria-hidden="true" className={`icon-[solar--add-square-linear] size-3.5 ${busy ? "animate-pulse" : ""}`} />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <p className="m-0 px-1 py-1 text-[11px] leading-relaxed text-muted-foreground">
                                {failedHosts.length
                                    ? t("picker.project.failed", { hosts: failedHosts.join(", ") })
                                    : t("picker.project.empty")}
                            </p>
                        )}
                    </div>

                    {!query && recents.length ? (
                        <div className="border-t border-border/50 pt-1">
                            <p className="m-0 px-1 pb-0.5 text-[10px] tracking-wide text-muted-foreground uppercase">{t("picker.project.recent")}</p>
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
                                            title={`${entry.host}:${entry.path}`}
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
