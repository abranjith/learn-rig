import { afterAll, describe, expect, it } from "vitest";
import { type McpSourceReader, openMcpSourceReader } from "../../src/sources/read-mcp.js";
import { MCP_ECHO } from "../live/scenarios.js";

const readers: McpSourceReader[] = [];
afterAll(async () => {
  await Promise.all(readers.map((reader) => reader.close()));
});

function open(readTools: string[] = [], command = process.execPath) {
  const reader = openMcpSourceReader(
    {
      server: { transport: "stdio", id: "docs", command, args: [MCP_ECHO], env: {} },
      readTools,
    },
    { clientVersion: "0.0.0", timeoutMs: 20_000 },
  );
  readers.push(reader);
  return reader;
}

const code = (result: Awaited<ReturnType<McpSourceReader["read"]>>) =>
  "problem" in result ? result.problem.code : result.text;

describe("openMcpSourceReader (D6)", { timeout: 60_000 }, () => {
  it("replays a tool marked readOnlyHint and joins its text blocks", async () => {
    const reader = open();
    expect(await reader.read("read_doc", { name: "vpc" })).toEqual({
      text: "Document vpc\nSecond block.",
    });
    // A second read reuses the connection.
    expect(code(await reader.read("read_doc", { name: "x" }))).toBe("Document x\nSecond block.");
  });

  it("refuses a plain tool as not_read_only, naming the fix", async () => {
    const result = await open().read("write_note", { text: "hi" });
    expect(code(result)).toBe("not_read_only");
    expect("problem" in result && result.problem.message).toContain("--read-tool write_note");
  });

  it("replays a plain tool the user listed in readTools", async () => {
    expect(code(await open(["write_note"]).read("write_note", { text: "hi" }))).toBe("noted hi");
  });

  it("reports an unknown tool and a tool error", async () => {
    const reader = open();
    expect(code(await reader.read("nope", {}))).toBe("not_found");
    expect(code(await reader.read("fail", {}))).toBe("tool_error");
  });

  it("reports a server that cannot start", async () => {
    const result = await open([], "learn-rig-no-such-program").read("read_doc", { name: "x" });
    expect(code(result)).toBe("failed");
  });

  it("closing an unused reader is harmless", async () => {
    await expect(open().close()).resolves.toBeUndefined();
  });
});
