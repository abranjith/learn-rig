import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef } from "react";
import { type ResolvedAccent, resolveAccent } from "./accent.ts";
import { useThemeTokens } from "./provider.tsx";

export interface AccentScopeProps {
  /** The rig's accent color (`#rrggbb`), or undefined for the theme accent. */
  readonly accent: string | undefined;
  /** Called with each new resolution, so the shell can say why an accent was not used. */
  readonly onResolved?: (result: ResolvedAccent) => void;
  readonly children?: ReactNode;
}

/**
 * Applies a rig accent to its subtree when it passes the contrast check in the current theme,
 * by overriding `--lr-accent`, `--lr-accent-fg` and `--lr-accent-subtle`; otherwise the theme
 * accent stays. Recomputes when the theme changes. Renders no box (`display: contents`).
 */
export function AccentScope({ accent, onResolved, children }: AccentScopeProps) {
  const tokens = useThemeTokens();
  const result = useMemo(() => resolveAccent(accent, tokens), [accent, tokens]);
  const callback = useRef(onResolved);
  callback.current = onResolved;

  const key = JSON.stringify(result);
  // biome-ignore lint/correctness/useExhaustiveDependencies: report once per distinct result
  useEffect(() => {
    callback.current?.(result);
  }, [key]);

  const style: CSSProperties & Record<`--lr-${string}`, string> = result.applied
    ? {
        display: "contents",
        "--lr-accent": result.accent,
        "--lr-accent-fg": result.accentFg,
        "--lr-accent-subtle": result.accentSubtle,
      }
    : { display: "contents" };
  return (
    <div data-accent={result.applied ? "rig" : "theme"} style={style}>
      {children}
    </div>
  );
}
