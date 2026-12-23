// @module-tag git
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryReader, error, ROOT_FIELD, type SourceRecord } from "@learn-rig/contract";
import { afterAll, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { silentLogger } from "../../src/job/logger.js";
import { AGENT_DEFAULT_MODEL, PipelineError } from "../../src/pipeline/context.js";
import { generatedFor } from "../../src/pipeline/generated.js";
import { jobSettings } from "../../src/pipeline/job.js";
import { createOverlayReader } from "../../src/pipeline/overlay-reader.js";
import { readStagedFile, withStaging, writeStagedFiles } from "../../src/pipeline/staging.js";
import { feedbackSection } from "../../src/pipeline/task.js";
import { createSourceReaders } from "../../src/sources/readers.js";
import { appendSourceRecords } from "../../src/sources/sources-file.js";

const scratch = mkdtempSync(join(tmpdir(), "learn-rig-parts-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("createOverlayReader", () => {
  const base = createMemoryReader({ "a.md": "A", "b.md": "B" });

  it("applies writes and deletions over the base", async () => {
    const reader = createOverlayReader(base, { "b.md": null, "c.md": "Cé", "a.md": "A2" });
    const listing = await reader.list();
    expect(listing.files).toEqual([
      { path: "a.md", size: 2 },
      { path: "c.md", size: 3 },
    ]);
    expect(await reader.read("a.md")).toBe("A2");
    await expect(reader.read("b.md")).rejects.toThrow(/no such file/);
  });

  it("works without a base (a new rig)", async () => {
    const reader = createOverlayReader(undefined, { "x.md": "X" });
    expect((await reader.list()).files).toEqual([{ path: "x.md", size: 1 }]);
    await expect(reader.read("y.md")).rejects.toThrow();
  });

  it("falls back to the base for files it did not write", async () => {
    expect(await createOverlayReader(base, {}).read("b.md")).toBe("B");
  });
});

describe("appendSourceRecords", () => {
  const record: SourceRecord = {
    id: "n2",
    via: { type: "local", source: "notes", path: "a.md" },
    fetchedAt: "2026-12-12T00:00:00.000Z",
    hash: `sha256:${"b".repeat(64)}`,
  };
  const existing = `# kept comment\nrecords:\n  - id: n1\n    via: { type: local, source: notes, path: x.md }\n    fetchedAt: 2026-12-10T12:00:00Z\n    hash: sha256:${"a".repeat(64)}\n`;

  it("keeps the existing text byte for byte and appends", () => {
    const out = appendSourceRecords(existing, [record]) ?? "";
    expect(out.startsWith(existing)).toBe(true);
    expect((parse(out) as { records: SourceRecord[] }).records.map((r) => r.id)).toEqual([
      "n1",
      "n2",
    ]);
  });

  it("returns the previous text when there is nothing to add", () => {
    expect(appendSourceRecords(existing, [])).toBe(existing);
    expect(appendSourceRecords(undefined, [])).toBeUndefined();
  });

  it("creates the file, and rewrites an empty or flow list", () => {
    for (const previous of [undefined, "", "records: []\n"]) {
      const out = appendSourceRecords(previous, [record]) ?? "";
      expect((parse(out) as { records: SourceRecord[] }).records).toEqual([record]);
    }
  });

  it("rewrites a file it cannot parse", () => {
    const out = appendSourceRecords("records: [\n", [record]) ?? "";
    expect((parse(out) as { records: SourceRecord[] }).records).toEqual([record]);
  });
});

describe("feedbackSection", () => {
  it("lists the diagnostics and the agent error", () => {
    const text = feedbackSection({
      diagnostics: [
        error(
          "practice.tests.unknown",
          "nodes/a/practice.yaml",
          "items[2].tests",
          "no beat b9",
          14,
        ),
      ],
      agentError: { code: "timeout", message: "took too long" },
    });
    expect(text).toContain("## Problems found in your previous attempt");
    expect(text).toContain("- the run itself failed (timeout): took too long");
    expect(text).toContain(
      "- [practice.tests.unknown] nodes/a/practice.yaml items[2].tests (line 14): no beat b9",
    );
  });

  it("omits the root field and caps the list at 50", () => {
    const many = Array.from({ length: 60 }, (_, i) => error(`c${i}`, "f", ROOT_FIELD, "m"));
    const text = feedbackSection({ diagnostics: many });
    expect(text).toContain("- [c0] f: m");
    expect(text).not.toContain("[c50]");
    expect(text).toContain("… and 10 more");
  });
});

describe("generatedFor", () => {
  const now = () => new Date("2026-12-12T10:00:00.000Z");
  it("fills the runner provenance", () => {
    expect(
      generatedFor(
        {
          jobId: "01JF0000000000000000000000",
          agent: { adapter: "scripted", version: "1.0.0", executable: "x" },
          model: "m1",
          now,
        },
        { name: "author", version: "1.2.0" },
      ),
    ).toEqual({
      by: "runner",
      op: "author",
      opVersion: "1.2.0",
      agent: "scripted",
      agentVersion: "1.0.0",
      model: "m1",
      job: "01JF0000000000000000000000",
      at: "2026-12-12T10:00:00.000Z",
    });
  });

  it("records the agent's default model", () => {
    expect(
      generatedFor({ jobId: "01JF0000000000000000000000", now }, { name: "x", version: "1.0.0" })
        .model,
    ).toBe(AGENT_DEFAULT_MODEL);
  });
});

describe("jobSettings (D7)", () => {
  const ops = { author: { concurrency: 4, maxBudgetUsd: 2, model: "rig-model" } };
  it("prefers the flag, then the rig, then the default", () => {
    expect(jobSettings({ name: "author" }, ops, {})).toEqual({
      concurrency: 4,
      budgetUsd: 2,
      model: "rig-model",
    });
    expect(
      jobSettings({ name: "author" }, ops, { concurrency: 1, maxBudgetUsd: 0.5, model: "flag" }),
    ).toEqual({
      concurrency: 1,
      budgetUsd: 0.5,
      model: "flag",
    });
    expect(jobSettings({ name: "other" }, ops, {})).toEqual({ concurrency: 2, budgetUsd: 1 });
    expect(jobSettings({ name: "other" }, undefined, {})).toEqual({ concurrency: 2, budgetUsd: 1 });
  });

  it.each([
    { concurrency: 0 },
    { concurrency: 9 },
    { concurrency: 1.5 },
    { maxBudgetUsd: 0 },
    { maxBudgetUsd: Number.NaN },
  ])("refuses %j with exit 2", (options) => {
    expect(() => jobSettings({ name: "x" }, undefined, options)).toThrow(PipelineError);
  });
});

describe("staging", () => {
  const base = { jobId: "01JF0000000000000000000000", taskId: "t1", logger: silentLogger() };

  it("creates a fresh folder and removes it afterwards, even on failure", async () => {
    let seen = "";
    await withStaging({ ...base, tmpDir: join(scratch, "tmp1") }, async (dir) => {
      seen = dir;
      await writeStagedFiles(dir, { "a/b.txt": "hi" });
      expect(await readStagedFile(dir, "a/b.txt")).toBe("hi");
      expect(await readStagedFile(dir, "../x")).toBeUndefined();
      expect(await readStagedFile(dir, "missing")).toBeUndefined();
    });
    expect(existsSync(seen)).toBe(false);
    await expect(
      withStaging({ ...base, tmpDir: join(scratch, "tmp1") }, async (dir) => {
        seen = dir;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(existsSync(seen)).toBe(false);
  });

  it("keeps the folder when asked, and says where", async () => {
    const logger = silentLogger();
    const warn = vi.spyOn(logger, "warn");
    let seen = "";
    await withStaging(
      { ...base, logger, keep: true, tmpDir: join(scratch, "tmp2") },
      async (dir) => {
        seen = dir;
      },
    );
    expect(existsSync(seen)).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it("refuses staged files with unsafe paths", async () => {
    await withStaging({ ...base, tmpDir: join(scratch, "tmp3") }, async (dir) => {
      await expect(writeStagedFiles(dir, { "../escape.txt": "x" })).rejects.toThrow(
        /not a relative path/,
      );
      await expect(writeStagedFiles(dir, { "/abs.txt": "x" })).rejects.toThrow();
    });
  });

  it("refuses a staging folder inside a git repository", async () => {
    const { execa } = await import("execa");
    const repo = join(scratch, "repo");
    mkdirSync(repo, { recursive: true });
    await execa("git", ["init", "-q", repo]);
    await expect(
      withStaging({ ...base, tmpDir: join(repo, "tmp") }, async () => "ran"),
    ).rejects.toThrow(/inside a git repository/);
  });
});

describe("createSourceReaders", () => {
  const notes = join(scratch, "notes");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "a.md"), "A");
  const readers = createSourceReaders({
    registry: {
      notes: { type: "local", root: notes, addedAt: "2026-12-12T00:00:00.000Z" },
      wiki: {
        type: "mcp",
        server: {
          transport: "stdio",
          id: "wiki",
          command: "learn-rig-no-such-program",
          args: [],
          env: {},
        },
        readTools: [],
        addedAt: "2026-12-12T00:00:00.000Z",
      },
    },
    policy: { local: ["notes"], mcp: [], web: { domains: ["docs.example.com"], search: false } },
    blocked: ["lab.docs.example.com"],
    userAgent: "learn-rig/test",
    clientVersion: "0.0.0",
    fetch: () => Promise.reject(new Error("offline")),
  });

  it("reads a registered local source the policy names", async () => {
    expect(await readers.local("notes", "a.md")).toEqual({ text: "A" });
  });

  it("refuses sources the policy or the registry does not have", async () => {
    const code = async (p: Promise<unknown>) =>
      ((await p) as { problem?: { code: string } }).problem?.code;
    expect(await code(readers.local("other", "a.md"))).toBe("not_allowed");
    expect(await code(readers.mcp("wiki", "get", {}))).toBe("not_allowed");
    expect(await code(readers.web("https://evil.example.net/"))).toBe("not_allowed");
    expect(await code(readers.web("https://docs.example.com/"))).toBe("failed");
  });

  it("refuses a blocked site without a request, also after a redirect", async () => {
    const requests: string[] = [];
    const blocking = createSourceReaders({
      registry: {},
      policy: { local: [], mcp: [], web: { domains: ["example.org"], search: false } },
      blocked: ["lab.example.org"],
      userAgent: "learn-rig/test",
      clientVersion: "0.0.0",
      fetch: async (input) => {
        requests.push(String(input));
        return new Response(null, {
          status: 302,
          headers: { location: "https://a.lab.example.org/moved" },
        });
      },
    });
    const refused = {
      problem: { code: "avoided_site", message: expect.stringContaining("blocked") },
    };
    expect(await blocking.web("https://lab.example.org/")).toMatchObject(refused);
    expect(requests).toEqual([]);
    expect(await blocking.web("https://www.example.org/")).toMatchObject(refused);
    expect(requests).toEqual(["https://www.example.org/"]);
  });

  it("closes cleanly", async () => {
    await expect(readers.close()).resolves.toBeUndefined();
  });
});
