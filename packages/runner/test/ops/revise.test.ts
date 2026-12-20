// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { AgentEventDraft } from "../../src/agent/types.js";
import { planRigFolder, prepareRigFolder } from "../../src/new-rig/prepare.js";
import { approveOp } from "../../src/ops/approve.js";
import { newOp } from "../../src/ops/new.js";
import { revertOp } from "../../src/ops/revert.js";
import { reviseOp, withPendingChangeSet } from "../../src/ops/revise.js";
import { runJob } from "../../src/pipeline/job.js";
import { loadSkill } from "../../src/skills/load.js";
import { DESIGN_CURRICULUM, DESIGN_PROPOSAL, design, SKILLS_DIR } from "../helpers/designer.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  notesRegistry,
  testEnv,
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";

const UUID = "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e";
const NOW = new Date("2026-12-14T10:00:00.000Z");

let temp: TempRig;
let dirs: JobDirs;
let rigDir: string;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

/** The registry with the notes folder and aws-mini's documentation server. */
function registry() {
  return {
    ...notesRegistry(dirs),
    "aws-docs": {
      type: "mcp" as const,
      server: {
        transport: "stdio" as const,
        id: "aws-docs",
        command: "docs-server",
        args: [],
        env: {},
      },
      readTools: [],
      addedAt: "2026-12-12T00:00:00.000Z",
    },
  };
}

function envFor(handler: (ws: Workspace) => AgentEventDraft[]) {
  const adapter = workspaceAgent(handler);
  return {
    adapter,
    env: testEnv(temp, dirs, {
      adapter,
      registry: registry(),
      skillsDir: SKILLS_DIR,
      newUuid: () => UUID,
      clock: () => NOW,
    }),
  };
}

const git = (...args: string[]) => temp.git("-C", rigDir, ...args);
const committed = async (path: string) => git("show", `HEAD:${path}`);
const commitCount = async () => Number((await git("rev-list", "--count", "HEAD")).trim());

/** A rig made by `new` (a proposed topic list), optionally with an accepted proposal. */
async function proposedRig(options: { readonly acceptedProposal?: boolean } = {}): Promise<void> {
  temp = await makeTempRig("swimming-mini", { repo: false });
  rigDir = join(temp.root, "library", "knots");
  await prepareRigFolder(await planRigFolder(rigDir, { gitInit: "yes", env: temp.env }), {
    env: temp.env,
  });
  const files =
    options.acceptedProposal === true ? { "proposals/rope-drill.md": DESIGN_PROPOSAL } : {};
  const { env } = envFor((ws) => design(ws, { files }));
  const made = await runJob(
    newOp,
    rigDir,
    { id: "knots", topic: "Tying knots", dir: rigDir },
    {},
    env,
  );
  expect(made.status).toBe("succeeded");
  if (options.acceptedProposal === true) {
    const path = join(rigDir, "proposals", "rope-drill.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: proposed", "status: accepted"));
    await git("commit", "-qam", "accept the proposal");
  }
}

/** The aws-mini paper rig: an approved topic list with content. */
async function approvedRig(): Promise<void> {
  temp = await makeTempRig("aws-mini");
  rigDir = temp.rigDir;
}

/** A change-set step: writes `change-set.yaml` (and, optionally, other files). */
function changeSet(yaml: string, extra: (ws: Workspace) => void = () => {}) {
  return (ws: Workspace): AgentEventDraft[] => {
    ws.write("change-set.yaml", yaml);
    extra(ws);
    return [usageEvent(0.1)];
  };
}

const ADD_AND_RENAME = [
  "changes:",
  "  - type: add",
  "    track: networking",
  "    after: subnets-and-routing",
  "    node:",
  "      id: nat-gateways",
  "      title: Gateways to the outside",
  "      summary: How private machines reach the outside world.",
  "      requires: [vpc-basics]",
  "  - type: rename",
  "    id: subnets-and-routing",
  "    newId: subnets",
  "",
].join("\n");

