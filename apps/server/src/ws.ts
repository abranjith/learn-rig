import { createNodeWebSocket } from "@hono/node-ws";
import { ulidSchema, wsClientMessageSchema } from "@learn-rig/contract";
import { isFinalJob } from "@learn-rig/store";
import type { Hono } from "hono";
import type { WSContext } from "hono/ws";
import type WebSocket from "ws";
import { toClientEvent } from "./jobs/compact.js";
import type { JobRunner, JobSnapshot, JobUpdate } from "./jobs/runner.js";
import { JobTail } from "./jobs/tail.js";
import type { ServerLogger } from "./logger.js";
import { safeEqual } from "./security.js";

const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_PENDING_BYTES = 4 * 1024 * 1024;
type SocketMessage = JobSnapshot | JobUpdate | { type: "error"; code: string; message: string };

function send(ws: WSContext<WebSocket>, message: SocketMessage): void {
  if (ws.readyState !== 1) return;
  const text = JSON.stringify(message);
  if ((ws.raw?.bufferedAmount ?? 0) + Buffer.byteLength(text) > MAX_PENDING_BYTES) {
    ws.close(1013, "Client cannot keep up");
    return;
  }
  ws.send(text);
}

export function mountJobSockets(
  app: Hono,
  {
    token,
    jobs,
    jobsDir,
    logger,
  }: {
    token: string;
    jobs: JobRunner;
    jobsDir: string;
    logger: ServerLogger;
  },
) {
  const node = createNodeWebSocket({ app });
  node.wss.options.maxPayload = MAX_MESSAGE_BYTES;
  node.wss.on("headers", (headers) => {
    headers.push("X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer");
  });
  app.get(
    "/ws/jobs/:id",
    node.upgradeWebSocket(
      (c) => {
        const id = c.req.param("id") ?? "";
        const times: number[] = [];
        let authenticated = false;
        let streaming = false;
        let authTimer: NodeJS.Timeout | undefined;
        let cliTimer: NodeJS.Timeout | undefined;
        let unsubscribe: (() => void) | undefined;
        let unwatch: (() => void) | undefined;

        function cleanup(): void {
          clearTimeout(authTimer);
          clearInterval(cliTimer);
          unsubscribe?.();
          unwatch?.();
        }

        async function connect(ws: WSContext<WebSocket>): Promise<void> {
          if (!ulidSchema.safeParse(id).success) {
            ws.close(4404, "Job not found");
            return;
          }
          if (!jobs.get(id)) await jobs.reconcile();
          if (ws.readyState !== 1) return;

          const pending: JobUpdate[] = [];
          const snapshot = jobs.snapshot(id);
          const forward = (update: JobUpdate) => {
            send(ws, update);
            if (update.type === "status" && isFinalJob(update.job.status)) ws.close(1000);
          };
          unsubscribe = jobs.subscribe(id, (update) => {
            if (streaming) forward(update);
            else pending.push(update);
          });
          const start = await snapshot;
          if (ws.readyState !== 1) {
            cleanup();
            return;
          }
          if (!start) {
            ws.close(4404, "Job not found");
            return;
          }
          send(ws, start);
          if (isFinalJob(start.job.status)) {
            ws.close(1000);
            return;
          }
          streaming = true;
          // The job inside this one comes before anything that happened during the snapshot.
          unwatch = jobs.watchChildren(id, forward);
          for (const update of pending) forward(update);
          if (unsubscribe) return;

          // A CLI job has a log and a rig lock, but no server terminal.
          const tail = new JobTail(jobsDir, id);
          let cursor = start.events.reduce((last, event) => Math.max(last, event.seq), -1);
          let polling = false;
          cliTimer = setInterval(() => {
            if (polling || ws.readyState !== 1) return;
            polling = true;
            void (async () => {
              try {
                await tail.poll((event) => {
                  if (event.seq > cursor) {
                    cursor = event.seq;
                    const visible = toClientEvent(event);
                    if (visible) send(ws, { type: "event", event: visible });
                  }
                });
                if (ws.readyState !== 1) return;
                await jobs.reconcile();
                if (ws.readyState !== 1) return;
                const job = jobs.get(id);
                if (job && isFinalJob(job.status)) forward({ type: "status", job });
              } catch {
                ws.close(1011, "Job stream is unavailable");
              } finally {
                polling = false;
              }
            })();
          }, 250);
          cliTimer.unref();
        }

        return {
          onOpen(_, ws) {
            authTimer = setTimeout(() => ws.close(4401, "Authentication required"), 5_000);
            authTimer.unref();
          },
          onMessage(event, ws) {
            const now = performance.now();
            while (times[0] !== undefined && times[0] <= now - 1000) times.shift();
            if (times.length >= 50) {
              ws.close(1008, "Too many messages");
              return;
            }
            times.push(now);
            const data = event.data;
            const bytes =
              typeof data === "string"
                ? Buffer.byteLength(data)
                : "byteLength" in data
                  ? data.byteLength
                  : data.size;
            if (bytes > MAX_MESSAGE_BYTES) {
              ws.close(1009, "Message is too large");
              return;
            }
            let parsed: unknown;
            if (typeof data === "string") {
              try {
                parsed = JSON.parse(data);
              } catch {
                /* A malformed message is handled by the schema below. */
              }
            }
            const result = wsClientMessageSchema.safeParse(parsed);
            if (!authenticated) {
              if (
                !result.success ||
                result.data.type !== "auth" ||
                !safeEqual(result.data.token, token)
              ) {
                ws.close(4401, "Authentication required");
                return;
              }
              authenticated = true;
              clearTimeout(authTimer);
              void connect(ws).catch(() => {
                logger.warn({ jobId: ulidSchema.safeParse(id).data }, "could not open job stream");
                ws.close(1011, "Job stream is unavailable");
              });
              return;
            }
            if (!result.success || result.data.type === "auth") {
              send(ws, {
                type: "error",
                code: "invalid_request",
                message: "Expected an input or resize message",
              });
              return;
            }
            const message = result.data;
            try {
              const written =
                streaming &&
                (message.type === "input"
                  ? jobs.write(id, message.data)
                  : jobs.resize(id, message.cols, message.rows));
              if (!written)
                send(ws, {
                  type: "error",
                  code: "not_running",
                  message: "This job has no running terminal",
                });
            } catch {
              send(ws, {
                type: "error",
                code: "not_running",
                message: "This job terminal is closing",
              });
            }
          },
          onClose: cleanup,
          onError: cleanup,
        };
      },
      { onError: () => logger.warn({}, "job WebSocket handler failed") },
    ),
  );
  return node;
}
