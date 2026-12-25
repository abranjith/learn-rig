import { type OpenWeb, reviseArgsSchema } from "@learn-rig/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError } from "../../api/client.js";
import { planKey, useStartJob } from "../../api/queries.js";
import { useSharedNames } from "./share-names.js";

/** The longest request the agent takes. A course keeps the request with its changes. */
export const MAX_NOTE = 2000;

export interface ReviseTarget {
  /** The course's UUID. */
  readonly rig: string;
  readonly gitInit?: boolean;
  readonly privateDraft?: boolean;
  /** For an approved course, which gets changes to review: the names a search would use. */
  readonly update?: OpenWeb | undefined;
  readonly onStarted: (id: string) => void;
}

export const validNote = (note: string) => reviseArgsSchema.safeParse({ note }).success;

/** Sends the agent a request to change the plan, one at a time. */
export function useRevise({
  rig,
  gitInit = false,
  privateDraft = false,
  update,
  onStarted,
}: ReviseTarget) {
  const client = useQueryClient();
  const start = useStartJob();
  const [web, setWeb] = useState(true);
  const shared = useSharedNames(update);
  /** A second click can come before the first one has disabled the button. */
  const asking = useRef(false);

  /** The task's id, or nothing when it didn't start: `error` then says why. */
  async function send(note: string): Promise<string | undefined> {
    const input = reviseArgsSchema.safeParse({ note });
    if (!input.success || asking.current) return undefined;
    asking.current = true;
    try {
      const choice = privateDraft
        ? { noResearch: true }
        : update === undefined
          ? {}
          : web
            ? await shared.agreement()
            : { noResearch: true };
      const job = await start.mutateAsync({
        op: "revise",
        rig,
        args: { ...input.data, ...choice },
        ...(gitInit ? { flags: { gitInit: true } } : {}),
      });
      onStarted(job.id);
      return job.id;
    } catch (error) {
      // The mutation shows it. The plan has the names as they are now.
      if (error instanceof ApiError && error.code === "names_changed")
        void client.invalidateQueries({ queryKey: planKey(rig) });
      return undefined;
    } finally {
      asking.current = false;
    }
  }
  return {
    send,
    web,
    setWeb,
    shared,
    pending: start.isPending,
    error: start.error,
    reset: start.reset,
  };
}
