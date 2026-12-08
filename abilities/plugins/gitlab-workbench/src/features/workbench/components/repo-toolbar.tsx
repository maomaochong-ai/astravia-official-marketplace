import { useTranslation } from "@astravia-org/plugin-sdk";
import { useState, type ReactElement, type ReactNode } from "react";
import type { LabelRow } from "../../../domain/labels";
import { SelectMenu } from "../../../shared/components/select-menu";
import type { RepoFilters } from "../hooks/use-repo-filters";

/** 一行：搜索框 + 紧挨其右侧的筛选按钮（按钮在框外，与框同一行）。 */
export function RepoToolbar({ filters, labels, extra }: { filters: RepoFilters; labels: LabelRow[]; extra?: ReactNode }): ReactElement {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    const stateOptions = (
        filters.kind === "mr"
            ? ([
                  ["opened", t("mr.state.opened")],
                  ["merged", t("mr.state.merged")],
                  ["closed", t("mr.state.closed")],
                  ["all", t("mr.state.all")],
              ] as const)
            : ([
                  ["opened", t("mr.state.opened")],
                  ["closed", t("mr.state.closed")],
                  ["all", t("mr.state.all")],
              ] as const)
    ).map(([value, label]) => ({ value, label }));

    const sortOptions = (
        [
            ["updated_desc", t("items.sort.updatedDesc")],
            ["updated_asc", t("items.sort.updatedAsc")],
            ["created_desc", t("items.sort.createdDesc")],
        ] as const
    ).map(([value, label]) => ({ value, label }));

    const labelOptions = [{ value: "", label: t("items.filter.anyLabel") }, ...labels.map((entry) => ({ value: entry.name, label: entry.name, dot: entry.color }))];

    return (
        // 输入组：一个外框装「输入框 + 分隔线 + 筛选按钮」，两者各占一格，永远不会叠在一起。
        <div className="flex min-w-0 items-center gap-1.5">
            <div className="flex h-7 min-w-0 flex-1 items-center overflow-hidden rounded-md border border-border/40 bg-muted/40 focus-within:ring-2 focus-within:ring-ring">
                <input
                    value={filters.query}
                    onChange={(event) => filters.setQuery(event.target.value)}
                    placeholder={t("items.searchHint")}
                    aria-label={t("items.search")}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground"
                />
                <div className="relative flex h-full shrink-0 items-center">
                    <button
                        type="button"
                        aria-label={t("items.filters")}
                        aria-expanded={open}
                        title={t("items.filters")}
                        onClick={() => setOpen((value) => !value)}
                        className={`flex h-full w-7 items-center justify-center border-l border-border/40 hover:bg-accent ${
                            open ? "bg-accent text-foreground" : "text-muted-foreground"
                        }`}
                    >
                        <span aria-hidden="true" className="icon-[solar--filter-linear] size-3.5" />
                    </button>
                    {open ? (
                    <div
                        role="dialog"
                        aria-label={t("items.filters")}
                                                className="absolute top-full right-0 z-40 mt-1 flex w-64 flex-col gap-1 rounded-xl border border-border/70 bg-popover p-2 shadow-2xl"
                    >
                        <FilterRow label={t("items.filter.kind")}>
                            <SelectMenu
                                label={t("items.filter.kind")}
                                value={filters.kind}
                                options={[
                                    { value: "mr", label: t("items.kind.mr") },
                                    { value: "issue", label: t("items.kind.issue") },
                                ]}
                                onChange={(next) => {
                                    filters.setKind(next as RepoFilters["kind"]);
                                    if (next === "issue" && filters.state === "merged") filters.setState("opened");
                                }}
                            />
                        </FilterRow>
                        <FilterRow label={t("items.filter.state")}>
                            <SelectMenu label={t("items.filter.state")} value={filters.state} options={stateOptions} onChange={(next) => filters.setState(next as RepoFilters["state"])} />
                        </FilterRow>
                        <FilterRow label={t("items.filter.assignee")}>
                            <SelectMenu
                                label={t("items.filter.assignee")}
                                value={filters.assignee}
                                options={[
                                    { value: "", label: t("items.filter.anyone") },
                                    { value: "me", label: t("items.filter.assignedToMe") },
                                    { value: "none", label: t("items.filter.unassigned") },
                                ]}
                                onChange={(next) => filters.setAssignee(next as RepoFilters["assignee"])}
                            />
                        </FilterRow>
                        <FilterRow label={t("items.filter.label")}>
                            <SelectMenu label={t("items.filter.label")} value={filters.label} options={labelOptions} onChange={filters.setLabel} />
                        </FilterRow>
                        <FilterRow label={t("items.filter.sort")}>
                            <SelectMenu label={t("items.filter.sort")} value={filters.sort} options={sortOptions} onChange={(next) => filters.setSort(next as RepoFilters["sort"])} />
                        </FilterRow>
                        </div>
                    ) : null}
                </div>
            </div>
            {extra}
        </div>
    );
}

function FilterRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center gap-2 py-0.5">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground">{label}</span>
            <span className="min-w-0 flex-1">{children}</span>
        </div>
    );
}
