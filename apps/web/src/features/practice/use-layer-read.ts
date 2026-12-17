import type { BeatMode } from "@learn-rig/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRecordLayerRead } from "../../api/queries.js";

/**
 * Records that a layer was read, once per mounted section and content hash. In step mode that
 * is when the stepper completes; otherwise when the returned ref's element (the end of the layer)
 * scrolls into view. A failure never interrupts reading: the mutation retries once, then gives up
 * silently.
 */
export function useLayerRead({
  rig,
  node,
  level,
  contentHash,
  mode,
  complete,
  enabled,
}: {
  rig: string;
  node: string;
  level: string;
  contentHash: string | undefined;
  /** `none` when the layer has no beats: reaching its end counts. */
  mode: BeatMode | "none";
  complete: boolean;
  enabled: boolean;
}): (element: HTMLElement | null) => void {
  const { mutate } = useRecordLayerRead(rig, node, level);
  const recorded = useRef(new Set<string>());
  const record = useCallback(() => {
    if (!contentHash || recorded.current.has(contentHash)) return;
    recorded.current.add(contentHash);
    mutate(contentHash);
  }, [contentHash, mutate]);

  useEffect(() => {
    if (enabled && mode === "step" && complete) record();
  }, [enabled, mode, complete, record]);

  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!enabled || mode === "step" || !target || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) {
        observer.disconnect();
        record();
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [enabled, mode, target, record]);
  return setTarget;
}
