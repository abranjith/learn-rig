import type { JobLogEvent } from "@learn-rig/contract";
import { useQuery } from "@tanstack/react-query";
import { readJobEvents } from "./stream.js";

/** The log of a task that has ended. It never changes, so it is read once. */
export const jobLogQuery = (id: string) => ({
  queryKey: ["job-log", id],
  queryFn: ({ signal }: { signal: AbortSignal }): Promise<readonly JobLogEvent[]> =>
    readJobEvents(id, signal),
  staleTime: Number.POSITIVE_INFINITY,
  retry: false,
});

export const useJobLog = (id: string, enabled: boolean) =>
  useQuery({ ...jobLogQuery(id), enabled });
