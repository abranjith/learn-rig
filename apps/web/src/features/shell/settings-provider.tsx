import { ThemeProvider } from "@learn-rig/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePatchSettings, useSettings, useSettingsValue } from "../../api/queries.js";
import {
  appearance,
  readAppearance,
  takeLegacyReaderMode,
  writeAppearance,
  writeLessonMode,
} from "../../lib/storage.js";

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [cached] = useState(readAppearance);
  const { data } = useSettings();
  const current = useSettingsValue(data);
  const { mutate } = usePatchSettings();
  const upgraded = useRef(false);
  useEffect(() => {
    if (!data) return;
    writeAppearance(appearance(data.theme, data.calmMode));
    writeLessonMode(data.lessonMode);
    if (upgraded.current) return;
    upgraded.current = true;
    // One-time move of the old Step/Scroll toggle's choice into the learner's settings.
    if (takeLegacyReaderMode() === "step" && data.lessonMode === "scroll")
      mutate({ lessonMode: "step" });
  }, [data, mutate]);
  const value = current ? appearance(current.theme, current.calmMode) : cached;
  return (
    <ThemeProvider theme={value.theme} calm={value.calm}>
      {children}
    </ThemeProvider>
  );
}
