import { REDUCED_MOTION_QUERY } from "@learn-rig/ui";

export function focusLevel(level: string, calm: boolean) {
  const heading = document.getElementById(`heading-${level}`);
  heading?.focus({ preventScroll: true });
  const reduced =
    typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
  heading?.scrollIntoView({ behavior: calm || reduced ? "auto" : "smooth", block: "start" });
}
