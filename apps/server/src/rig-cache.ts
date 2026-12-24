import { realpathSync } from "node:fs";
import {
  type CatalogRow,
  type Clock,
  type HomeContext,
  type LearnerDatabase,
  type LoadedRig,
  pathKey,
  refreshCatalog,
} from "@learn-rig/store";
import { ApiError } from "./errors.js";
import type { ServerLogger } from "./logger.js";

/** A live refresh waits at least this long, so commits that come together share one. */
const LIVE_REFRESH_MS = 1000;

interface PendingRefresh {
  readonly done: Promise<void>;
  readonly settle: () => void;
  readonly timer: NodeJS.Timeout;
}

export class RigCache {
  readonly #db: LearnerDatabase;
  readonly #home: HomeContext;
  readonly #clock: Clock;
  #state: Awaited<ReturnType<typeof refreshCatalog>> = {
    rigs: [],
    unreadable: [],
    loaded: new Map(),
  };
  /** A rebuild somebody asked for, or the reload after a job. */
  #inFlight: Promise<unknown> | undefined;
  /** The live refresh that is reading a course now. */
  #live: Promise<void> | undefined;
  /** Live refreshes that haven't started, by course. */
  readonly #pending = new Map<string, PendingRefresh>();
  #liveMs = 0;
  #closed = false;
  readonly #logger: ServerLogger | undefined;

  constructor(db: LearnerDatabase, home: HomeContext, clock: Clock, logger?: ServerLogger) {
    this.#db = db;
    this.#home = home;
    this.#clock = clock;
    this.#logger = logger;
  }

  get rows(): readonly CatalogRow[] {
    return this.#state.rigs;
  }
  get unreadable() {
    return this.#state.unreadable;
  }
  get(uuid: string): LoadedRig | undefined {
    return this.#state.loaded.get(uuid);
  }

  /** The course that is in this folder now. */
  at(path: string): CatalogRow | undefined {
    let real = path;
    try {
      real = realpathSync(path);
    } catch {
      return undefined;
    }
    const key = pathKey(this.#home.platform, real);
    // A deleted course keeps its last folder, where another one may be now.
    return this.rows.find(
      (row) =>
        row.path !== null &&
        row.availability !== "missing" &&
        row.availability !== "unregistered" &&
        pathKey(this.#home.platform, row.path) === key,
    );
  }

  resolve(ref: string): CatalogRow {
    const exact = this.rows.find(({ uuid }) => uuid === ref);
    if (exact) return exact;
    const matches = this.rows.filter(
      ({ humanId, availability }) => humanId === ref && availability === "available",
    );
    if (matches.length > 1) {
      throw new ApiError(
        409,
        "ambiguous_rig",
        "More than one rig has this id",
        matches.map(({ uuid, path }) => ({
          path: uuid,
          message: path ?? "No current folder",
        })),
      );
    }
    const row = matches[0];
    if (!row) throw new ApiError(404, "not_found", "Rig not found");
    return row;
  }

  async refresh(only?: string, { keepLoaded = false } = {}): Promise<void> {
    this.#state = await refreshCatalog({
      db: this.#db,
      ctx: this.#home,
      clock: this.#clock,
      keepLoaded,
      ...(only === undefined ? {} : { only, previousLoaded: this.#state.loaded }),
    });
  }

  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.#inFlight)
      throw new ApiError(409, "rebuild_running", "An index rebuild is already running");
    // A live refresh never makes a request fail; it is short, so wait for it.
    const active = Promise.resolve(this.#live).then(work);
    this.#inFlight = active;
    try {
      return await active;
    } finally {
      this.#inFlight = undefined;
    }
  }

  async idle(): Promise<void> {
    while (this.#inFlight) await this.#inFlight.catch(() => undefined);
    await this.#live;
  }

  /**
   * Reloads a course while a job is still writing it. Calls for one course are grouped, and the
   * promise resolves after a refresh that started later than the call.
   */
  refreshSoon(uuid: string): Promise<void> {
    if (this.#closed) return Promise.resolve();
    const waiting = this.#pending.get(uuid);
    if (waiting) return waiting.done;
    let settle: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      settle = resolve;
    });
    // A slow course is reloaded less often, so this never takes most of the server's time.
    const timer = setTimeout(
      () => void this.#runLive(uuid).finally(settle),
      Math.max(LIVE_REFRESH_MS, 4 * this.#liveMs),
    );
    timer.unref();
    this.#pending.set(uuid, { done, settle, timer });
    return done;
  }

  async #runLive(uuid: string): Promise<void> {
    while (this.#inFlight || this.#live) await (this.#live ?? this.#inFlight?.catch(() => {}));
    // Calls until this point are covered by the refresh that starts now.
    this.#pending.delete(uuid);
    if (this.#closed) return;
    const start = performance.now();
    this.#live = this.refresh(uuid, { keepLoaded: true })
      .catch(() => {
        this.#logger?.warn({ rig: uuid }, "could not refresh a course while a job runs");
      })
      .finally(() => {
        this.#live = undefined;
        this.#liveMs = performance.now() - start;
        this.#logger?.debug({ rig: uuid, ms: Math.round(this.#liveMs) }, "live course refresh");
      });
    await this.#live;
  }

  /** Drops refreshes that haven't started, and waits for the one that has. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const { timer, settle } of this.#pending.values()) {
      clearTimeout(timer);
      settle();
    }
    this.#pending.clear();
    await this.idle();
  }

  async afterJob(uuid?: string): Promise<void> {
    await this.idle();
    // Multiple jobs can finish as the same refresh completes.
    while (this.#inFlight) await this.idle();
    await this.exclusive(() => this.refresh(uuid));
  }
}
