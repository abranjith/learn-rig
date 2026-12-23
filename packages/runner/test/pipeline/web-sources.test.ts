// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { runJob } from "../../src/pipeline/job.js";
import { createSourceReaders } from "../../src/sources/readers.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  followUp,
  type JobDirs,
  makeJobDirs,
  testEnv,
  testPoolOp,
  usageEvent,
  workspaceAgent,
} from "../helpers/test-ops.js";

/** A JavaScript-built page, and a real one, on the rig's allowed documentation domain. */
const SHELL = "https://docs.aws.amazon.com/app/";
const REAL = "https://docs.aws.amazon.com/guide/";
const PAGES: Record<string, string> = {
  [SHELL]: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>',
  [REAL]: `<main><p>${"A private network keeps machines apart from the rest of the world. ".repeat(5)}</p></main>`,
};

/** No network: the injected fetch answers from PAGES. */
const fakeFetch = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = PAGES[url];
  return body === undefined
    ? new Response("missing", { status: 404, headers: { "content-type": "text/plain" } })
    : new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}) as typeof fetch;

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  for (const node of ["vpc-basics", "subnets-and-routing"]) {
    const file = join(temp.rigDir, "nodes", node, "sources.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^planned:.*/ms, ""));
  }
  await temp.git("commit", "-qam", "use live web pages");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

describe("a cited page with too little text", { timeout: 60_000 }, () => {
  it("is fed back as source.unreadable, and the next attempt cites another page", async () => {
    const adapter = workspaceAgent((ws) => {
      const url = ws.call === 0 ? SHELL : REAL;
      ws.write(
        "practice.yaml",
        `${ws.read("practice.yaml")}${followUp("q-web", "Is it private?")}`,
      );
      ws.write(
        "sources.json",
        JSON.stringify([{ id: "w1", via: { type: "web", tool: "fetch", url } }]),
      );
      const id = `fetch-${ws.call}`;
      return [
        { type: "tool_call", id, tool: { kind: "web_fetch", url }, input: { url } },
        { type: "tool_result", id, isError: false, denied: false, content: "(page)" },
        usageEvent(0.1),
      ];
    });
    const registry = {
      "aws-docs": {
        type: "mcp" as const,
        server: { transport: "stdio" as const, id: "aws-docs", command: "docs", args: [], env: {} },
        readTools: [],
        addedAt: "2026-12-12T00:00:00.000Z",
      },
    };
    const result = await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: ["vpc-basics"] },
      {},
      testEnv(temp, dirs, {
        adapter,
        registry,
        readers: (setup) =>
          createSourceReaders({
            ...setup,
            userAgent: "learn-rig/test",
            clientVersion: "0.0.0",
            fetch: fakeFetch,
          }),
      }),
    );
    expect(result.tasks[0]?.error).toBeUndefined();
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(result.tasks[0]?.attempts).toBe(2);
    expect(adapter.calls[1]?.prompt).toContain("source.unreadable");
    expect(adapter.calls[1]?.prompt).toContain("too_little_text");
    const sources = parse(await temp.git("show", "HEAD:nodes/vpc-basics/sources.yaml")) as {
      records: { via: { url?: string } }[];
    };
    expect(sources.records.some((record) => record.via.url === REAL)).toBe(true);
    expect(sources.records.some((record) => record.via.url === SHELL)).toBe(false);
  });
});
