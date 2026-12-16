import { ThemeProvider } from "@learn-rig/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useSettings, useSettingsValue } from "../../api/queries.js";
import { appearance, readAppearance, writeAppearance } from "../../lib/storage.js";

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [cached] = useState(readAppearance);
  const { data } = useSettings();
  const current = useSettingsValue(data);
  useEffect(() => {
    if (data) writeAppearance(appearance(data.theme, data.calmMode));
  }, [data]);
  const value = current ? appearance(current.theme, current.calmMode) : cached;
  return (
    <ThemeProvider theme={value.theme} calm={value.calm}>
      {children}
    </ThemeProvider>
  );
}
