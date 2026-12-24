import { type BuildSummary, jobSchema } from "@learn-rig/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { apiFetch } from "../../api/client.js";
import { invalidateCourse, isBuildActive, useActiveBuilds } from "../../api/queries.js";
import { buildCopy } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { useShowToast } from "../shell/toast-provider.js";
import { endedText } from "./describe.js";
import { showNotification } from "./notifications.js";

interface Announcement {
  readonly message: string;
  readonly rig: string;
}

/** Says something in the shell's toast, once the learner can see it. */
function useAnnounce() {
  const showToast = useShowToast();
  const navigate = useNavigate();
  const unseen = useRef<Announcement[]>([]);
  const show = useCallback(() => {
    const last = unseen.current.at(-1);
    if (!last || document.visibilityState !== "visible") return;
    // There is one toast, so messages from while the page was hidden share it.
    const message = unseen.current.map((item) => item.message).join(" ");
    unseen.current = [];
    showToast({
      message,
      action: { label: buildCopy.openCourse, onClick: () => void navigate(paths.course(last.rig)) },
      actionHint: buildCopy.openCourseHint,
    });
  }, [showToast, navigate]);
  useEffect(() => {
    document.addEventListener("visibilitychange", show);
    return () => document.removeEventListener("visibilitychange", show);
  }, [show]);
  return useCallback(
    (build: BuildSummary) => {
      const message = endedText(build);
      if (message === undefined) return;
      const shown =
        document.visibilityState !== "visible" &&
        showNotification({
          title: buildCopy.notificationTitle,
          body: message,
          tag: `${build.id}-${build.state}`,
          onClick: () => void navigate(paths.course(build.rig)),
        });
      if (shown) return;
      unseen.current.push({ message, rig: build.rig });
      show();
    },
    [navigate, show],
  );
}

/**
 * Watches the builds from any page. It refetches a course when the server has reloaded it, and
 * tells the learner when a build has finished, paused or stopped.
 */
export function BuildAlerts() {
  const client = useQueryClient();
  const announce = useAnnounce();
  const { data, dataUpdatedAt } = useActiveBuilds();
  const contents = useRef(new Map<string, number | null>());
  /** Builds that were running or waiting. */
  const going = useRef<Map<string, BuildSummary> | undefined>(undefined);
  const announced = useRef(new Set<string>());

  // biome-ignore lint/correctness/useExhaustiveDependencies: Every answer counts, also an equal one.
  useEffect(() => {
    if (!data) return;
    for (const { rig, contentAt } of data) {
      const known = contents.current.get(rig);
      contents.current.set(rig, contentAt);
      if (known !== undefined && known !== contentAt) void invalidateCourse(client, rig);
    }
    const before = going.current;
    const now = new Map(data.filter(isBuildActive).map((build) => [build.id, build]));
    going.current = now;
    for (const build of before?.values() ?? []) {
      if (now.has(build.id)) continue;
      void invalidateCourse(client, build.rig);
      void client.invalidateQueries({ queryKey: ["jobs"] });
      // Another build of the same course has taken over.
      if (data.some(({ id, rig }) => rig === build.rig && id !== build.id)) continue;
      void apiFetch(`/api/jobs/${encodeURIComponent(build.id)}`, jobSchema).then(
        ({ build: ended }) => {
          if (!ended) return;
          if (isBuildActive(ended)) {
            // Asked too early, so look again after the next answer.
            going.current?.set(build.id, build);
            return;
          }
          const key = `${ended.id}-${ended.state}`;
          if (announced.current.has(key)) return;
          announced.current.add(key);
          announce(ended);
        },
        () => going.current?.set(build.id, build),
      );
    }
  }, [client, announce, data, dataUpdatedAt]);
  return null;
}
