import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip.tsx";

export interface SegmentedControlProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly {
    value: string;
    label: string;
    icon?: IconName;
    disabled?: boolean;
    hint?: string;
  }[];
}

/** Radix supplies roving focus for a set of buttons, which native buttons lack. */
export function SegmentedControl({ label, value, onValueChange, options }: SegmentedControlProps) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next);
      }}
    >
      {options.map((option) => {
        const item = (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            disabled={option.disabled ?? false}
          >
            {option.icon && <Icon name={option.icon} size="sm" />}
            {option.label}
          </ToggleGroupItem>
        );
        if (!option.disabled || !option.hint) return item;
        return (
          <TooltipProvider key={option.value}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: disabled buttons cannot receive keyboard focus to explain the hint.
                  tabIndex={0}
                  className="rounded-md focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item}
                </span>
              </TooltipTrigger>
              <TooltipContent>{option.hint}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        );
      })}
    </ToggleGroup>
  );
}
