import { useTheme } from "@learn-rig/ui";
export function useGameChrome() {
  return !useTheme().calm;
}
