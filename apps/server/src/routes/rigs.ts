import {
  countDiagnostics,
  describeChange,
  levelId,
  phaseStates,
  type RigDetail,
  type RigSummary,
  registerRigRequestSchema,
  rigCoverage,
  rigParamsSchema,
} from "@learn-rig/contract";
import {
  type CatalogRow,
  type HomeContext,
  type LearnerDatabase,
  pathKey,
  registerRig,
  unregisterRig,
} from "@learn-rig/store";
import type { Hono } from "hono";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { RigCache } from "../rig-cache.js";

export interface RigRouteOptions {
  db: LearnerDatabase;
  home: HomeContext;
  cache: RigCache;
}

function summary({ db, cache }: RigRouteOptions, row: CatalogRow): RigSummary {
  const current = cache.get(row.uuid);
  const accent = current?.rig.manifest.accent;
  let counts: RigSummary["counts"];
  if (row.availability === "available")
    counts = db.sqlite
      .prepare<{ uuid: string }, NonNullable<RigSummary["counts"]>>(`
    SELECT (SELECT COUNT(*) FROM idx_track WHERE rig_uuid = @uuid) AS tracks,
           (SELECT COUNT(*) FROM idx_node WHERE rig_uuid = @uuid) AS nodes,
           (SELECT COUNT(*) FROM idx_layer WHERE rig_uuid = @uuid) AS layers
  `)
      .get({ uuid: row.uuid });
  return {
    uuid: row.uuid,
    id: row.humanId,
    title: row.title,
    path: row.path,
    availability: row.availability,
    discoveredVia: row.discoveredVia,
    curriculumStatus: row.curriculumStatus,
    hasPendingChangeSet: row.hasPendingChangeSet,
    contractVersion: row.contractVersion,
    indexedAt: row.indexedAt?.getTime() ?? null,
    ...(accent ? { accent } : {}),
    ...(counts ? { counts } : {}),
  };
}

function detail(options: RigRouteOptions, row: CatalogRow): RigDetail {
  const base = summary(options, row);
  const loaded = options.cache.get(row.uuid);
  const diagnostics = [...(loaded?.diagnostics ?? row.diagnostics ?? [])];
  for (const problem of row.diagnostics ?? []) {
    if (loaded && problem.code === "catalog.duplicate_uuid") diagnostics.push(problem);
  }
  const problems = { ...countDiagnostics(diagnostics), sample: diagnostics.slice(0, 20) };
  if (row.availability !== "available")
    return { ...base, availability: row.availability, problems };
  if (!loaded?.rig.curriculum) throw new Error("available rig is missing from the cache");
  const { rig } = loaded;
  const { title, mentor, boss, accent, citations, startPages, bridges, levels } = rig.manifest;
  const curriculum = loaded.rig.curriculum;
  const coverage = rigCoverage(rig);
  return {
    ...base,
    availability: "available",
    problems,
    coverage,
    manifest: {
      goal: rig.manifest.learner.goal,
      title,
      mentor,
      boss,
      citations,
      bridges,
      levels: levels.map(({ label }, index) => ({ label, id: levelId(index) })),
      ...(accent ? { accent } : {}),
      ...(startPages ? { startPages } : {}),
    },
    curriculum: {
      status: curriculum.status,
      tracks: curriculum.tracks.map(({ id, title, retired, nodes }) => ({
        id,
        title,
        retired,
        nodes: nodes.map(({ id, title, summary, role, requires, retired }) => ({
          id,
          title,
          summary,
          role,
          requires,
          retired,
        })),
      })),
      pendingChanges: (curriculum.pendingChangeSet?.changes ?? []).map(describeChange),
    },
    phases: phaseStates(rig, coverage, { availableOps: ["author", "assess"] }),
  };
}

export function mountRigRoutes(app: Hono, options: RigRouteOptions): void {
  const { cache, home } = options;
  app.get("/api/rigs", (c) =>
    c.json({ rigs: cache.rows.map((row) => summary(options, row)), unreadable: cache.unreadable }),
  );
  app.get("/api/rigs/:rig", (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    return c.json(detail(options, cache.resolve(rig)));
  });
  app.post("/api/rigs", async (c) => {
    const { path } = await jsonBody(c, registerRigRequestSchema);
    return cache.exclusive(async () => {
      const result = await registerRig(home, path);
      if (result.status === "not_a_rig")
        throw new ApiError(
          422,
          // Without details, nothing in the folder looks like a course.
          result.diagnostics.length === 0 ? "not_a_course" : "invalid_request",
          result.message,
          result.diagnostics.map(({ field, message }) => ({ path: field, message })),
        );
      if (result.status === "duplicate_uuid")
        throw new ApiError(409, "duplicate_uuid", `This uuid is used by ${result.other}`);
      await cache.refresh(result.path);
      const key = pathKey(home.platform, result.path);
      const row = cache.rows.find(
        (row) => row.path !== null && pathKey(home.platform, row.path) === key,
      );
      if (!row)
        throw new ApiError(409, "rig_unavailable", "The registered folder is no longer available");
      const output = summary(options, row);
      return result.status === "registered"
        ? c.json({ ...output, insideGitRepository: result.insideGitRepository }, 201)
        : c.json(output);
    });
  });
  app.delete("/api/rigs/:rig", (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    return cache.exclusive(async () => {
      const row = cache.resolve(rig);
      const result = await unregisterRig(home, row.path ?? row.lastKnownPath);
      if (result.status === "not_registered")
        throw new ApiError(409, "not_registered", result.message);
      await cache.refresh(row.uuid);
      return c.json(summary(options, cache.resolve(row.uuid)));
    });
  });
}
