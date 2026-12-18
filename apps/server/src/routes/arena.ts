import {
  type Arena,
  type ArenaAttempt,
  type ArenaRound as ArenaRoundView,
  type ArenaTrack,
  type FollowUpAnswers,
  followUpRequestSchema,
  type GradeResult,
  indexNodes,
  type PracticeItem,
  rigParamsSchema,
  roundParamsSchema,
  type ScenarioDetail,
  type ScenarioPayload,
  type Submission,
  scenarioParamsSchema,
  scenarioPayloadSchema,
  submissionParamsSchema,
  submitAnswerRequestSchema,
} from "@learn-rig/contract";
import {
  ArenaConflictError,
  type ArenaRound,
  type ArenaSubmission,
  attemptScore,
  attemptState,
  type CatalogRow,
  type Clock,
  createArenaRepository,
  filterGrade,
  firstPassingGrades,
  type LearnerDatabase,
  loadAliases,
  readProgressEvents,
  revealFor,
  rigMastery,
  scenarioStatus,
} from "@learn-rig/store";
import type { Hono } from "hono";
import type { ArenaGrading } from "../arena/grading.js";
import { ApiError, jsonBody, validate } from "../errors.js";
import type { RigCache } from "../rig-cache.js";
import { activeNodeIds, nodeTracks } from "./progress.js";

export interface ArenaRouteOptions {
  db: LearnerDatabase;
  cache: RigCache;
  clock: Clock;
  /** Starts grade jobs; without it the write routes answer 409 `not_running`. */
  grading?: ArenaGrading | undefined;
}

/** A scenario of the loaded rig, by its current id. */
interface ScenarioEntry {
  readonly item: PracticeItem;
  readonly payload: ScenarioPayload;
  readonly nodeId: string;
  readonly trackId: string;
  /** The item, its node or its track is retired. */
  readonly retired: boolean;
}

function scenarioEntries(loaded: NonNullable<ReturnType<RigCache["get"]>>) {
  const nodes = indexNodes(loaded.rig.curriculum);
  const out = new Map<string, ScenarioEntry>();
  for (const [nodeId, content] of loaded.rig.content) {
    const info = nodes.get(nodeId);
    if (info === undefined) continue;
    for (const item of content.practice) {
      if (item.kind !== "scenario" || out.has(item.id)) continue;
      const parsed = scenarioPayloadSchema.safeParse(item.payload);
      if (!parsed.success) continue;
      out.set(item.id, {
        item,
        payload: parsed.data,
        nodeId,
        trackId: info.track.id,
        retired: item.retired || info.retired,
      });
    }
  }
  return out;
}

const dimensionMax = (dimension: ScenarioPayload["rubric"]["dimensions"][number]) =>
  dimension.properties.reduce((sum, property) => sum + property.points, 0);
const scenarioMax = (payload: ScenarioPayload) =>
  payload.rubric.dimensions.reduce((sum, dimension) => sum + dimensionMax(dimension), 0);

