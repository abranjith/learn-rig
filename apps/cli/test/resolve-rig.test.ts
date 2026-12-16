import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig, updateConfig } from "@learn-rig/store";
import { describe, expect, it } from "vitest";
import { homeFor } from "../src/home.js";
import { EXIT_CODES } from "../src/main.js";
import { resolveRig } from "../src/resolve-rig.js";
import { captureIo, rig, tempDir } from "./helpers/io.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const awsMini = join(repoRoot, "fixtures", "rigs", "aws-mini");

function setup() {
  const root = tempDir();
  const home = join(root, "home");
  const env = { LEARN_RIG_HOME: home };
  return { root, home, env, library: join(home, "rigs") };
}

async function resolveWith(arg: string, env: Record<string, string>, cwd: string) {
  const io = captureIo({ env, cwd });
  const ctx = await homeFor(io);
  const path = await resolveRig(arg, io, await readConfig(ctx.home.path));
  return { path, err: io.err() };
}

describe("resolveRig", () => {
  it("finds a rig by id in the library", async () => {
    const { root, env, library } = setup();
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    expect((await resolveWith("aws-mini", env, root)).path).toBe(join(library, "aws"));
  });

  it("finds a rig in an extra root", async () => {
    const { root, home, env } = setup();
    const extra = join(root, "extra");
    cpSync(awsMini, join(extra, "aws-mini"), { recursive: true });
    await rig(["config", "path"], { env });
    await updateConfig(home, (config) => ({ ...config, roots: [extra] }));
    expect((await resolveWith("aws-mini", env, root)).path).toBe(join(extra, "aws-mini"));
  });

  it("finds a registered rig", async () => {
    const { root, home, env } = setup();
    const elsewhere = join(root, "projects", "learning", "my-aws");
    cpSync(awsMini, elsewhere, { recursive: true });
    await rig(["config", "path"], { env });
    await updateConfig(home, (config) => ({ ...config, rigs: [elsewhere] }));
    expect((await resolveWith("aws-mini", env, root)).path).toBe(elsewhere);
  });

  it("two rigs with the same id → exit 2 listing both paths", async () => {
    const { root, home, env, library } = setup();
    const registered = join(root, "other");
    cpSync(awsMini, registered, { recursive: true });
    const manifest = join(registered, "rig.yaml");
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace(
        "72b1b4b8-a232-4270-87ad-a64eb202e625",
        "4b229f0d-e44d-4f74-b24f-c6632f3c0419",
      ),
    );
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    await updateConfig(home, (config) => ({ ...config, rigs: [registered] }));
    const { code, err } = await rig(["validate", "aws-mini"], { env, cwd: root });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain('2 rigs share the id "aws-mini"');
    expect(err).toContain(join(library, "aws"));
    expect(err).toContain(registered);
  });

  it("warns when two copies share a uuid and resolves the registered copy", async () => {
    const { root, home, env, library } = setup();
    const registered = join(root, "other");
    cpSync(awsMini, registered, { recursive: true });
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    await updateConfig(home, (config) => ({ ...config, rigs: [registered] }));
    const result = await resolveWith("aws-mini", env, root);
    expect(result.path).toBe(registered);
    expect(result.err).toContain("is used by two folders");
  });

  it("a missing registered path is a warning, and the rig is still found elsewhere", async () => {
    const { root, home, env, library } = setup();
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    const gone = join(root, "gone");
    await updateConfig(home, (config) => ({ ...config, rigs: [gone] }));
    const { path, err } = await resolveWith("aws-mini", env, root);
    expect(path).toBe(join(library, "aws"));
    expect(err).toContain(`warning: registered rig ${gone} no longer exists`);
  });

  it("a registered rig inside the library is listed once", async () => {
    const { root, home, env, library } = setup();
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    await updateConfig(home, (config) => ({ ...config, rigs: [join(library, "aws")] }));
    expect((await resolveWith("aws-mini", env, root)).err).toBe("");
  });

  it("a path argument wins over an id with the same name", async () => {
    const { root, env, library } = setup();
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws"), { recursive: true });
    const local = join(root, "aws-mini");
    cpSync(awsMini, local, { recursive: true });
    expect((await resolveWith("aws-mini", env, root)).path).toBe(local);
  });

  it("a folder without rig.yaml is refused, even if the id exists", async () => {
    const { root, env } = setup();
    mkdirSync(join(root, "aws-mini"));
    const { code, err } = await rig(["validate", "aws-mini"], { env, cwd: root });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain("no rig.yaml in");
  });

  it("ignores library folders without a manifest and rigs with a broken one", async () => {
    const { root, env, library } = setup();
    await rig(["config", "path"], { env });
    mkdirSync(join(library, "empty"));
    mkdirSync(join(library, "broken"));
    writeFileSync(join(library, "broken", "rig.yaml"), "id: [\n");
    writeFileSync(join(library, "stray.txt"), "x");
    const { code, err } = await rig(["validate", "aws-mini"], { env, cwd: root });
    expect(code).toBe(EXIT_CODES.usage);
    expect(err).toContain(library);
  });
});

describe("rig validate <id>", () => {
  it("validates a library rig by id end to end", async () => {
    const { root, env, library } = setup();
    await rig(["config", "path"], { env });
    cpSync(awsMini, join(library, "aws-mini"), { recursive: true });
    const { code, out } = await rig(["validate", "aws-mini"], { env, cwd: root });
    expect(code).toBe(EXIT_CODES.ok);
    expect(out).toBe("aws-mini (72b1b4b8-a232-4270-87ad-a64eb202e625): valid\n");
    rmSync(join(library, "aws-mini"), { recursive: true });
  });
});
