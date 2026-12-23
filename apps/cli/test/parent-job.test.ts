// @module-tag git
import { rmSync } from "node:fs";
import { hostname } from "node:os";
import { runParentJob } from "@learn-rig/runner";
import {
  createJobRepository,
  importJobLogs,
  jobLiveness,
  openDatabase,
  processExists,
} from "@learn-rig/store";
import { expect, it } from "vitest";
import { makeTempRig } from "../../../packages/runner/test/helpers/temp-repo.js";
import {
  followUp,
  makeJobDirs,
  testEnv,
  testPoolOp,
  workspaceAgent,
} from "../../../packages/runner/test/helpers/test-ops.js";
import { tempDir } from "./helpers/io.js";

const NODES = ["exhale-underwater", "side-breathing"];

it("the store sees a running parent as alive, and imports it with its children", async () => {
  const temp = await makeTempRig("swimming-mini");
  const dirs = await makeJobDirs();
  const home = tempDir("learn-rig-parent-");
  const db = openDatabase(home);
  const live = () =>
    jobLiveness({ locksDir: dirs.locksDir, hostname: hostname(), isAlive: processExists });
  try {
    const adapter = workspaceAgent((ws) => {
      ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp(`q-${ws.call}`, "New?")}`);
      return [];
    });
    const result = await runParentJob(
      { op: "new", opVersion: "1.2.0", rigDir: temp.rigDir, logArgs: {} },
      testEnv(temp, dirs, { adapter }),
      async (child, parent) => {
        for (const node of NODES) {
          expect([...(await live())]).toEqual([parent.jobId]);
          await child(testPoolOp, { nodes: [node] });
        }
        expect([...(await live())]).toEqual([parent.jobId]);
        return { status: "succeeded", value: undefined };
      },
    );
    expect([...(await live())]).toEqual([]);

    const clock = Date.now;
    db.sqlite
      .prepare(
        "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'swim', 'Swim', ?, 'available', 0, 0)",
      )
      .run(result.jobs[0]?.rig.uuid, temp.rigDir);
    const found = await importJobLogs(db, { jobsDir: dirs.jobsDir, clock, live: new Set() });
    expect(found.imported).toBe(3);
    const jobs = createJobRepository(db, clock);
    expect(jobs.getJob(result.jobId)).toMatchObject({ parentJobId: null, status: "succeeded" });
    for (const { jobId } of result.jobs) {
      expect(jobs.getJob(jobId)).toMatchObject({ parentJobId: result.jobId, status: "succeeded" });
    }
  } finally {
    db.close();
    rmSync(home, { recursive: true, force: true });
    await temp.cleanup();
    await dirs.cleanup();
  }
}, 60_000);
