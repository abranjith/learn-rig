import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export function Breadcrumb(props: ComponentProps<"nav">) {
  return <nav aria-label="Breadcrumb" {...props} />;
}
export function BreadcrumbList({ className, ...props }: ComponentProps<"ol">) {
  return (
    <ol
      className={cn("flex flex-wrap items-center gap-2 text-sm text-fg-muted", className)}
      {...props}
    />
  );
}
export function BreadcrumbItem(props: ComponentProps<"li">) {
  return <li {...props} />;
}
export function BreadcrumbLink({
  asChild,
  className,
  ...props
}: ComponentProps<"a"> & { asChild?: boolean }) {
  const Link = asChild ? Slot.Root : "a";
  return (
    <Link
      className={cn("underline-offset-4 hover:text-fg hover:underline", className)}
      {...props}
    />
  );
}
export function BreadcrumbPage(props: ComponentProps<"span">) {
  return <span aria-current="page" className="font-medium text-fg" {...props} />;
}
export function BreadcrumbSeparator() {
  return (
    <li aria-hidden="true">
      <Icon name="chevron-right" size="sm" />
    </li>
  );
}
