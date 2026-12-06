import { useTranslation } from "@astravia-org/plugin-sdk";

/**
 * One row of per-tab controls: search on the left, whatever the tab filters on the right.
 *
 * Every tab needs the same search affordance — without it the only way to find a merge request in a
 * busy project is to page through the list.
 */
export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
    const { t } = useTranslation();
    return (
        <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder ?? t("filter.search")}
            aria-label={placeholder ?? t("filter.search")}
            className="h-6 min-w-0 flex-1 rounded-md bg-muted/60 px-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
    );
}

/** A branch / ref selector shared by the commits and files tabs. */
export function RefSelect({ value, options, onChange }: { value: string; options: string[]; onChange: (value: string) => void }) {
    const { t } = useTranslation();
    return (
        <label className="flex shrink-0 items-center gap-1">
            <span className="sr-only">{t("filter.branch")}</span>
            <span aria-hidden="true" className="icon-[solar--branching-paths-up-linear] size-3.5 text-muted-foreground" />
            <select
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="h-6 max-w-[12rem] rounded-md bg-muted/60 px-1.5 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {options.map((entry) => (
                    <option key={entry} value={entry}>
                        {entry}
                    </option>
                ))}
            </select>
        </label>
    );
}

/** Chips for a small closed set of filter values (state, status, scope). */
export function ChipGroup<T extends string>({
    label,
    values,
    value,
    onChange,
    format,
}: {
    label: string;
    values: readonly T[];
    value: T;
    onChange: (value: T) => void;
    format: (value: T) => string;
}) {
    return (
        <div role="group" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
            {values.map((entry) => (
                <button
                    key={entry}
                    type="button"
                    aria-pressed={value === entry}
                    onClick={() => onChange(entry)}
                    className={`h-5 rounded-md px-1.5 text-[11px] ${value === entry ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                >
                    {format(entry)}
                </button>
            ))}
        </div>
    );
}
