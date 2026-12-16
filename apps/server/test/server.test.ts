import { readdir, rm } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { startServer } from "../src/server.js";
import { fixture } from "./helpers/fixture.js";
import { fakePty } from "./helpers/pty.js";

it("binds the OS-selected port on loopback and releases it and the database on shutdown", async () => {
  const context = await fixture();
  context.db.close();
  try {
    const options = {
      home: context.home,
      staticDir: context.folder,
      port: 0,
      pty: fakePty().pty,
      rigCommand: { file: process.execPath, args: [] },
    };
    const server = await startServer(options);
    try {
      const url = new URL(server.url);
      const token = new URLSearchParams(url.hash.slice(1)).get("token");
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(url.hostname).toBe("127.0.0.1");
      const response = await fetch(new URL("/api/rigs", url), {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(200);
      const external = Object.values(networkInterfaces())
        .flat()
        .find((entry) => entry?.family === "IPv4" && !entry.internal);
      if (external)
        await expect(
          fetch(`http://${external.address}:${server.port}/`, {
            signal: AbortSignal.timeout(2000),
          }),
        ).rejects.toThrow();
      await expect(startServer(options)).rejects.toThrow("Another rig serve");
    } finally {
      await server.close();
      await server.close();
    }
    await rm(join(context.home.home.path, "learn-rig.db"));
    expect(await readdir(context.home.home.path)).not.toContain("learn-rig.db");
    const again = await startServer({ ...options, port: server.port });
    await again.close();
  } finally {
    await rm(context.folder, { recursive: true, force: true });
  }
});
