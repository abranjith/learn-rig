import { cn } from "../lib/cn.ts";

export interface FilterChipsProps<T extends string = string> {
  /** Names the group; visually hidden. */
  readonly legend: string;
  /** The radio group's `name`, unique on the page. */
  readonly name: string;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onValueChange: (value: T) => void;
  readonly className?: string;
}

/**
 * A single choice drawn as chips: real radio inputs in a fieldset, so arrow keys, forms and
 * screen readers work natively. The checked chip and the focus ring come from `:has()`.
 */
export function FilterChips<T extends string>({
  legend,
  name,
  options,
  value,
  onValueChange,
  className,
}: FilterChipsProps<T>) {
  return (
    <fieldset data-slot="filter-chips" className={cn("m-0 min-w-0 border-0 p-0", className)}>
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            data-slot="filter-chip"
            className="inline-flex h-9 cursor-pointer items-center rounded-full border border-border-strong bg-surface px-3 text-sm font-medium text-fg select-none motion-fast transition-colors hover:bg-surface-sunken has-checked:border-primary has-checked:bg-primary has-checked:text-primary-fg has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-bg"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onValueChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
