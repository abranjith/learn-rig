import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { type BuildControl, buildControlSchema, ulidSchema } from "@learn-rig/contract";
import { toPathPlatform } from "@learn-rig/contract/node";
import { writeAtomic } from "./config.js";

/** The switches of a running build (FEAT-026). The file exists only while the build runs. */

function controlPath(buildsDir: string, buildId: string): string {
  if (!ulidSchema.safeParse(buildId).success) throw new Error("not a build id");
  return join(buildsDir, `${buildId}.json`);
}

async function readFileControl(file: string): Promise<BuildControl | undefined> {
  try {
    return buildControlSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    return undefined;
  }
}

const save = (file: string, control: BuildControl) =>
  writeAtomic(file, `${JSON.stringify(control)}\n`, toPathPlatform(process.platform));

/** Undefined when the file is missing or damaged. */
export async function readBuildControl(
  buildsDir: string,
  buildId: string,
): Promise<BuildControl | undefined> {
  return readFileControl(controlPath(buildsDir, buildId));
}

/** Creates the file and removes what crashed builds of the same course left. */
export async function createBuildControl(
  buildsDir: string,
  buildId: string,
  control: Omit<BuildControl, "v">,
): Promise<void> {
  const file = controlPath(buildsDir, buildId);
  await mkdir(buildsDir, { recursive: true });
  for (const name of await readdir(buildsDir)) {
    if (!name.endsWith(".json")) continue;
    const old = join(buildsDir, name);
    if ((await readFileControl(old))?.rigUuid === control.rigUuid) await rm(old, { force: true });
  }
  await save(file, { v: 1, ...control });
}

/** False when the build is over: the file is gone and stays gone. */
export async function writeBuildControl(
  buildsDir: string,
  buildId: string,
  { pauseAfterPart }: Pick<BuildControl, "pauseAfterPart">,
): Promise<boolean> {
  const file = controlPath(buildsDir, buildId);
  const current = await readFileControl(file);
  if (!current) return false;
  await save(file, { ...current, pauseAfterPart });
  return true;
}

export async function removeBuildControl(buildsDir: string, buildId: string): Promise<void> {
  await rm(controlPath(buildsDir, buildId), { force: true });
}