/** The Arena (FEAT-012 TASK-008). Answer text is never logged. */
export function mountArenaRoutes(app: Hono, { db, cache, clock, grading }: ArenaRouteOptions) {
  const repo = createArenaRepository(db, clock);

  const loadedRig = (
    ref: string,
  ): { row: CatalogRow; loaded: NonNullable<ReturnType<RigCache["get"]>> } => {
    const row = cache.resolve(ref);
    const loaded = cache.get(row.uuid);
    if (row.availability !== "available" || !loaded) {
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    }
    return { row, loaded };
  };

  /** Every id an attempt at this scenario may be stored under: the current id and its aliases. */
  const scenarioIds = (rigUuid: string, entry: ScenarioEntry) => {
    const aliases = db.sqlite
      .prepare<[string, string], { id: string }>(
        "SELECT alias_id AS id FROM idx_id_alias WHERE rig_uuid = ? AND entity = 'item' AND canonical_id = ?",
      )
      .all(rigUuid, entry.item.id)
      .map(({ id }) => id);
    return [...new Set([entry.item.id, ...entry.item.formerly, ...aliases])];
  };

  const findScenario = (rigUuid: string, entries: Map<string, ScenarioEntry>, id: string) => {
    const canonical = loadAliases(db, rigUuid).item(rigUuid, id);
    return (
      entries.get(canonical) ??
      [...entries.values()].find((entry) => entry.item.formerly.includes(id))
    );
  };

  /** Rounds that earned a scenario's first-pass XP, as `submission:round`. */
  const firstPasses = (rigUuid: string) => {
    const { events } = readProgressEvents(db, { rigUuid });
    const first = firstPassingGrades(events, loadAliases(db, rigUuid));
    const out = new Set<string>();
    for (const event of events) {
      if (event.type === "scenario_graded" && first.has(event.id)) {
        out.add(`${event.data.submission_id}:${event.data.round_no}`);
      }
    }
    return out;
  };

  const roundView = (
    round: ArenaRound,
    revealed: boolean,
    passes: ReadonlySet<string>,
  ): ArenaRoundView => ({
    roundNo: round.roundNo,
    status: round.status,
    answer: round.answer as ArenaRoundView["answer"],
    jobId: round.jobId,
    ...(round.status === "graded" && round.grade !== null
      ? { grade: filterGrade(round.grade, revealed) }
      : {}),
    ...(round.status === "failed" && round.failure !== null ? { failure: round.failure } : {}),
    firstPass: passes.has(`${round.submissionId}:${round.roundNo}`),
    submittedAt: round.submittedAt.getTime(),
    gradedAt: round.gradedAt?.getTime() ?? null,
  });

  const submissionView = (
    submission: ArenaSubmission,
    entry: ScenarioEntry | undefined,
  ): Submission => {
    const attempts =
      entry === undefined
        ? [submission]
        : repo.listAttempts(submission.rigUuid, scenarioIds(submission.rigUuid, entry));
    const revealed = revealFor(attempts);
    const passes = firstPasses(submission.rigUuid);
    return {
      id: submission.id,
      scenarioId: entry?.item.id ?? submission.scenarioItemId,
      nodeId: entry?.nodeId ?? submission.nodeId,
      state: attemptState(submission.rounds, submission.finishedAt),
      current: entry !== undefined && submission.contentHash === entry.item.contentHash,
      createdAt: submission.createdAt.getTime(),
      finishedAt: submission.finishedAt?.getTime() ?? null,
      rounds: submission.rounds.map((round) => roundView(round, revealed, passes)),
      ...(revealed && entry !== undefined ? { reference: entry.payload.reference } : {}),
    };
  };

  /** A submission of this rig, with its scenario as the loaded rig has it now. */
  const submissionOf = ({ rig, id }: { rig: string; id: number }) => {
    const { row, loaded } = loadedRig(rig);
    const submission = repo.getSubmission(id);
    if (submission === undefined || submission.rigUuid !== row.uuid) {
      throw new ApiError(404, "not_found", "Submission not found");
    }
    const entry = findScenario(row.uuid, scenarioEntries(loaded), submission.scenarioItemId);
    return { row, submission, entry };
  };

  /** The scenario must still exist, be active and match the attempt's version. */
  const requireCurrent = (submission: ArenaSubmission, entry: ScenarioEntry | undefined) => {
    if (entry === undefined || submission.contentHash !== entry.item.contentHash) {
      throw new ApiError(
        409,
        "scenario_changed",
        "This scenario changed since the attempt began; start a new attempt",
      );
    }
    if (entry.retired) throw new ApiError(409, "scenario_retired", "This scenario is retired");
    return entry;
  };

  const requireGrading = () => {
    if (grading === undefined) {
      throw new ApiError(409, "not_running", "Grading is not available");
    }
    return grading;
  };

  const conflict = <T>(write: () => T): T => {
    try {
      return write();
    } catch (cause) {
      if (cause instanceof ArenaConflictError) {
        throw cause.code === "not_found"
          ? new ApiError(404, "not_found", "Submission not found")
          : new ApiError(409, cause.code, cause.message);
      }
      throw cause;
    }
  };

  /** Starts grading a stored round; when the job cannot start the round is failed (409). */
  const startRound = (submission: ArenaSubmission, entry: ScenarioEntry, round: ArenaRound) => {
    const round1 = submission.rounds.find((candidate) => candidate.roundNo === 1);
    if (round1 === undefined) throw new Error("an attempt has no round 1");
    const { sections } = round1.answer as { sections: Record<string, string> };
    let followUp: { round1: GradeResult; answers: FollowUpAnswers } | undefined;
    if (round.roundNo === 2) {
      // The store adds round 2 only after round 1 was graded.
      if (round1.grade === null) throw new Error("round 2 without a round-1 grade");
      followUp = {
        round1: round1.grade,
        answers: (round.answer as { answers: FollowUpAnswers }).answers,
      };
    }
    return requireGrading().startRound({
      rigUuid: submission.rigUuid,
      scenario: entry.item.id,
      submissionId: submission.id,
      roundId: round.id,
      round: round.roundNo,
      expectHash: entry.item.contentHash,
      submission: { sections },
      followUp,
    });
  };

  app.get("/api/rigs/:rig/arena", (c) => {
    const { rig } = validate(rigParamsSchema, c.req.param());
    const { row, loaded } = loadedRig(rig);
    const entries = scenarioEntries(loaded);
    const mastery = rigMastery(
      db,
      row.uuid,
      activeNodeIds(cache, row.uuid),
      nodeTracks(cache, row.uuid),
    ).nodes;
    const tracks: ArenaTrack[] = [];
    let passed = 0;
    for (const track of loaded.rig.curriculum?.tracks ?? []) {
      if (track.retired) continue;
      const boss = track.nodes.find((node) => node.role === "boss" && !node.retired);
      if (boss === undefined) continue;
      let bossPassed = false;
      const scenarios = [...entries.values()]
        .filter((entry) => entry.nodeId === boss.id && !entry.retired)
        .map((entry) => {
          const attempts = repo.listAttempts(row.uuid, scenarioIds(row.uuid, entry));
          const status = scenarioStatus(attempts);
          if (attempts.some((a) => a.rounds.some((r) => r.status === "graded" && r.isPassed))) {
            bossPassed = true;
          }
          const best = attempts
            .flatMap((attempt) => attempt.rounds)
            .filter((r) => r.status === "graded" && r.score !== null && r.maxScore !== null)
            .sort(
              (a, b) => (b.score ?? 0) / (b.maxScore ?? 1) - (a.score ?? 0) / (a.maxScore ?? 1),
            )[0];
          return {
            id: entry.item.id,
            title: entry.payload.title,
            maxScore: scenarioMax(entry.payload),
            passPoints: entry.payload.rubric.passPoints,
            status,
            ...(best?.score != null && best.maxScore != null
              ? { best: { score: best.score, maxScore: best.maxScore } }
              : {}),
            attempts: attempts.length,
          };
        });
      if (bossPassed) passed++;
      tracks.push({
        trackId: track.id,
        title: track.title,
        boss: { nodeId: boss.id, title: boss.title, mastery: mastery[boss.id] ?? "unseen" },
        scenarios,
      });
    }
    const { mentor, boss } = loaded.rig.manifest;
    return c.json<Arena>({
      mentor: { name: mentor.name, voice: mentor.voice },
      boss: { flavor: boss.flavor, ...(boss.noun === undefined ? {} : { noun: boss.noun }) },
      tracks,
      counts: { bosses: tracks.length, passed },
    });
  });

  app.get("/api/rigs/:rig/scenarios/:id", (c) => {
    const { rig, id } = validate(scenarioParamsSchema, c.req.param());
    const { row, loaded } = loadedRig(rig);
    const entry = findScenario(row.uuid, scenarioEntries(loaded), id);
    if (entry === undefined) throw new ApiError(404, "not_found", "Scenario not found");
    const attempts = repo.listAttempts(row.uuid, scenarioIds(row.uuid, entry));
    const revealed = revealFor(attempts);
    const { payload, item } = entry;
    return c.json<ScenarioDetail>({
      id: item.id,
      nodeId: entry.nodeId,
      trackId: entry.trackId,
      title: payload.title,
      prompt: payload.prompt,
      template: payload.template.map(({ id, label, guidance }) => ({ id, label, guidance })),
      dimensions: payload.rubric.dimensions.map((dimension) => ({
        id: dimension.id,
        label: dimension.label,
        maxScore: dimensionMax(dimension),
      })),
      maxScore: scenarioMax(payload),
      passPoints: payload.rubric.passPoints,
      contentHash: item.contentHash,
      retired: entry.retired,
      revealed,
      ...(revealed
        ? {
            rubric: {
              dimensions: payload.rubric.dimensions.map((dimension) => ({
                id: dimension.id,
                label: dimension.label,
                properties: dimension.properties.map(({ id, text, points }) => ({
                  id,
                  text,
                  points,
                })),
              })),
              passPoints: payload.rubric.passPoints,
            },
            reference: payload.reference,
          }
        : {}),
      attempts: attempts.map((attempt): ArenaAttempt => {
        const score = attemptScore(attempt.rounds);
        return {
          id: attempt.id,
          state: attemptState(attempt.rounds, attempt.finishedAt),
          createdAt: attempt.createdAt.getTime(),
          ...(score ?? {}),
          current: attempt.contentHash === item.contentHash,
        };
      }),
    });
  });

  app.post("/api/rigs/:rig/scenarios/:id/submissions", async (c) => {
    const { rig, id } = validate(scenarioParamsSchema, c.req.param());
    const { row, loaded } = loadedRig(rig);
    const entry = findScenario(row.uuid, scenarioEntries(loaded), id);
    if (entry === undefined) throw new ApiError(404, "not_found", "Scenario not found");
    if (entry.retired) throw new ApiError(409, "scenario_retired", "This scenario is retired");
    const { sections } = await jsonBody(c, submitAnswerRequestSchema);
    const expected = entry.payload.template.map(({ id }) => id);
    const missing = expected.filter((key) => !(key in sections));
    const extra = Object.keys(sections).filter((key) => !expected.includes(key));
    if (missing.length > 0 || extra.length > 0) {
      throw new ApiError(422, "invalid_request", "The sections do not match the template", [
        ...missing.map((key) => ({ path: `sections.${key}`, message: "missing section" })),
        ...extra.map((key) => ({ path: `sections.${key}`, message: "not a template section" })),
      ]);
    }
    requireGrading();
    const submission = conflict(() =>
      repo.createSubmission({
        rigUuid: row.uuid,
        scenarioItemId: entry.item.id,
        nodeId: entry.nodeId,
        contentHash: entry.item.contentHash,
        sections,
      }),
    );
    const round = submission.rounds[0];
    if (round === undefined) throw new Error("a new submission has no round");
    await startRound(submission, entry, round);
    return c.json<Submission>(
      submissionView(repo.getSubmission(submission.id) ?? submission, entry),
      202,
    );
  });

  app.get("/api/rigs/:rig/submissions/:id", (c) => {
    const { submission, entry } = submissionOf(validate(submissionParamsSchema, c.req.param()));
    return c.json<Submission>(submissionView(submission, entry));
  });

  app.post("/api/rigs/:rig/submissions/:id/followup", async (c) => {
    const { submission, entry: found } = submissionOf(
      validate(submissionParamsSchema, c.req.param()),
    );
    const { answers } = await jsonBody(c, followUpRequestSchema);
    const entry = requireCurrent(submission, found);
    const round1 = submission.rounds.find((round) => round.roundNo === 1);
    const asked = new Set((round1?.grade?.followUps ?? []).map(({ n }) => n));
    const unasked = answers.filter(({ question }) => !asked.has(question));
    if (round1?.status === "graded" && unasked.length > 0) {
      throw new ApiError(
        422,
        "invalid_request",
        "Answer only the questions the mentor asked",
        unasked.map(({ question }) => ({
          path: "answers",
          message: `there is no question ${question}`,
        })),
      );
    }
    requireGrading();
    const round = conflict(() => repo.addFollowUp(submission.id, answers));
    const updated = repo.getSubmission(submission.id) ?? submission;
    await startRound(updated, entry, round);
    return c.json<Submission>(
      submissionView(repo.getSubmission(submission.id) ?? updated, entry),
      202,
    );
  });

  app.post("/api/rigs/:rig/submissions/:id/finish", (c) => {
    const { submission, entry } = submissionOf(validate(submissionParamsSchema, c.req.param()));
    const finished = conflict(() => repo.finishAttempt(submission.id));
    return c.json<Submission>(submissionView(finished, entry));
  });

  app.post("/api/rigs/:rig/submissions/:id/rounds/:round/retry", async (c) => {
    const { round: roundNo, ...params } = validate(roundParamsSchema, c.req.param());
    const { submission, entry: found } = submissionOf(params);
    const target = submission.rounds.find((round) => round.roundNo === roundNo);
    if (target === undefined) throw new ApiError(404, "not_found", "Round not found");
    const entry = requireCurrent(submission, found);
    requireGrading();
    const round = conflict(() => repo.retryRound(target.id));
    const updated = repo.getSubmission(submission.id) ?? submission;
    await startRound(updated, entry, round);
    return c.json<Submission>(
      submissionView(repo.getSubmission(submission.id) ?? updated, entry),
      202,
    );
  });
}
