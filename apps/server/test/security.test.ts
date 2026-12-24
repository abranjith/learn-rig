import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { fixture } from "./helpers/fixture.js";

const host = "127.0.0.1:7317";
const origin = `http://${host}`;
const token = "test-session-token";
const auth = { host, authorization: `Bearer ${token}` };

function app(staticDir?: string) {
  const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const server = createApp({
    port: 7317,
    token,
    logger,
    ...(staticDir ? { staticDir } : {}),
    mount: (api) => {
      api.get("/api/check", (c) => c.json({ ok: true }));
      api.post("/api/check", async (c) => c.json(await c.req.json()));
      api.get("/api/unknown-error", () => {
        throw new Error("unexpected");
      });
      api.get("/api/no-cors", (c) => c.json({}, 200, { "Access-Control-Allow-Origin": "*" }));
    },
  });
  return { server, logger };
}

describe("local HTTP security", () => {
  it.each([
    { host },
    { host, authorization: "Bearer incorrect" },
    { host, authorization: "Bearer z" },
    { host, "X-Token": token },
  ])("requires a valid bearer token", async (headers) => {
    const response = await app().server.request("/api/check", { headers });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("checks the requested host and origin before bearer auth", async () => {
    const { server } = app();
    expect(
      (await server.request("/api/check", { headers: { ...auth, host: "other.invalid:7317" } }))
        .status,
    ).toBe(421);
    expect(
      (await server.request("/api/check", { headers: { ...auth, host: "127.0.0.1:9999" } })).status,
    ).toBe(421);
    expect(
      (await server.request("/api/check", { headers: { ...auth, origin: "http://other.invalid" } }))
        .status,
    ).toBe(403);
    expect((await server.request("/api/check", { method: "POST", headers: auth })).status).toBe(
      403,
    );
    const response = await server.request("/api/check", {
      method: "OPTIONS",
      headers: { host, origin: "http://other.invalid" },
    });
    expect(response.status).toBe(403);
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    expect(
      (await server.request("/api/no-cors", { headers: auth })).headers.has(
        "access-control-allow-origin",
      ),
    ).toBe(false);
  });

  it("protects the plan of a course", async () => {
    const context = await fixture();
    try {
      const status = async (headers: Record<string, string>) =>
        (await context.app.request("/api/rigs/aws-mini/plan", { headers })).status;
      expect(await status({ host })).toBe(401);
      expect(await status({ ...auth, origin: "http://other.invalid" })).toBe(403);
      expect(await status({ ...auth, host: "other.invalid:7317" })).toBe(421);
      expect(await status(auth)).toBe(200);
    } finally {
      await context.close();
    }
  });

  it("bounds body size and requires JSON on POST", async () => {
    const { server } = app();
    const headers = { ...auth, origin };
    expect(
      (await server.request("/api/check", { method: "POST", headers, body: "hello" })).status,
    ).toBe(415);
    const jsonHeaders = { ...headers, "content-type": "application/json" };
    expect(
      (
        await server.request("/api/check", {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify("a".repeat(65_536)),
        })
      ).status,
    ).toBe(413);
    expect(
      (await server.request("/api/check", { method: "POST", headers: jsonHeaders, body: "{}" }))
        .status,
    ).toBe(200);
  });

  it("confines static files, supports SPA navigation and sends HTML security headers", async () => {
    const parent = await mkdtemp(join(tmpdir(), "learn-rig-static-"));
    try {
      const staticDir = join(parent, "dist");
      await mkdir(staticDir);
      await writeFile(join(staticDir, "index.html"), "<title>Shell</title>");
      await writeFile(join(staticDir, "app.js"), "console.log('app');");
      await mkdir(join(parent, "private"));
      await writeFile(join(parent, "private", "data.txt"), "private outside the build");
      await symlink(
        join(parent, "private"),
        join(staticDir, "linked"),
        process.platform === "win32" ? "junction" : "dir",
      );
      const { server } = app(staticDir);
      for (const uri of [
        "/",
        "/reader/page",
        "/courses/sample/topics/first/1",
        "/../private/data.txt",
        "/%2e%2e/private/data.txt",
        "/%5c..%5cprivate/data.txt",
        "/linked/data.txt",
      ]) {
        const response = await server.request(uri, { headers: { host } });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("<title>Shell</title>");
        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      }
      const asset = await server.request("/app.js", { headers: { host } });
      expect(asset.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await asset.text()).toContain("console.log");
      expect((await server.request("/api/absent", { headers: auth })).status).toBe(404);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it("serves visuals with their own framed, sandboxed policy and no shell fallback", async () => {
    const parent = await mkdtemp(join(tmpdir(), "learn-rig-visuals-"));
    try {
      const staticDir = join(parent, "build");
      await mkdir(join(staticDir, "visuals", "how-it-works"), { recursive: true });
      await writeFile(join(staticDir, "index.html"), "<title>Shell</title>");
      await writeFile(
        join(staticDir, "visuals", "how-it-works", "light.html"),
        "<title>Visual</title>",
      );
      await writeFile(join(staticDir, "visuals", "notes.txt"), "plain");
      const { server } = app(staticDir);

      const page = await server.request("/visuals/how-it-works/light.html", { headers: { host } });
      expect(page.status).toBe(200);
      expect(await page.text()).toBe("<title>Visual</title>");
      const policy = page.headers.get("content-security-policy") ?? "";
      for (const directive of [
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "connect-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        "frame-ancestors 'self'",
        "sandbox allow-scripts",
      ])
        expect(policy).toContain(directive);
      expect(policy).not.toContain("'self' ws:");
      expect(page.headers.get("x-content-type-options")).toBe("nosniff");
      expect(page.headers.get("referrer-policy")).toBe("no-referrer");

      for (const uri of [
        "/visuals/how-it-works/absent.html",
        "/visuals/",
        "/visuals/how-it-works/%5c..%5clight.html",
      ]) {
        const response = await server.request(uri, { headers: { host } });
        expect(response.status, uri).toBe(404);
        expect(await response.text()).not.toContain("Shell");
      }

      const text = await server.request("/visuals/notes.txt", { headers: { host } });
      expect(await text.text()).toBe("plain");
      expect(text.headers.get("content-security-policy")).toBeNull();

      const shell = await server.request("/visuals", { headers: { host } });
      expect(await shell.text()).toBe("<title>Shell</title>");
      expect(shell.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(shell.headers.get("content-security-policy")).not.toContain("sandbox");
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it("keeps request credentials, query strings and error details out of responses and request logs", async () => {
    const { server, logger } = app();
    const response = await server.request("/api/unknown-error?q=private-search", { headers: auth });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal", message: "An internal error occurred" },
    });
    expect(logger.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(logger.debug.mock.calls)).not.toContain("private-search");
    expect(JSON.stringify([logger.debug.mock.calls, logger.error.mock.calls])).not.toContain(token);
  });
});
