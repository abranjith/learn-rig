// @module-tag git
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { type Job, jobListSchema, jobSchema, rigListSchema } from "@learn-rig/contract";
import { newRigWorkDir } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COURSE_AGENT,
  installFakeClaude,
  launchServer,
  PAGES_PRELOAD,
  smokeEnv,
  withPathFirst,
} from "../../../e2e/serve-setup.js";
import { tempDir } from "./helpers/io.js";

/**
 * What stays after a crash while a course is created (FEAT-029): the real server, the real command,
 * real Git and a fake agent, each in a process of its own. They run from source, so no build is
 * needed; `e2e/create-course.spec.ts` uses the built command.
 */
const command = [
  "--conditions=@learn-rig/source",
  "--import",
  new URL("../../../scripts/test-support/register-ts.mjs", import.meta.url).href,
  "--import",
  PAGES_PRELOAD,
  fileURLToPath(new URL("../src/bin.ts", import.meta.url)),
];
const MARKER = "zebramarker";
const wait = { timeout: 60_000, interval: 100 };

type Server = Awaited<ReturnType<typeof launchServer>>;
let root: string;
let home: string;
let tmp: string;
let control: string;
let env: Record<string, string>;
let server: Server | undefined;
let serverLog: string;

const start = async () => {
  // The lock of a server that was killed counts as old after ten seconds. This is that wait.
  // On Windows a signal always kills, so `close` leaves one as well.
  const old = new Date(Date.now() - 60_000);
  await utimes(join(home, "learn-rig.db.lock"), old, old).catch(() => {});
  server = await launchServer(env, { command, onLog: (text) => (serverLog += text) });
  return server;
};
const kill = (pid: number) => {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It has ended already.
  }
};
const hold = (name: string) => writeFile(join(control, `${name}.hold`), "");
const release = (name: string) => rm(join(control, `${name}.hold`), { force: true });
/** Waits until a process is at the point, and returns its id. */
const reached = (name: string) =>
  vi.waitFor(async () => {
    const pid = Number(await readFile(join(control, `${name}.reached`), "utf8"));
    expect(pid).toBeGreaterThan(0);
    return pid;
  }, wait);

async function api(path: string, body?: unknown) {
  if (server === undefined) throw new Error("no server runs");
  const url = new URL(server.url);
  const response = await fetch(new URL(path, url.origin), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${new URLSearchParams(url.hash.slice(1)).get("token")}`,
      origin: url.origin,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json: unknown = await response.json();
  expect(response.ok, JSON.stringify(json)).toBe(true);
  return json;
}
const create = async (): Promise<Job> =>
  jobSchema.parse(
    await api("/api/rigs/new", {
      id: "green-tea",
      topic: "Brewing green tea",
      goal: `${MARKER} goal`,
      prior: `${MARKER} prior`,
      gitConsent: true,
    }),
  );
const job = async (id: string) => {
  const jobs = jobListSchema.parse(await api("/api/jobs?limit=20"));
  const found = jobs.find((entry) => entry.id === id);
  if (found === undefined) throw new Error("the task is not listed");
  return found;
};

/** Every file under the home and the temp folder that holds the marker, and the server's log. */
async function leaks(): Promise<string[]> {
  const found = serverLog.includes(MARKER) ? ["server log"] : [];
  for (const folder of [home, tmp])
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      if ((await readFile(path)).includes(MARKER))
        found.push(relative(root, path).replaceAll("\\", "/"));
    }
  return found.sort();
}
/** Ends the server and the command at once, as a crash of the computer does. */
async function crash(commandPid: number) {
  const stopped = server?.stop("SIGKILL");
  kill(commandPid);
  await stopped;
  server = undefined;
}
/** Ends the server while nothing runs, so every file can be read. */
async function close() {
  await server?.stop();
  server = undefined;
}

beforeEach(async () => {
  root = tempDir("learn-rig-crash-");
  home = join(root, "home");
  tmp = join(root, "tmp");
  control = join(root, "control");
  for (const folder of [tmp, control]) await mkdir(folder);
  serverLog = "";
  env = {
    ...smokeEnv(root),
    ...withPathFirst(await installFakeClaude(root, { control }, COURSE_AGENT)),
    TMPDIR: tmp,
    TEMP: tmp,
    TMP: tmp,
    LEARN_RIG_E2E_CONTROL: control,
    RIG_LOG_LEVEL: "debug",
  };
});
afterEach(async () => {
  await close();
  // Only processes of this test wrote these.
  for (const name of await readdir(control))
    if (name.endsWith(".reached")) kill(Number(await readFile(join(control, name), "utf8")));
});

describe("after a crash while a course is created", { timeout: 180_000 }, () => {
  it("during the outline: nothing is kept, and the same name works again", async () => {
    await hold("outline");
    await start();
    const { id } = await create();
    const agent = await reached("outline");
    // The search below finds the answers where they are now.
    expect((await leaks()).some((path) => path.endsWith("interview.json"))).toBe(true);
    expect(existsSync(join(home, "creating", id, "answers.json"))).toBe(false);
    await crash(await reached("command"));
    kill(agent);

    await start();
    expect(await job(id)).toMatchObject({ status: "interrupted", rigUuid: null });
    expect(await readdir(join(home, "creating"))).toEqual([]);
    expect(existsSync(newRigWorkDir(tmp, id))).toBe(false);
    await close();
    expect(await leaks()).toEqual([]);

    await release("outline");
    await start();
    const again = await create();
    await vi.waitFor(async () => {
      expect((await job(again.id)).status).toBe("succeeded");
    }, wait);
    await close();
    expect(await leaks()).toEqual(["home/rigs/green-tea/rig.yaml"]);
  });

  it("during the sources: the course is there, and the task leads to it", async () => {
    await hold("chapter-leaves");
    await start();
    const { id } = await create();
    const agent = await reached("chapter-leaves");
    await crash(await reached("command"));
    kill(agent);

    await start();
    const { rigs } = rigListSchema.parse(await api("/api/rigs"));
    expect(rigs).toMatchObject([{ id: "green-tea" }]);
    expect(await job(id)).toMatchObject({ status: "interrupted", rigUuid: rigs[0]?.uuid });
    expect(await readdir(join(home, "creating"))).toEqual([]);
    expect(existsSync(newRigWorkDir(tmp, id))).toBe(false);
    await close();
    expect(await leaks()).toEqual(["home/rigs/green-tea/rig.yaml"]);
  });

  it("before the command reads the answers: the file is gone after the next start", async () => {
    await hold("command");
    await start();
    const { id } = await create();
    const pid = await reached("command");
    const file = `home/creating/${id}/answers.json`;
    expect(await leaks()).toEqual([file]);
    await crash(pid);
    expect(await leaks()).toEqual([file]);

    await start();
    expect(await job(id)).toMatchObject({ status: "interrupted", rigUuid: null });
    expect(await readdir(join(home, "creating"))).toEqual([]);
    await close();
    expect(await leaks()).toEqual([]);
  });
});
