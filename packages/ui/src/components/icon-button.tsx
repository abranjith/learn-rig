import type { ComponentProps } from "react";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { Button } from "./button.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip.tsx";

export type IconButtonProps = Omit<ComponentProps<"button">, "children" | "aria-label"> & {
  icon: IconName;
  label: string;
  tooltip?: boolean;
  variant?: "ghost" | "outline";
  size?: "md" | "sm";
};

export function IconButton({
  icon,
  label,
  tooltip = true,
  size = "md",
  variant = "ghost",
  ...props
}: IconButtonProps) {
  const button = (
    <Button
      type="button"
      {...props}
      variant={variant}
      size={size === "sm" ? "icon-sm" : "icon"}
      aria-label={label}
    >
      <Icon name={icon} size={size} />
    </Button>
  );
  if (!tooltip) return button;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
