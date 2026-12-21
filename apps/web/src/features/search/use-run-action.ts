import { useCallback } from "react";
import { useNavigate } from "react-router";
import { usePatchSettings, useSettings, useSettingsValue } from "../../api/queries.js";
import { useShowToast } from "../shell/toast-provider.js";
import { runAction } from "./actions.js";
import type { ActionId } from "./registry.js";

/** Binds `runAction` to the shell: settings patches, navigation and the shell toast. */
export function useRunAction() {
  const patch = usePatchSettings();
  const navigate = useNavigate();
  const showToast = useShowToast();
  const settings = useSettingsValue(useSettings().data);
  const { mutateAsync } = patch;
  const theme = settings?.theme ?? "system";
  const calmMode = settings?.calmMode ?? false;
  const lessonMode = settings?.lessonMode ?? "scroll";
  return useCallback(
    (id: ActionId) =>
      runAction(id, {
        patchSettings: (value) => mutateAsync(value),
        navigate: (to) => void navigate(to),
        showToast,
        settings: { theme, calmMode, lessonMode },
      }),
    [mutateAsync, navigate, showToast, theme, calmMode, lessonMode],
  );
}
