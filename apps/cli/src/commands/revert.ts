import { existsSync } from "node:fs";
import { join } from "node:path";
import { RIG_MANIFEST_FILE } from "@learn-rig/contract";
import { earlierBuildToUndo, inspectRepo, locateRevertRig, revertOp } from "@learn-rig/runner";
import type { Command } from "commander";
import type { CliIo } from "../main.js";
import { addOpOptions, gitEnvOf, type OpFlags, runOpCommand } from "../op-command.js";

interface RevertFlags extends OpFlags {
  readonly rig?: string;
}

/** `rig revert <id> [--rig <rig>]`: undoes everything a job or build committed, in one commit. */
export function registerRevert(program: Command, io: CliIo): void {
  const cmd = program
    .command("revert")
    .description(
      "undo everything a job or a whole build committed, in one new commit (refused when later commits changed the same files)",
    )
    .argument("<job-id>", "the job or build to undo (printed when it ran)")
    .option("--rig <rig>", "the rig the job ran on (needed only when its job log is gone)");
  addOpOptions(cmd, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    async (jobId: string, flags: RevertFlags) => {
      let logs = "";
      await runOpCommand(
        io,
        revertOp,
        async ({ jobsDir, locksDir, resolve }) => {
          logs = jobsDir;
          return locateRevertRig({
            jobsDir,
            locksDir,
            jobId,
            ...(flags.rig === undefined ? {} : { rigDir: await resolve(flags.rig) }),
            preferRigDir: flags.jobId !== undefined && flags.rig !== undefined,
          });
        },
        { job: jobId, ...(flags.rig === undefined ? {} : { rig: flags.rig }) },
        flags,
        {
          emptyMessage: `job ${jobId} left nothing to undo`,
          async afterSuccess(dir) {
            if (!existsSync(join(dir, RIG_MANIFEST_FILE)))
              return "the rig folder is now empty in git (the job that created the rig was undone)";
            const { repo } = await inspectRepo(dir, { env: gitEnvOf(io.env) });
            const earlier = repo && (await earlierBuildToUndo({ jobsDir: logs, jobId, repo }));
            return earlier
              ? `This build continued an earlier one. Undo that too with: rig revert ${earlier}`
              : undefined;
          },
        },
      );
    },
  );
}
