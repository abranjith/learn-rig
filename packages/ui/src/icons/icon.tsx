import { cn } from "../lib/cn.ts";
import { useIconSet } from "./icon-set-provider.tsx";
import type { IconName } from "./registry.ts";

export const ICON_SIZES = { sm: 16, md: 20, lg: 24 } as const;
export type IconSize = keyof typeof ICON_SIZES;

export interface IconProps {
  readonly name: IconName;
  readonly size?: IconSize;
  /**
   * Accessible name. Without one the icon is decorative (`aria-hidden`), which is right when a
   * text label sits next to it.
   */
  readonly label?: string;
  readonly className?: string;
}

/** A semantic icon from the current icon set; inherits the text color (`currentColor`). */
export function Icon({ name, size = "md", label, className }: IconProps) {
  const Component = useIconSet()[name];
  const pixels = ICON_SIZES[size];
  const a11y =
    label === undefined
      ? { "aria-hidden": true as const }
      : { role: "img", "aria-label": label, "aria-hidden": false as const };
  return (
    <Component
      size={pixels}
      strokeWidth={2}
      focusable="false"
      data-icon={name}
      className={cn("shrink-0", className)}
      {...a11y}
    />
  );
}
