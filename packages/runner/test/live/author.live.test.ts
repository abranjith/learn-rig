import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { execa } from "execa";
import { afterEach, expect, it } from "vitest";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { MINIMAL_CURRICULUM, minimalManifest } from "../helpers/test-ops.js";
import { LIVE_MODEL } from "./scenarios.js";

const workspace = fileURLToPath(new URL("../../../../", import.meta.url));
const node = "repeat-the-signal";
const sourceId = "signal-notes";
let temp: TempRig | undefined;

afterEach(async () => {
  await temp?.cleanup();
});

it("authors and regenerates a committed lesson from a registered local source", async () => {
  temp = await makeTempRig("swimming-mini", { repo: false });
  const rig = join(temp.root, "signal-patterns");
  const source = join(temp.root, sourceId);
  const home = join(temp.root, "learn-rig-home");
  await Promise.all([mkdir(rig), mkdir(source)]);
  await writeFile(
    join(source, "observations.md"),
    [
      "# Repeated signals",
      "Start by recording the first signal and its position.",
      "Repeat the observation with the same number of steps before comparing results.",
      "Mark a signal as reliable when the second result agrees with the first. If they disagree, record both.",
    ].join("\n"),
  );
  await writeFile(
    join(rig, "rig.yaml"),
    minimalManifest("signal-patterns", "5dc43b02-9309-4fbb-ad5e-037cbc552360", [sourceId])
      .replace("title: A tiny rig", "title: Repeated signals")
      .replace(
        "guidance: The core idea.",
        "guidance: Use observations.md from the registered signal-notes source to teach how to check a repeated signal.",
      ),
  );
  await writeFile(
    join(rig, "curriculum.yaml"),
    MINIMAL_CURRICULUM.replace("status: proposed", "status: approved").replace(
      "      - id: basics-boss",
      [
        `      - id: ${node}`,
        "        title: Repeat a signal",
        "        summary: Record and compare two observations of the same signal.",
        "      - id: basics-boss",
      ].join("\n"),
    ),
  );
  await temp.git("-C", rig, "init", "-q");
  await temp.git("-C", rig, "add", "-A");
  await temp.git("-C", rig, "commit", "-qm", "approved topic list");
  const cli = async (...args: string[]) =>
    execa(
      process.execPath,
      [
        "--conditions=@learn-rig/source",
        "--import",
        "./scripts/test-support/register-ts.mjs",
        join(workspace, "apps/cli/src/bin.ts"),
        ...args,
      ],
      {
        cwd: workspace,
        env: { ...temp?.env, LEARN_RIG_HOME: home },
        reject: false,
      },
    );
  const registered = await cli("sources", "add", sourceId, "--local", source);
  expect(registered.exitCode, registered.stderr).toBe(0);
  const authorFlags = ["author", rig, "--level", "L0", "--node", node, "--model", LIVE_MODEL];
  const authored = await cli(...authorFlags, "--json");
  expect(authored.exitCode, `${authored.stdout}\n${authored.stderr}`).toBe(0);
  expect(JSON.parse(authored.stdout)).toMatchObject({ commits: 1, status: "succeeded" });
  const message = await temp.git("-C", rig, "log", "-1", "--format=%B");
  expect(message).toContain("Rig-Op: author");
  expect(message).toContain(`Rig-Scope: node:${node}/L0`);
  expect(await cli("validate", rig)).toMatchObject({ exitCode: 0 });
  const loaded = await loadRig(await createFsReader(rig));
  const content = loaded.rig?.content.get(node);
  const layer = content?.layers[0];
  expect(layer?.meta?.status).toBe("draft");
  expect(layer?.beats.length).toBeGreaterThanOrEqual(3);
  const sources = new Set(
    content?.sources
      .filter(({ via }) => via.type === "local" && via.source === sourceId)
      .map(({ id }) => id),
  );
  expect(
    layer?.beats.every(({ cite }) => cite.length > 0 && cite.every((id) => sources.has(id))),
  ).toBe(true);
  const count =
    content?.practice.filter(
      ({ retired, level, bridge }) => !retired && level === "L0" && bridge === undefined,
    ).length ?? 0;
  expect(count).toBeGreaterThanOrEqual(4);
  expect(count).toBeLessThanOrEqual(6);
  const status = await cli("status", rig);
  expect(status.exitCode).toBe(0);
  expect(status.stdout).toMatch(new RegExp(`^ +${node} +d$`, "m"));
  const regenerated = await cli(...authorFlags, "--regenerate", "--json");
  expect(regenerated.exitCode, `${regenerated.stdout}\n${regenerated.stderr}`).toBe(0);
  expect(JSON.parse(regenerated.stdout)).toMatchObject({ commits: 1, status: "succeeded" });
  expect(await cli("validate", rig, "--against", "HEAD~1")).toMatchObject({ exitCode: 0 });
}, 300_000);
