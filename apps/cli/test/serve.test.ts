import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { defaultRegistrars } from "../src/commands/index.js";
import { run } from "../src/main.js";
import { captureIo, rig, tempDir } from "./helpers/io.js";

const pty = {
  spawn() {
    throw new Error("Unexpected job");
  },
};
async function options() {
  const homedir = tempDir();
  const dist = tempDir();
  await writeFile(join(dist, "index.html"), "<title>learn-rig</title>");
  return { homedir, env: { LEARN_RIG_WEB_DIST: dist }, services: { pty } };
}

it("prints the JSON URL, skips the opener with --no-open and shuts down on abort", async () => {
  const controller = new AbortController();
  const openBrowser = vi.fn(async () => {});
  const base = await options();
  const io = captureIo({
    ...base,
    signal: controller.signal,
    services: { ...base.services, openBrowser },
  });
  const running = run(["serve", "--port", "0", "--no-open", "--json"], io, defaultRegistrars);
  try {
    await vi.waitFor(() => expect(io.out()).toContain("http://127.0.0.1:"));
    expect(io.out().trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(io.out())).toMatchObject({
      url: expect.stringContaining("/#token="),
      port: expect.any(Number),
    });
    expect(openBrowser).not.toHaveBeenCalled();
  } finally {
    controller.abort();
  }
  expect(await running).toBe(0);
});

it("opens the URL by default and reports an unavailable SPA or port", async () => {
  const controller = new AbortController();
  const openBrowser = vi.fn(async () => {
    controller.abort();
  });
  const base = await options();
  const io = captureIo({
    ...base,
    signal: controller.signal,
    services: { ...base.services, openBrowser },
  });
  expect(await run(["serve", "--port", "0"], io, defaultRegistrars)).toBe(0);
  expect(openBrowser).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("/#token="));
  expect(io.out()).toContain("Press Ctrl+C to stop.");
  expect(
    await rig(["serve", "--no-open"], { ...base, env: { LEARN_RIG_WEB_DIST: tempDir() } }),
  ).toMatchObject({ code: 3, err: expect.stringContaining("the shell is not built") });
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  try {
    const address = listener.address();
    if (!address || typeof address === "string") throw new Error("missing address");
    expect(await rig(["serve", "--port", String(address.port), "--no-open"], base)).toMatchObject({
      code: 3,
      err: expect.stringContaining("--port"),
    });
  } finally {
    listener.close();
  }
});
