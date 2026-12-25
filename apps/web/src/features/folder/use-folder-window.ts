import { useEffect, useRef } from "react";
import { usePickFolder } from "../../api/queries.js";

/** The path as typed or pasted. Windows copies a path with quotes around it. */
export const folderPath = (text: string) =>
  text
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .trim();

/** The system's folder window. It closes with `close`, and when the learner leaves the page. */
export function useFolderWindow(onPicked: (path: string) => void) {
  const pick = usePickFolder();
  const current = useRef<AbortController>(undefined);
  useEffect(() => () => current.current?.abort(), []);
  return {
    open() {
      if (pick.isPending) return;
      const controller = new AbortController();
      current.current = controller;
      pick.mutate(controller.signal, {
        onSuccess: (result) => {
          if (result.status === "picked" && !controller.signal.aborted) onPicked(result.path);
        },
      });
    },
    /** Also forgets how the last one ended. */
    close() {
      current.current?.abort();
      pick.reset();
    },
    waiting: pick.isPending,
    /** This computer can't show the window, so the learner has to type the path. */
    unavailable: pick.data?.status === "unavailable",
    error: pick.error,
  };
}
