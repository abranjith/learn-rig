import {
  type Job,
  type JobLogEvent,
  type WsClientMessage,
  wsServerMessageSchema,
} from "@learn-rig/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, openJobSocket } from "../../api/client.js";
import { invalidateCourse, invalidateJobContent, jobPending } from "../../api/queries.js";
import { SESSION_EXPIRED } from "../../api/token.js";
import { activityCopy } from "../../copy/activity.js";

type Connection = "connecting" | "open" | "closed" | "failed";
const backoff = [500, 1000, 2000, 4000, 8000];

/** Jobs that change the course without a commit in their own log. */
const CONTENT_OPS = new Set([
  "review",
  "approve",
  "revise",
  "plan-edit",
  "research",
  "build",
  "new",
]);

interface StreamState {
  events: JobLogEvent[];
  /** The job inside this one that runs now, or the last one that did. */
  child: { job: Job; events: JobLogEvent[] } | undefined;
  connection: Connection;
  lastError: Error | undefined;
  truncated: boolean;
}

/** Adds an event. Of a task's tools only the latest matters, and a long job uses thousands. */
function append(events: readonly JobLogEvent[], event: JobLogEvent): JobLogEvent[] {
  const kept =
    event.type === "agent_event"
      ? events.filter((old) => old.type !== "agent_event" || old.taskId !== event.taskId)
      : events;
  return [...kept, event];
}

const initial: StreamState = {
  events: [],
  child: undefined,
  connection: "connecting",
  lastError: undefined,
  truncated: false,
};

/** The whole log of a job that has ended. */
export function readJobEvents(id: string, signal?: AbortSignal): Promise<readonly JobLogEvent[]> {
  return new Promise((resolve, reject) => {
    const socket = openJobSocket(id);
    const fail = () => reject(new Error(activityCopy.connectionFailed));
    signal?.addEventListener("abort", () => {
      fail();
      socket.close();
    });
    socket.addEventListener("message", ({ data }) => {
      let wire: unknown;
      try {
        wire = JSON.parse(String(data));
      } catch {
        return;
      }
      const message = wsServerMessageSchema.safeParse(wire).data;
      if (message?.type !== "snapshot" || message.job.id !== id) return;
      resolve(message.events);
      socket.close();
    });
    // After the snapshot this changes nothing.
    socket.addEventListener("close", fail);
  });
}

export function useJobStream(
  id: string,
  callbacks: {
    onOutput: (data: string) => void;
    onReset: () => void;
  },
) {
  const client = useQueryClient();
  const latest = useRef(callbacks);
  latest.current = callbacks;
  const socket = useRef<WebSocket | undefined>(undefined);
  const running = useRef(false);
  const size = useRef<{ cols: number; rows: number } | undefined>(undefined);
  const [state, setState] = useState(initial);

  const sendMessage = useCallback((message: WsClientMessage) => {
    if (running.current && socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify(message));
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let lastSeq = -1;
    let child: { id: string; lastSeq: number } | undefined;
    let job = client.getQueryData<Job>(["job", id]);
    setState(initial);

    function updateJob(next: Job) {
      if (next.id !== id) return;
      job = next;
      running.current = next.origin === "shell" && next.status === "running";
      client.setQueryData(["job", id], next);
    }

    function fail(error: Error) {
      setState((current) => ({ ...current, connection: "failed", lastError: error }));
    }

    function connect() {
      let ws: WebSocket;
      try {
        ws = openJobSocket(id);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(activityCopy.connectionFailed));
        return;
      }
      socket.current = ws;
      const active = () => !disposed && socket.current === ws;
      ws.addEventListener("open", () => {
        if (active())
          setState((current) => ({ ...current, connection: "open", lastError: undefined }));
      });
      ws.addEventListener("message", ({ data }) => {
        if (!active()) return;
        let wire: unknown;
        try {
          wire = JSON.parse(String(data));
        } catch {
          wire = undefined;
        }
        const parsed = wsServerMessageSchema.safeParse(wire);
        if (!parsed.success) {
          // biome-ignore lint/suspicious/noConsole: Development-only diagnostics for malformed messages.
          if (import.meta.env.DEV) console.warn(activityCopy.invalidUpdate);
          return;
        }
        const message = parsed.data;
        switch (message.type) {
          case "snapshot":
            if (message.job.id !== id) return;
            updateJob(message.job);
            lastSeq = message.events.at(-1)?.seq ?? -1;
            child = undefined;
            latest.current.onReset();
            latest.current.onOutput(message.output);
            setState((current) => ({
              ...current,
              events: message.events,
              child: undefined,
              truncated: message.truncated,
            }));
            if (size.current) sendMessage({ type: "resize", ...size.current });
            break;
          case "output":
            latest.current.onOutput(message.data);
            break;
          case "status":
            updateJob(message.job);
            break;
          case "child": {
            const { job: next, events } = message;
            child = { id: next.id, lastSeq: events.at(-1)?.seq ?? -1 };
            setState((current) => ({ ...current, child: { job: next, events } }));
            break;
          }
          case "content":
            void invalidateCourse(client, message.rig);
            break;
          case "event":
            if (child && message.event.jobId === child.id) {
              if (message.event.seq <= child.lastSeq) break;
              child.lastSeq = message.event.seq;
              setState((current) => ({
                ...current,
                child: current.child && {
                  ...current.child,
                  events: append(current.child.events, message.event),
                },
              }));
              break;
            }
            if (message.event.jobId !== id || message.event.seq <= lastSeq) break;
            lastSeq = message.event.seq;
            if (message.event.type === "job_end") running.current = false;
            setState((current) => ({ ...current, events: append(current.events, message.event) }));
            break;
          case "error":
            setState((current) => ({ ...current, lastError: new Error(message.message) }));
            break;
        }
      });
      ws.addEventListener("close", ({ code }) => {
        if (!active()) return;
        socket.current = undefined;
        running.current = false;
        if (code === 1000) {
          setState((current) => ({ ...current, connection: "closed" }));
          void client.invalidateQueries({ queryKey: ["job", id] });
          void client.invalidateQueries({ queryKey: ["jobs"] });
          void client.invalidateQueries({ queryKey: ["job-changes", id] });
          if (job?.commits.length || CONTENT_OPS.has(job?.op ?? ""))
            void invalidateJobContent(client);
        } else if (code === 4401) {
          fail(new ApiError(401, "unauthorized", SESSION_EXPIRED));
        } else if (code === 4404) {
          fail(new ApiError(404, "not_found", activityCopy.taskNotFound));
        } else {
          const delay = backoff[attempts++];
          if (
            delay !== undefined &&
            ([1006, 1011, 1013].includes(code) || jobPending(job?.status))
          ) {
            setState((current) => ({ ...current, connection: "connecting" }));
            retry = setTimeout(connect, delay);
          } else {
            fail(new Error(activityCopy.disconnected));
          }
        }
      });
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      running.current = false;
      socket.current?.close();
      socket.current = undefined;
    };
  }, [client, id, sendMessage]);

  return {
    ...state,
    send: (data: string) => sendMessage({ type: "input", data }),
    resize: (cols: number, rows: number) => {
      size.current = { cols, rows };
      sendMessage({ type: "resize", cols, rows });
    },
  };
}
