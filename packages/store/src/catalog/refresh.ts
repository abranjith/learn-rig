import {
  CURRICULUM_FILE,
  type Diagnostic,
  error,
  type LoadResult,
  loadRig,
  RIG_MANIFEST_FILE,
  type Rig,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { rig } from "../db/schema.js";
import { discoverRigs, pathKey, realPathOrOriginal } from "../discovery/discover.js";
import { currentLibrary } from "../discovery/register.js";
import type { HomeContext } from "../home/config.js";
import { readConfig } from "../home/config.js";
import { buildIndexRows } from "../index/build.js";
import { clearRigIndex, writeRigIndex } from "../index/write.js";
import { type CatalogRow, planCatalog, syncCatalog } from "./sync.js";

export interface LoadedRig {
  rig: Rig;
  diagnostics: readonly Diagnostic[];
}

/** Whether the manifest and the outline can be used. */
function isReadable({ rig, diagnostics }: LoadResult): boolean {
  return (
    rig?.curriculum !== undefined &&
    !diagnostics.some(
      ({ severity, file }) =>
        severity === "error" && [RIG_MANIFEST_FILE, CURRICULUM_FILE].includes(file),
    )
  );
}

export async function refreshCatalog({
  db,
  ctx,
  clock,
  only,
  previousLoaded,
  keepLoaded = false,
}: {
  db: LearnerDatabase;
  ctx: HomeContext;
  clock: Clock;
  only?: string;
  previousLoaded?: ReadonlyMap<string, LoadedRig>;
  /**
   * For a refresh while a job writes: a course that can't be read right now keeps its last loaded
   * copy and its index. The next refresh corrects it.
   */
  keepLoaded?: boolean;
}): Promise<{
  rigs: CatalogRow[];
  unreadable: { path: string; message: string }[];
  loaded: Map<string, LoadedRig>;
}> {
  const config = await readConfig(ctx.home.path, ctx.platform);
  const library = currentLibrary(ctx, config);
  const discovery = await discoverRigs({ ...ctx, library }, config);
  const prior = db.db.select().from(rig).all();
  const priorById = new Map(prior.map((row) => [row.uuid, row]));
  const target = only && pathKey(ctx.platform, await realPathOrOriginal(only));
  const loads = new Map<string, LoadResult>();
  const indexes = new Map<string, ReturnType<typeof buildIndexRows>>();
  const reused = new Map<string, LoadedRig>();
  const reuse = (uuid: string, cached: LoadedRig) => {
    reused.set(uuid, cached);
    loads.set(uuid, { ...cached, compatibility: "compatible" });
  };
  const candidates = !keepLoaded
    ? discovery.rigs
    : discovery.rigs.map((candidate) => {
        if (candidate.identity) return candidate;
        // A half-written manifest names no course, but its folder does.
        const before = prior.find(
          ({ uuid, path }) => path === candidate.path && previousLoaded?.has(uuid),
        );
        const cached = before && previousLoaded?.get(before.uuid);
        return cached
          ? { ...candidate, identity: cached.rig.manifest, compatibility: "compatible" as const }
          : candidate;
      });

  for (const candidate of candidates) {
    const uuid = candidate.identity?.uuid;
    if (!uuid) continue;
    const before = priorById.get(uuid);
    const cached = previousLoaded?.get(uuid);
    if (
      target &&
      target !== uuid &&
      target !== pathKey(ctx.platform, candidate.path) &&
      candidate.compatibility === "compatible" &&
      before?.path === candidate.path &&
      cached
    ) {
      reuse(uuid, cached);
      continue;
    }
    try {
      const parsed = await loadRig(await createFsReader(candidate.path));
      // The folder may have been replaced between discovery and loading.
      if (parsed.rig && parsed.rig.manifest.uuid !== uuid) throw new Error("rig uuid changed");
      if (keepLoaded && cached && before?.path === candidate.path && !isReadable(parsed)) {
        reuse(uuid, cached);
        continue;
      }
      const rows = parsed.rig ? buildIndexRows(parsed.rig) : undefined;
      if (rows) indexes.set(uuid, rows);
      loads.set(uuid, {
        ...parsed,
        diagnostics: [
          ...parsed.diagnostics,
          ...(parsed.rig ? validateRig(parsed.rig) : []),
          ...(rows?.diagnostics ?? []),
        ],
      });
    } catch {
      if (keepLoaded && cached && before?.path === candidate.path) {
        reuse(uuid, cached);
        continue;
      }
      loads.set(uuid, {
        rig: undefined,
        compatibility: candidate.compatibility,
        diagnostics: [
          error(
            "catalog.read",
            RIG_MANIFEST_FILE,
            "(root)",
            "could not read the rig; rebuild the index to retry",
          ),
        ],
      });
    }
  }
  const normalized = {
    ...config,
    roots: await Promise.all(config.roots.map(realPathOrOriginal)),
    rigs: await Promise.all(config.rigs.map(realPathOrOriginal)),
  };
  const now = clock();
  const plan = planCatalog({
    rows: prior,
    discovery: {
      ...discovery,
      rigs: candidates.map((candidate) => {
        const cached = candidate.identity && reused.get(candidate.identity.uuid);
        return cached ? { ...candidate, identity: cached.rig.manifest } : candidate;
      }),
    },
    loads,
    config: normalized,
    library: await realPathOrOriginal(library.path),
    platform: ctx.platform,
    now,
  });
  const loaded = new Map(reused);

  db.sqlite.transaction(() => {
    syncCatalog(db, plan);
    for (const row of plan.upserts) {
      if (reused.has(row.uuid)) continue;
      const fromDisk = loads.get(row.uuid);
      const index = indexes.get(row.uuid);
      if (row.availability !== "available" || !fromDisk?.rig || !index) {
        clearRigIndex(db, row.uuid);
        continue;
      }
      loaded.set(row.uuid, { rig: fromDisk.rig, diagnostics: fromDisk.diagnostics });
      writeRigIndex(db, row.uuid, index, now);
    }
  })();
  return { rigs: db.db.select().from(rig).all(), unreadable: plan.unreadable, loaded };
}
