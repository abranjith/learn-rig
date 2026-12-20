import { REDUCED_MOTION_QUERY, useTheme } from "@learn-rig/ui";
import { useSyncExternalStore } from "react";

function query() {
  return typeof window.matchMedia === "function" ? window.matchMedia(REDUCED_MOTION_QUERY) : null;
}
function subscribe(onChange: () => void) {
  const media = query();
  media?.addEventListener("change", onChange);
  return () => media?.removeEventListener("change", onChange);
}
const reduced = () => query()?.matches ?? false;

/**
 * Whether links between the course map and its lessons cross-fade: never with game elements off
 * (calm mode) or when the system asks for reduced motion, so no transition starts at all.
 * Browsers without the View Transitions API navigate instantly either way.
 */
export function useViewTransitions(): boolean {
  const { calm } = useTheme();
  const reducedMotion = useSyncExternalStore(subscribe, reduced, () => false);
  return !calm && !reducedMotion;
}
