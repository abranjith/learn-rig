// A tiny stdio MCP server for the live tests: one `echo` tool that returns its text.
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
await server.connect(new StdioServerTransport());
