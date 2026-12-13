// A tiny stdio MCP server for the tests: an `echo` tool that returns its text, a `read_doc` tool
// marked `readOnlyHint: true`, and a plain `write_note` tool with no annotations.
// Run as `node mcp-echo.mjs [marker-file]`; when a marker path is given, the server writes it on
// start (so a test can prove a planted server never started).
import { writeFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const marker = process.argv[2];
if (marker) {
  writeFileSync(marker, "started");
}

const server = new McpServer({ name: "echo", version: "1.0.0" });
server.registerTool(
  "echo",
  { description: "Returns the given text unchanged.", inputSchema: { text: z.string() } },
  async ({ text }) => ({ content: [{ type: "text", text }] }),
);
server.registerTool(
  "read_doc",
  {
    description: "Returns the named document.",
    inputSchema: { name: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ name }) => ({
    content: [
      { type: "text", text: `Document ${name}` },
      { type: "text", text: "Second block." },
    ],
  }),
);
server.registerTool(
  "write_note",
  { description: "Pretends to write a note.", inputSchema: { text: z.string() } },
  async ({ text }) => ({ content: [{ type: "text", text: `noted ${text}` }] }),
);
server.registerTool(
  "fail",
  { description: "Always fails.", inputSchema: {}, annotations: { readOnlyHint: true } },
  async () => ({ isError: true, content: [{ type: "text", text: "broken" }] }),
);
await server.connect(new StdioServerTransport());
