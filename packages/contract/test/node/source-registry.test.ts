import { describe, expect, it } from "vitest";
import { parseManifest } from "../../src/index.js";
import {
  isAbsoluteFor,
  isSameOrInside,
  isUncPath,
  mcpServerDefinitionSchema,
  normalizeAbsolute,
  REDACTED,
  redactRegistry,
  redactRegistryEntry,
  sourceRegistryEntrySchemaFor,
  sourceRegistrySchemaFor,
  toPathPlatform,
} from "../../src/node/index.js";

const AT = "2026-12-12T10:00:00.000Z";

describe("path helpers", () => {
  it("maps process platforms", () => {
    expect(toPathPlatform("win32")).toBe("win32");
    expect(toPathPlatform("linux")).toBe("posix");
    expect(toPathPlatform("darwin")).toBe("posix");
  });

  it.each([
    ["win32", "C:\\a\\b", true],
    ["win32", "C:\\", true],
    ["win32", "C:\\a\\", false],
    ["win32", "C:/a", false],
    ["win32", "\\\\srv\\share", false],
    ["posix", "/a/b", true],
    ["posix", "/a/../b", false],
    ["posix", "a/b", false],
  ] as const)("isAbsoluteFor(%s, %s) is %s", (platform, path, expected) => {
    expect(isAbsoluteFor(platform, path)).toBe(expected);
  });

  it("detects UNC paths", () => {
    expect(isUncPath("\\\\srv\\share")).toBe(true);
    expect(isUncPath("//srv/share")).toBe(true);
    expect(isUncPath("C:\\x")).toBe(false);
  });

  it("isSameOrInside folds case on Windows only", () => {
    expect(isSameOrInside("win32", "C:\\A\\b", "c:\\a")).toBe(true);
    expect(isSameOrInside("posix", "/A/b", "/a")).toBe(false);
    expect(isSameOrInside("posix", "/ab", "/a")).toBe(false);
    expect(isSameOrInside("posix", "/a", "/a")).toBe(true);
  });

  it.each([
    ["posix", "/a/./b/", "/a/b"],
    ["posix", "/", "/"],
    ["win32", "C:/a/b/", "C:\\a\\b"],
    ["win32", "c:\\", "c:\\"],
    ["posix", "rel", undefined],
    ["posix", "~/x", undefined],
    ["win32", "C:rel", undefined],
    ["win32", "\\\\srv\\share\\x", undefined],
    ["win32", "\\rooted", undefined],
  ] as const)("normalizeAbsolute(%s, %s) → %s", (platform, path, expected) => {
    expect(normalizeAbsolute(platform, path)).toBe(expected);
  });
});

describe("source registry schema", () => {
  const posixRegistry = sourceRegistrySchemaFor("posix");

  it("accepts local and mcp entries", () => {
    const parsed = posixRegistry.parse({
      notes: { type: "local", root: "/data/notes", addedAt: AT },
      docs: {
        type: "mcp",
        server: { transport: "stdio", id: "docs", command: "docs-mcp" },
        addedAt: AT,
      },
    });
    expect(parsed.docs).toMatchObject({ readTools: [], server: { args: [], env: {} } });
  });

  it("refuses a relative local root", () => {
    expect(
      sourceRegistryEntrySchemaFor("posix").safeParse({ type: "local", root: "notes", addedAt: AT })
        .success,
    ).toBe(false);
  });

  it("refuses a UNC root on Windows", () => {
    const result = sourceRegistryEntrySchemaFor("win32").safeParse({
      type: "local",
      root: "\\\\srv\\share\\notes",
      addedAt: AT,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("not UNC");
  });

  it("refuses an mcp entry whose server id differs from its key", () => {
    const result = posixRegistry.safeParse({
      docs: {
        type: "mcp",
        server: { transport: "stdio", id: "other", command: "docs-mcp" },
        addedAt: AT,
      },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["docs", "server", "id"]);
  });

  it("refuses a non-content-id key", () => {
    expect(
      posixRegistry.safeParse({ Notes: { type: "local", root: "/n", addedAt: AT } }).success,
    ).toBe(false);
  });

  it.each([
    ["http to a remote host", "http://docs.example.com/mcp", false],
    ["https", "https://docs.example.com/mcp", true],
    ["http to localhost", "http://localhost:3000/mcp", true],
    ["https with credentials", "https://u:p@docs.example.com/", false],
  ])("an mcp url: %s", (_name, url, ok) => {
    expect(mcpServerDefinitionSchema.safeParse({ transport: "http", id: "d", url }).success).toBe(
      ok,
    );
  });

  it("refuses a command that looks like a flag", () => {
    expect(
      mcpServerDefinitionSchema.safeParse({ transport: "stdio", id: "d", command: "-x" }).success,
    ).toBe(false);
  });

  it("refuses odd read tool names", () => {
    expect(
      posixRegistry.safeParse({
        d: {
          type: "mcp",
          server: { transport: "stdio", id: "d", command: "x" },
          readTools: ["bad name"],
          addedAt: AT,
        },
      }).success,
    ).toBe(false);
  });
});

describe("redaction", () => {
  it("hides env and header values but keeps the keys", () => {
    const stdio = redactRegistryEntry({
      type: "mcp",
      server: {
        transport: "stdio",
        id: "d",
        command: "x",
        args: ["--k"],
        env: { TOKEN: "s3cret" },
      },
      readTools: [],
      addedAt: AT,
    });
    expect(JSON.stringify(stdio)).not.toContain("s3cret");
    expect(stdio).toMatchObject({ server: { env: { TOKEN: REDACTED }, args: ["--k"] } });
    const http = redactRegistry({
      h: {
        type: "mcp",
        server: { transport: "http", id: "h", url: "https://x.example.com", headers: { A: "b" } },
        readTools: [],
        addedAt: AT,
      },
      l: { type: "local", root: "/n", addedAt: AT },
    });
    expect(http.h).toMatchObject({ server: { headers: { A: REDACTED } } });
    expect(http.l).toEqual({ type: "local", root: "/n", addedAt: AT });
  });
});

describe("parseManifest", () => {
  it("reads a manifest without the rest of the rig", () => {
    const result = parseManifest(
      [
        "contract: ^1.0.0",
        "uuid: 72b1b4b8-a232-4270-87ad-a64eb202e625",
        "id: my-rig",
        "title: T",
        "license: MIT",
        "learner: { persona: p }",
        "levels: [{ label: L, guidance: g, wordBudget: 10 }]",
        "mentor: { name: m, voice: v }",
        "boss: { flavor: f }",
        "sourcePolicy: { local: [notes] }",
      ].join("\n"),
    );
    expect(result.compatibility).toBe("compatible");
    expect(result.manifest?.id).toBe("my-rig");
    expect(result.manifest?.sourcePolicy.local).toEqual(["notes"]);
  });

  it("reports an incompatible contract and invalid YAML", () => {
    expect(parseManifest("contract: ^9.0.0\n").compatibility).toBe("incompatible");
    const bad = parseManifest("id: [\n");
    expect(bad.manifest).toBeUndefined();
    expect(bad.compatibility).toBe("unknown");
    expect(bad.diagnostics.length).toBeGreaterThan(0);
  });
});
