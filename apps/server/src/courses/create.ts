import { chmod, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  humanIdSchema,
  type Job,
  type NewAnswersFile,
  type NewRigOptions,
  type NewRigRequest,
  newAnswersFileSchema,
  ulidSchema,
} from "@learn-rig/contract";
import { isReusableRigFolder, newRigWorkDir } from "@learn-rig/contract/node";
import {
  type Clock,
  type Config,
  createJobRepository,
  currentLibrary,
  findGitDir,
  gitInitSetting,
  type HomeContext,
  isFinalJob,
  type LearnerDatabase,
  readConfig,
} from "@learn-rig/store";
import { ApiError } from "../errors.js";
import type { JobRunner, SessionRequest } from "../jobs/runner.js";
import type { ServerLogger } from "../logger.js";
import type { RigCache } from "../rig-cache.js";

export const ANSWERS_FILE = "answers.json";

const posix = process.platform !== "win32";

export interface CourseCreationOptions {
  readonly db: LearnerDatabase;
  readonly home: HomeContext;
  readonly cache: RigCache;
  readonly jobs: JobRunner;
  readonly clock: Clock;
  readonly logger: ServerLogger;
  readonly newJobId: () => string;
  /** The OS temp folder, where the command keeps its staging folders. */
  readonly tmp?: string;
}

const isFolder = async (path: string) =>
  (await stat(path).catch(() => undefined))?.isDirectory() === true;

/** Whether something is in the way of a new course in this folder. */
async function folderTaken(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => undefined);
  if (info === undefined) return false;
  return !info.isDirectory() || !isReusableRigFolder(await readdir(path));
}

/** A refusal that belongs to one field of the form. */
const refuse = (status: 409 | 422, code: string, message: string, path: string) =>
  new ApiError(status, code, message, [{ path, message }]);

/**
 * Creates courses from the app's form (FEAT-029): checks what can be checked here, puts the
 * answers in a private file, starts `rig new`, and removes what it leaves behind. The answers
 * reach no argument, database row or log.
 */
