import {
  type CatalogRow,
  type Clock,
  type HomeContext,
  type LearnerDatabase,
  type LoadedRig,
  refreshCatalog,
} from "@learn-rig/store";
import { ApiError } from "./errors.js";

export class RigCache {
  readonly #db: LearnerDatabase;
  readonly #home: HomeContext;
  readonly #clock: Clock;
  #state: Awaited<ReturnType<typeof refreshCatalog>> = {
    rigs: [],
    unreadable: [],
    loaded: new Map(),
  };
  #inFlight: Promise<unknown> | undefined;

  constructor(db: LearnerDatabase, home: HomeContext, clock: Clock) {
    this.#db = db;
    this.#home = home;
    this.#clock = clock;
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

  async refresh(only?: string): Promise<void> {
    this.#state = await refreshCatalog({
      db: this.#db,
      ctx: this.#home,
      clock: this.#clock,
      ...(only === undefined ? {} : { only, previousLoaded: this.#state.loaded }),
    });
  }

  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.#inFlight)
      throw new ApiError(409, "rebuild_running", "An index rebuild is already running");
    const active = Promise.resolve().then(work);
    this.#inFlight = active;
    try {
      return await active;
    } finally {
      this.#inFlight = undefined;
    }
  }

  async idle(): Promise<void> {
    while (this.#inFlight) await this.#inFlight.catch(() => undefined);
  }

  async afterJob(uuid?: string): Promise<void> {
    await this.idle();
    // Multiple jobs can finish as the same refresh completes.
    while (this.#inFlight) await this.idle();
    await this.exclusive(() => this.refresh(uuid));
  }
}
