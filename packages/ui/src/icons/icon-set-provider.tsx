import { createContext, type ReactNode, useContext, useMemo } from "react";
import { DEFAULT_ICON_SET, type IconSet } from "./registry.ts";

const IconSetContext = createContext<IconSet>(DEFAULT_ICON_SET);

export interface IconSetProviderProps {
  /** Icons to replace; every other name keeps the current set's icon. */
  readonly icons: Partial<IconSet>;
  readonly children?: ReactNode;
}

/** Swaps some or all icons for its subtree (a theme's own icon set). Nests. */
export function IconSetProvider({ icons, children }: IconSetProviderProps) {
  const parent = useContext(IconSetContext);
  const merged = useMemo<IconSet>(() => ({ ...parent, ...icons }), [parent, icons]);
  return <IconSetContext.Provider value={merged}>{children}</IconSetContext.Provider>;
}

/** The icon set in effect: the default set with any provider overrides. */
export function useIconSet(): IconSet {
  return useContext(IconSetContext);
}
