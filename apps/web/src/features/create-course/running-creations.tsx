import { Text } from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { rigListKey, useRunningCreations } from "../../api/queries.js";
import { activityCopy } from "../../copy/activity.js";
import { createCopy as copy } from "../../copy/create.js";
import * as paths from "../../routes/paths.js";

/** One row for each course that is being created, above the course list. */
export function RunningCreations() {
  const client = useQueryClient();
  const running = useRunningCreations().data;
  // A course that was saved, or a task that ended, changes the list below.
  const before = useRef("");
  const now = running?.map(({ id, rigUuid }) => `${id} ${rigUuid ?? ""}`).join() ?? "";
  useEffect(() => {
    if (before.current !== "" && before.current !== now)
      void client.invalidateQueries({ queryKey: rigListKey });
    before.current = now;
  }, [client, now]);
  if (!running?.length) return null;
  return (
    <ul className="space-y-2">
      {running.map(({ id, args, rigId }) => (
        <li
          key={id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-border bg-surface p-4"
        >
          <Text className="min-w-0 break-words">
            {copy.creating(String(args.id ?? rigId ?? ""))}
          </Text>
          <Link
            className="inline-flex min-h-11 items-center text-accent underline underline-offset-4"
            to={paths.activityTask(id)}
          >
            {activityCopy.openTask}
          </Link>
        </li>
      ))}
    </ul>
  );
}
