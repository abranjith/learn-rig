import { randomBytes } from "node:crypto";
import { createAdaptorServer } from "@hono/node-server";
import {
  acquireDatabaseWriter,
  type Clock,
  type HomeContext,
  HomeError,
  openDatabase,
} from "@learn-rig/store";
import { monotonicFactory } from "ulid";
import { createApp } from "./app.js";
import { type ArenaGrading, createArenaGrading } from "./arena/grading.js";
import { type CourseCreation, createCourseCreation } from "./courses/create.js";
import { createPtyFactory, type PtyFactory } from "./jobs/pty.js";
import { JobRunner, type RigCommand } from "./jobs/runner.js";
import { createLogger, type ServerLogger } from "./logger.js";
import { RigCache } from "./rig-cache.js";
import { createFolderPicker } from "./sources/folder-picker.js";
import { mountJobSockets } from "./ws.js";

export interface StartServerOptions {
  home: HomeContext;
  port: number;
  staticDir: string;
  rigCommand: RigCommand;
  clock?: Clock;
  logger?: ServerLogger;
  pty?: PtyFactory;
  env?: NodeJS.ProcessEnv;
}

export interface RunningServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

/** Initializes the local backend before accepting connections on IPv4 loopback. */
export async function startServer({
  home,
  port: requestedPort,
  staticDir,
  rigCommand,
  clock = Date.now,
  logger = createLogger(),
  pty,
  env,
}: StartServerOptions): Promise<RunningServer> {
  const release = await acquireDatabaseWriter(home);
  let db: ReturnType<typeof openDatabase> | undefined;
  let server: ReturnType<typeof createAdaptorServer> | undefined;
  try {
    const handle = openDatabase(home, { clock });
    db = handle;
    const token = randomBytes(32).toString("base64url");
    const cache = new RigCache(handle, home, clock, logger);
    const newId = monotonicFactory();
    const newJobId = () => newId(clock());
    let arena: ArenaGrading | undefined;
    let creation: CourseCreation | undefined;
    const jobs = new JobRunner({
      db: handle,
      home,
      clock,
      logger,
      rigCommand,
      pty: pty ?? (await createPtyFactory()),
      newJobId,
      onFinish: async (job, request) => {
        await arena?.onJobFinish(job, request);
        await creation?.onJobFinish(job, request);
      },
      findRig: (uuid) => cache.rows.find((row) => row.uuid === uuid),
      loadedRig: (uuid) => cache.get(uuid)?.rig,
      refresh: (uuid) => cache.afterJob(uuid),
      refreshSoon: (uuid) => cache.refreshSoon(uuid),
      refreshAll: () => cache.afterJob(),
      findRigAt: (path) => cache.at(path),
      ...(env === undefined ? {} : { env }),
    });
    arena = createArenaGrading({ db: handle, home, jobs, clock, logger, newJobId });
    creation = createCourseCreation({ db: handle, home, cache, jobs, clock, logger, newJobId });
    await jobs.reconcile();
    await cache.refresh();
    await jobs.reconcile();
    await arena.reconcile();
    await creation.reconcile();

    let port = requestedPort;
    const app = createApp({
      token,
      port: () => port,
      staticDir,
      logger,
      jobs,
      services: {
        db: handle,
        home,
        cache,
        clock,
        reconcile: () => jobs.reconcile(),
        arena,
        creation,
        pickFolder: createFolderPicker(),
      },
    });
    const sockets = mountJobSockets(app, { token, jobs, jobsDir: home.layout.jobs, logger });
    const http = createAdaptorServer({ fetch: app.fetch });
    server = http;
    sockets.injectWebSocket(http);
    await new Promise<void>((resolve, reject) => {
      const error = (cause: NodeJS.ErrnoException) =>
        reject(
          new HomeError(
            "precondition",
            cause.code === "EADDRINUSE"
              ? `Port ${requestedPort} is in use. Choose another with --port.`
              : `Cannot listen on 127.0.0.1:${requestedPort}. Check --port.`,
            { cause },
          ),
        );
      http.once("error", error);
      http.listen(requestedPort, "127.0.0.1", () => {
        http.off("error", error);
        const address = http.address();
        if (!address || typeof address === "string") {
          reject(new Error("missing server port"));
          return;
        }
        port = address.port;
        resolve();
      });
    });

    let closing: Promise<void> | undefined;
    const close = () => {
      closing ??= (async () => {
        const stopped = new Promise<void>((resolve) => http.close(() => resolve()));
        try {
          await jobs.stopAll();
          for (const client of sockets.wss.clients) client.terminate();
          sockets.wss.close();
          if ("closeAllConnections" in http) http.closeAllConnections();
          await stopped;
          await cache.close();
        } finally {
          handle.close();
          await release();
        }
      })();
      return closing;
    };
    return { url: `http://127.0.0.1:${port}/#token=${token}`, port, close };
  } catch (error) {
    server?.close();
    db?.close();
    await release();
    throw error;
  }
}