export function createCourseCreation(options: CourseCreationOptions) {
  const { db, home, cache, jobs, logger, newJobId, tmp = tmpdir() } = options;
  const repo = createJobRepository(db, options.clock);
  const privateDir = (jobId: string) => join(home.layout.creating, jobId);

  // The library, the sources and the Git setting may have changed since the server started.
  async function current(): Promise<{ config: Config; library: string; isDefault: boolean }> {
    const config = await readConfig(home.home.path, home.platform);
    const library = currentLibrary(home, config);
    return { config, library: library.path, isDefault: library.from === "default" };
  }

  const needsConsent = async (config: Config, library: string) =>
    gitInitSetting(config) !== "always" && (await findGitDir(library)) === undefined;

  const knownIds = () =>
    cache.rows
      .filter(({ availability }) => availability !== "unregistered")
      .map(({ humanId }) => humanId);

  async function remove(jobId: string, path: string): Promise<boolean> {
    try {
      await rm(path, { recursive: true, force: true, maxRetries: 3 });
      return true;
    } catch (error) {
      logger.warn(
        { jobId, reason: error instanceof Error ? error.name : "unknown" },
        "could not remove the files of a new course",
      );
      return false;
    }
  }

  async function removeAll(jobId: string): Promise<void> {
    await remove(jobId, join(privateDir(jobId), ANSWERS_FILE));
    // The private folder says which work folders are ours, so it stays while one can't be removed
    // (on Windows, an agent that outlived its command keeps its folder open). The next start
    // tries again.
    if (await remove(jobId, newRigWorkDir(tmp, jobId))) await remove(jobId, privateDir(jobId));
  }

  async function writeAnswers(jobId: string, answers: NewAnswersFile): Promise<string> {
    await mkdir(home.layout.creating, { recursive: true, mode: 0o700 });
    const dir = privateDir(jobId);
    await mkdir(dir, { mode: 0o700 });
    if (posix) await chmod(dir, 0o700);
    const file = join(dir, ANSWERS_FILE);
    await writeFile(file, JSON.stringify(answers), { mode: 0o600, flag: "wx" });
    return file;
  }

  return {
    /** What the form needs to know. Of a source, only its id and type leave the server. */
    async options(): Promise<NewRigOptions> {
      const { config, library, isDefault } = await current();
      const names = await readdir(library).catch(() => []);
      const taken = new Set(knownIds());
      for (const name of names)
        if (humanIdSchema.safeParse(name).success && (await folderTaken(join(library, name))))
          taken.add(name);
      return {
        // The default folder is made when it is needed.
        library: {
          path: library,
          state: isDefault || (await isFolder(library)) ? "ready" : "missing",
        },
        needsGitConsent: await needsConsent(config, library),
        sources: Object.entries(config.sources)
          .map(([id, { type }]) => ({ id, type }))
          .sort((a, b) => (a.id < b.id ? -1 : 1)),
        takenIds: [...taken].sort(),
      };
    },

    /** Starts a creation. Nothing is written or started before every check has passed. */
    async start(request: NewRigRequest): Promise<Job> {
      const { id, gitConsent, flags, ...answers } = request;
      const { config, library, isDefault } = await current();
      if (!(await isFolder(library))) {
        // Making any other folder would hide a drive that isn't connected.
        if (!isDefault)
          throw new ApiError(409, "library_missing", "The folder for courses can't be found");
        await mkdir(library, { recursive: true });
      }
      const missing = answers.sources.findIndex((source) => !Object.hasOwn(config.sources, source));
      if (missing !== -1)
        throw refuse(
          422,
          "source_not_registered",
          "This source is not registered",
          `sources.${missing}`,
        );
      if (knownIds().includes(id) || (await folderTaken(join(library, id))))
        throw refuse(409, "course_id_taken", "A course or folder has this name", "id");
      const consent = await needsConsent(config, library);
      if (consent && !gitConsent)
        throw refuse(
          409,
          "git_consent_required",
          "The course needs a Git folder of its own",
          "gitConsent",
        );

      const jobId = newJobId();
      try {
        const file = await writeAnswers(jobId, newAnswersFileSchema.parse(answers));
        const job = jobs.startNew(
          { id, library, answers: file, sources: answers.sources, gitInit: consent, ...flags },
          jobId,
        );
        logger.debug({ jobId, op: "new" }, "course creation started");
        return job;
      } catch (cause) {
        await removeAll(jobId);
        throw cause;
      }
    },

    /** `JobRunner.onFinish`: removes what the command may have left. */
    async onJobFinish(job: Job, request: SessionRequest): Promise<void> {
      if (request.op !== "new") return;
      await removeAll(job.id);
      logger.debug({ jobId: job.id, op: "new", status: job.status }, "course creation ended");
    },

    /**
     * After `jobs.reconcile()` at startup: removes the files of creations that ended while no
     * server ran, and links a course that was saved just before its command was killed.
     */
    async reconcile(): Promise<void> {
      const names = await readdir(home.layout.creating).catch(() => []);
      for (const jobId of names) {
        if (!ulidSchema.safeParse(jobId).success) continue;
        // A command that got going has read and deleted this already.
        await remove(jobId, join(privateDir(jobId), ANSWERS_FILE));
        const job = repo.getJob(jobId);
        if (job !== undefined && !isFinalJob(job.status)) continue;
        if (
          job?.rigUuid === null &&
          typeof job.args.id === "string" &&
          repo.childJobs(jobId).some(({ commits }) => commits.length > 0)
        ) {
          const { library } = await current();
          const course = cache.at(join(library, job.args.id));
          if (course) repo.linkRig(jobId, course.uuid);
        }
        await removeAll(jobId);
      }
    },
  };
}

export type CourseCreation = ReturnType<typeof createCourseCreation>;