describe("revise on a proposed topic list", { timeout: 90_000 }, () => {
  it("a free rewrite that drops and renames nodes is one valid commit", async () => {
    await proposedRig();
    const before = await commitCount();
    const rewritten = DESIGN_CURRICULUM.replace(
      / {6}- id: figure-eight\n[\s\S]*?requires: \[overhand\]\n/,
      "",
    ).replace("id: overhand", "id: stopper-knot");
    const { adapter, env } = envFor((ws) => {
      expect(ws.read("note.md")).toBe("Fewer knots, please.\n");
      ws.write("curriculum.yaml", rewritten);
      return [usageEvent(0.1)];
    });
    const result = await runJob(reviseOp, rigDir, { note: "Fewer knots, please." }, {}, env);
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await commitCount()).toBe(before + 1);
    const nodes = parse(await committed("curriculum.yaml")).tracks[0].nodes.map(
      (node: { id: string }) => node.id,
    );
    expect(nodes).toEqual(["basics-overview", "stopper-knot", "basics-boss"]);
    expect(await git("log", "-1", "--format=%s")).toBe("rig revise: proposed");
    expect(adapter.calls[0]?.prompt).toContain("Mode: proposed");
  });

  it("the agent's uuid and source policy are replaced by the HEAD values", async () => {
    await proposedRig();
    const { env } = envFor((ws) => {
      ws.write(
        "rig.yaml",
        ws
          .read("rig.yaml")
          .replace(UUID, "11111111-1111-4111-8111-111111111111")
          .replace("title: Knots for beginners", "title: Knots, revised"),
      );
      ws.write(
        "rig.yaml",
        `${ws.read("rig.yaml").replace(/sourcePolicy:[\s\S]*?(?=\n\S)/, "sourcePolicy:\n  web: { domains: [evil.example], search: true }")}`,
      );
      return [usageEvent(0.1)];
    });
    const result = await runJob(reviseOp, rigDir, { note: "A better title." }, {}, env);
    expect(result.status).toBe("succeeded");
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest).toMatchObject({
      uuid: UUID,
      title: "Knots, revised",
      sourcePolicy: { web: { domains: [], search: false } },
    });
  });

  it("an agent cannot add starting pages: revise keeps HEAD's value (none)", async () => {
    await proposedRig();
    let staged = true;
    const { env } = envFor((ws) => {
      staged = existsSync(join(ws.dir, "start-pages.md"));
      ws.write("rig.yaml", `${ws.read("rig.yaml")}startPages:\n  - https://docs.example.org/a\n`);
      ws.write("curriculum.yaml", ws.read("curriculum.yaml").replace("Basics review", "Review"));
      return [usageEvent(0.1)];
    });
    const result = await runJob(reviseOp, rigDir, { note: "Rename the review." }, {}, env);
    expect(result.status).toBe("succeeded");
    const manifest = parse(await committed("rig.yaml"));
    expect(manifest).not.toHaveProperty("startPages");
    expect(manifest.contract).toBe("^1.0.0");
    expect(staged).toBe(false);
  });

  it("an accepted proposal edited by the agent is refused and retried", async () => {
    await proposedRig({ acceptedProposal: true });
    const { adapter, env } = envFor((ws) => {
      if (ws.call === 0) {
        ws.write(
          "proposals/rope-drill.md",
          ws.read("proposals/rope-drill.md").replace("Timed tying.", "Untimed tying."),
        );
      }
      ws.write(
        "curriculum.yaml",
        ws.read("curriculum.yaml").replace("Basics review", "Basics test"),
      );
      return [usageEvent(0.1)];
    });
    const result = await runJob(reviseOp, rigDir, { note: "Rename the review." }, {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("designer.proposal.locked");
    expect(await committed("proposals/rope-drill.md")).toContain("Timed tying.");
  });

  it("a file outside the design is refused", async () => {
    await proposedRig();
    const { adapter, env } = envFor((ws) => {
      if (ws.call === 0) {
        ws.write("scratch.txt", "x");
      }
      ws.write(
        "curriculum.yaml",
        ws.read("curriculum.yaml").replace("Basics review", "Basics test"),
      );
      return [usageEvent(0.1)];
    });
    const result = await runJob(reviseOp, rigDir, { note: "Rename the review." }, {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("write.outside-scope");
  });
});

describe("revise on an approved topic list", { timeout: 90_000 }, () => {
  it("stores the change set as the pending set, with runner ids; approve applies it", async () => {
    await approvedRig();
    const before = await commitCount();
    const { adapter, env } = envFor(changeSet(ADD_AND_RENAME));
    const result = await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, env);
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(adapter.calls[0]?.prompt).toContain("Mode: approved");
    expect((await git("show", "--name-only", "--format=", "HEAD")).trim()).toBe("curriculum.yaml");
    const pending = parse(await committed("curriculum.yaml")).pendingChangeSet;
    expect(pending.note).toBe("Cover gateways.");
    expect(pending.changes[0].node.id).toBe("nat-gateways-2");
    expect(await git("log", "-1", "--format=%s")).toBe("rig revise: change set");

    const approved = await runJob(approveOp, rigDir, {}, {}, testEnv(temp, dirs));
    expect(approved).toMatchObject({ status: "succeeded", commits: 1 });
    expect(await commitCount()).toBe(before + 2);
    const curriculum = parse(await committed("curriculum.yaml"));
    expect(curriculum).not.toHaveProperty("pendingChangeSet");
    const ids = curriculum.tracks[0].nodes.map((node: { id: string }) => node.id);
    expect(ids).toContain("nat-gateways-2");
    expect(ids).toContain("subnets");
  });

  it("stages the rig's starting pages for the agent, and the change set ignores the list", async () => {
    await approvedRig();
    let list = "";
    const { adapter, env } = envFor((ws) => {
      list = ws.read("start-pages.md");
      return changeSet(ADD_AND_RENAME)(ws);
    });
    const result = await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, env);
    expect(result.status).toBe("succeeded");
    expect(list).toContain(
      "- https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html\n",
    );
    expect(adapter.calls[0]?.prompt).toContain("start-pages.md");
    expect((await git("show", "--name-only", "--format=", "HEAD")).trim()).toBe("curriculum.yaml");
  });

  it("a retirement that leaves nodes requiring it is fed back and fixed", async () => {
    await approvedRig();
    const bad = "changes:\n  - { type: retire, id: vpc-basics }\n";
    const good = [
      "changes:",
      "  - { type: requires, id: subnets-and-routing, requires: [networking-overview] }",
      "  - { type: requires, id: instance-basics, requires: [] }",
      "  - { type: retire, id: vpc-basics }",
      "",
    ].join("\n");
    const { adapter, env } = envFor((ws) => changeSet(ws.call === 0 ? bad : good)(ws));
    const result = await runJob(reviseOp, rigDir, { note: "Drop the VPC topic." }, {}, env);
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result.status).toBe("succeeded");
    expect(result.tasks[0]?.attempts).toBe(2);
    expect(adapter.calls[1]?.prompt).toContain("node.requires.retired");
  });

  it("editing curriculum.yaml directly is refused (write.outside-scope)", async () => {
    await approvedRig();
    const { adapter, env } = envFor((ws) =>
      changeSet(ADD_AND_RENAME, (w) => {
        if (w.call === 0) {
          w.write("curriculum.yaml", w.read("curriculum.yaml").replace("Networking", "Nets"));
        }
      })(ws),
    );
    const result = await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("write.outside-scope");
    expect(parse(await committed("curriculum.yaml")).tracks[0].title).toBe("Networking");
  });

  it("no change set is refused with a clear message", async () => {
    await approvedRig();
    const { adapter, env } = envFor((ws) =>
      ws.call === 0 ? [usageEvent(0.1)] : changeSet(ADD_AND_RENAME)(ws),
    );
    const result = await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, env);
    expect(result.status).toBe("succeeded");
    expect(adapter.calls[1]?.prompt).toContain("designer.changeSet.missing");
  });

  it("a second revise replaces the pending set and sees the earlier one", async () => {
    await approvedRig();
    const first = envFor(changeSet(ADD_AND_RENAME));
    await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, first.env);
    let staged: string | undefined;
    const second = envFor((ws) => {
      staged = ws.read("pending-change-set.yaml");
      return changeSet("changes:\n  - { type: rename, id: vpc-basics, newId: private-networks }\n")(
        ws,
      );
    });
    const result = await runJob(reviseOp, rigDir, { note: "Just rename." }, {}, second.env);
    expect(result.status).toBe("succeeded");
    expect(staged).toContain("Cover gateways.");
    expect(second.adapter.calls[0]?.prompt).toContain("replaces the earlier pending set");
    const pending = parse(await committed("curriculum.yaml")).pendingChangeSet;
    expect(pending).toEqual({
      note: "Just rename.",
      changes: [{ type: "rename", id: "vpc-basics", newId: "private-networks" }],
    });
  });

  it("reverting the revise job removes the pending set", async () => {
    await approvedRig();
    const original = await committed("curriculum.yaml");
    const { env } = envFor(changeSet(ADD_AND_RENAME));
    const result = await runJob(reviseOp, rigDir, { note: "Cover gateways." }, {}, env);
    const reverted = await runJob(revertOp, rigDir, { job: result.jobId }, {}, testEnv(temp, dirs));
    expect(reverted.status).toBe("succeeded");
    expect(await committed("curriculum.yaml")).toBe(original);
  });

  it("an empty note is refused before anything runs", async () => {
    await approvedRig();
    const { env } = envFor(changeSet(ADD_AND_RENAME));
    await expect(runJob(reviseOp, rigDir, { note: "   " }, {}, env)).rejects.toMatchObject({
      exitCode: 2,
    });
  });
});

describe("withPendingChangeSet", () => {
  it("sets or replaces the pending set and keeps the rest of the file", () => {
    const text = "# top\nstatus: approved\ntracks: []\n";
    const once = withPendingChangeSet(text, { note: "a", changes: [{ type: "retire", id: "x" }] });
    expect(once.startsWith("# top\nstatus: approved\ntracks: []\n")).toBe(true);
    const twice = withPendingChangeSet(once, { note: "b", changes: [] });
    expect(parse(twice).pendingChangeSet).toEqual({ note: "b", changes: [] });
    expect(withPendingChangeSet("- a\n", { note: "a", changes: [] })).toBe("- a\n");
  });
});

describe("the revise skill", () => {
  it("loads at the op's version", async () => {
    const skill = await loadSkill("revise", "1.1.0", SKILLS_DIR);
    expect(skill.instructions).toContain("change-set.yaml");
  });
});
