import { useEffect } from "react";

export function useSearchShortcut(open: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const textField = target?.closest(
        "textarea, input, select, [contenteditable]:not([contenteditable=false]), [role=textbox]",
      );
      const searchInput = target?.closest("[data-learn-rig-search]");
      const toggle =
        event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey) && !event.altKey;
      const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !open;
      if ((!toggle && !slash) || (textField && !(toggle && searchInput))) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(toggle ? !open : true);
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [open, setOpen]);
}
