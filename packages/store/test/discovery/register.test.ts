import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  discoverRigs,
  ensureHome,
  readConfig,
  registerRig,
  unregisterRig,
  updateConfig,
} from "../../src/index.js";

const fixtures = new URL("../../../../fixtures/rigs/", import.meta.url);
let workspace: string;
let home: Awaited<ReturnType<typeof ensureHome>>;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "learn-rig-discovery-"));
  home = await ensureHome({ env: {}, homedir: workspace });
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function copy(name: string, folder: string) {
  await cp(new URL(`${name}/`, fixtures), folder, { recursive: true });
  return realpath(folder);
}

it("keeps the registered copy ahead of the root and library copies, then the root", async () => {
  const library = await copy("spanish-mini", join(home.library.path, "paper"));
  const root = join(workspace, "root");
  const underRoot = await copy("spanish-mini", join(root, "paper"));
  const registered = await copy("spanish-mini", join(workspace, "external"));
  const broken = join(root, "broken");
  await mkdir(broken);
  await writeFile(join(broken, "rig.yaml"), "[");
  const missing = join(workspace, "missing");
  const config = { ...home.config, roots: [root], rigs: [registered, missing] };
  const found = await discoverRigs(home, config);
  expect(found.rigs).toEqual([
    expect.objectContaining({ path: registered, origin: "registered" }),
    expect.objectContaining({ path: await realpath(broken), problem: expect.any(String) }),
  ]);
  expect(found.duplicates).toEqual([
    { uuid: found.rigs[0]?.manifest?.uuid, kept: registered, others: [underRoot, library] },
  ]);
  expect(found.missingRegistered).toEqual([missing]);
  expect(found.warnings.some((warning) => warning.includes(missing))).toBe(true);
  expect((await discoverRigs(home, { ...config, rigs: [] })).duplicates[0]?.kept).toBe(underRoot);
});

it("registers real paths, refuses duplicates and leaves config byte-identical on refusal", async () => {
  const source = await copy("spanish-mini", join(workspace, "outside"));
  const link = join(workspace, "link");
  await symlink(source, link, process.platform === "win32" ? "junction" : "dir");
  expect(await registerRig(home, link)).toMatchObject({
    status: "registered",
    path: source,
    insideGitRepository: false,
  });
  const config = await readConfig(home.home.path);
  expect(config.rigs).toEqual([source]);
  const original = await readFile(home.layout.config, "utf8");
  expect(await registerRig(home, source)).toMatchObject({ status: "already_registered" });
  expect(await registerRig(home, "relative")).toMatchObject({ status: "not_a_rig" });
  const duplicate = await copy("spanish-mini", join(workspace, "duplicate"));
  expect(await registerRig(home, duplicate)).toMatchObject({
    status: "duplicate_uuid",
    other: source,
  });
  const library = await copy("swimming-mini", join(home.library.path, "library"));
  expect(await registerRig(home, library)).toMatchObject({ status: "already_found" });
  expect(await unregisterRig(home, library)).toMatchObject({ status: "not_registered" });
  expect(await readFile(home.layout.config, "utf8")).toBe(original);
  expect(await unregisterRig(home, link)).toEqual({ status: "unregistered", path: source });
  expect((await readConfig(home.home.path)).rigs).toEqual([]);
  expect(await readFile(join(source, "rig.yaml"), "utf8")).toContain("spanish-mini");
});

it("serializes simultaneous registrations for a shared uuid", async () => {
  const a = await copy("spanish-mini", join(workspace, "a"));
  const b = await copy("spanish-mini", join(workspace, "b"));
  await updateConfig(home.home.path, (config) => ({ ...config, rigs: [] }));
  const results = await Promise.all([registerRig(home, a), registerRig(home, b)]);
  expect(results.map(({ status }) => status).sort()).toEqual(["duplicate_uuid", "registered"]);
  expect((await readConfig(home.home.path)).rigs).toHaveLength(1);
});
