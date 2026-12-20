import type { LessonMode } from "@learn-rig/contract";
import { useState } from "react";
import { useSettings, useSettingsValue } from "../../api/queries.js";
import { readLessonMode } from "../../lib/storage.js";

/**
 * How lessons show their steps: the learner's setting once settings load (a pending change
 * first), and the last loaded value until then, so a lesson never switches mode mid-render.
 */
export function useLessonMode(): LessonMode {
  const [cached] = useState(readLessonMode);
  const settings = useSettingsValue(useSettings().data);
  return settings?.lessonMode ?? cached;
}
