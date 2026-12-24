import {
  CURRICULUM_FILE,
  type Diagnostic,
  type LoadResult,
  RIG_MANIFEST_FILE,
  warning,
} from "@learn-rig/contract";
import { isSameOrInside } from "@learn-rig/contract/node";
import { eq } from "drizzle-orm";
import type { LearnerDatabase } from "../db/open.js";
import { rig } from "../db/schema.js";
import { type DiscoveryResult, pathKey } from "../discovery/discover.js";
import type { Config, HomeContext } from "../home/config.js";

export type CatalogRow = typeof rig.$inferSelect;

interface CatalogInput {
  rows: readonly CatalogRow[];
  discovery: DiscoveryResult;
  loads: ReadonlyMap<string, LoadResult>;
  config: Config;
  library: string;
  platform: HomeContext["platform"];
  now: number;
}

export function planCatalog({
  rows,
  discovery,
  loads,
  config,
  library,
  platform,
  now,
}: CatalogInput) {
  const previous = new Map(rows.map((row) => [row.uuid, row]));
  const upserts: CatalogRow[] = [];
  const unreadable: { path: string; message: string }[] = [];
  const time = new Date(now);
  const duplicates = new Map(
    discovery.duplicates.map((duplicate) => [duplicate.uuid, duplicate.others]),
  );
  const found = new Set<string>();

  for (const candidate of discovery.rigs) {
    const { identity, path, origin } = candidate;
    if (!identity) {
      unreadable.push({ path, message: candidate.problem ?? "rig.yaml has no readable uuid" });
      continue;
    }
    found.add(identity.uuid);
    const prior = previous.get(identity.uuid);
    const loaded = loads.get(identity.uuid);
    const problems: Diagnostic[] = [...(loaded?.diagnostics ?? candidate.diagnostics)];
    const extra = duplicates.get(identity.uuid) ?? [];
    for (const path of extra)
      problems.unshift(
        warning(
          "catalog.duplicate_uuid",
          RIG_MANIFEST_FILE,
          "uuid",
          `another folder has this uuid: ${path}`,
        ),
      );
    const model = loaded?.rig;
    const invalid =
      !model?.curriculum ||
      problems.some(
        (diagnostic) =>
          diagnostic.severity === "error" &&
          // The course is whole without its waiting changes, which the plan page can discard.
          !diagnostic.field.startsWith("pendingChangeSet") &&
          [RIG_MANIFEST_FILE, CURRICULUM_FILE].includes(diagnostic.file),
      );
    const availability =
      (loaded?.compatibility ?? candidate.compatibility) === "incompatible"
        ? "incompatible"
        : invalid
          ? "invalid"
          : "available";
    upserts.push({
      uuid: identity.uuid,
      humanId: identity.id ?? prior?.humanId ?? identity.uuid,
      title: identity.title ?? prior?.title ?? "Untitled rig",
      contractVersion: identity.contract?.slice(0, 32) ?? null,
      path,
      lastKnownPath: path,
      discoveredVia: origin,
      availability,
      curriculumStatus: model?.curriculum?.status ?? null,
      hasPendingChangeSet: model?.curriculum?.pendingChangeSet !== undefined,
      diagnostics: problems.length ? problems.slice(0, 50) : null,
      firstSeenAt: prior?.firstSeenAt ?? time,
      indexedAt: prior?.indexedAt ?? null,
      updatedAt: time,
    });
  }
  for (const prior of rows) {
    if (found.has(prior.uuid)) continue;
    const stillConfigured =
      config.rigs.some(
        (path) => pathKey(platform, path) === pathKey(platform, prior.lastKnownPath),
      ) ||
      [library, ...config.roots].some((root) =>
        isSameOrInside(platform, prior.lastKnownPath, root),
      );
    upserts.push({
      ...prior,
      updatedAt: time,
      path: null,
      discoveredVia: null,
      availability: stillConfigured ? "missing" : "unregistered",
    });
  }
  const pathClears = upserts
    .filter((row) => {
      const old = previous.get(row.uuid)?.path;
      return old !== null && old !== undefined && old !== row.path;
    })
    .map(({ uuid }) => uuid);
  return { upserts, pathClears, unreadable };
}

export function syncCatalog(database: LearnerDatabase, plan: ReturnType<typeof planCatalog>): void {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    for (const uuid of plan.pathClears)
      db.update(rig).set({ path: null }).where(eq(rig.uuid, uuid)).run();
    for (const row of plan.upserts)
      db.insert(rig).values(row).onConflictDoUpdate({ target: rig.uuid, set: row }).run();
  })();
}
