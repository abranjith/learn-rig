// @module-tag git
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { authorOp } from "../../src/ops/author.js";
import { runJob } from "../../src/pipeline/job.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { makeTempRig } from "../helpers/temp-repo.js";
import { makeJobDirs, testEnv, workspaceAgent } from "../helpers/test-ops.js";

it("fails before starting the agent when no planned page opens and no other source exists", async () => {
  const temp = await makeTempRig("aws-mini");
  const dirs = await makeJobDirs();
  try {
    const curriculum = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(
      curriculum,
      readFileSync(curriculum, "utf8").replace(
        "      - id: networking-boss",
        "      - id: extra-topic\n        title: Extra topic\n      - id: networking-boss",
      ),
    );
    const dir = join(temp.rigDir, "nodes", "extra-topic");
    mkdirSync(dir);
    const plan = readFileSync(join(temp.rigDir, "nodes/subnets-and-routing/sources.yaml"), "utf8");
    writeFileSync(
      join(dir, "sources.yaml"),
      `records: []\n${plan.slice(plan.indexOf("planned:"), plan.indexOf("requests:"))}`,
    );
    await temp.git("add", ".");
    await temp.git("commit", "-qm", "add a topic with only planned pages");
    const adapter = workspaceAgent(() => []);
    const env = testEnv(temp, dirs, {
      adapter,
      skillsDir: AUTHOR_SKILLS,
      registry: {
        "aws-docs": {
          type: "mcp",
          readTools: [],
          addedAt: "2026-12-14T00:00:00Z",
          server: { id: "aws-docs", transport: "stdio", command: "unused", args: [], env: {} },
        },
      },
    });
    const result = await runJob(
      authorOp,
      temp.rigDir,
      { node: "extra-topic", level: "L0" },
      {},
      env,
    );
    expect(result).toMatchObject({
      exitCode: 1,
      commits: 0,
      tasks: [{ error: { code: "source.none_readable" } }],
    });
    expect(adapter.calls).toHaveLength(0);
  } finally {
    await dirs.cleanup();
    await temp.cleanup();
  }
}, 60000);
