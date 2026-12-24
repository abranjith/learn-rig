// A fake `claude` for process tests. Run as `node fake-claude.mjs <config.json> <claude args…>`.
// The config comes as the first argument because the adapter passes the agent only an allowlisted
// environment (so a FAKE_* variable would never arrive).
//
// Config fields (all optional):
//   version        `--version` prints "<version> (Claude Code)" (default 2.1.327)
//   versionOutput  raw `--version` output instead
//   report         file that gets one JSON line per invocation: argv, stdin, envKeys, cwd, pid,
//                  and the text of the files named by --mcp-config / --append-system-prompt-file
//   fixture        a .jsonl file whose lines are printed to stdout
//   sequence       .jsonl files used one per run, in order (the last repeats); `--version` calls
//                  do not count. The run counter is kept in `<config>.state`
//   outputs        one entry per run, in order (the last repeats): the files to write before
//                  anything is printed, as { "<path under the current folder>": "<text>" }
//   lines          lines to print (after the fixture's)
//   readPages      addresses to open with the page tool named in mcp.json, before anything is
//                  printed; the results go into the report as `pages`
//   delayMs        pause before each line
//   hang           after printing, stay alive until killed
//   childPidFile   start a child process that stays alive (an MCP-server stand-in); write its pid
//   pidFile        write this process's pid
//   stderr         text written to stderr
//   exitCode       exit code of a run (default 0)
//   versionExitCode exit code of `--version` (default 0)
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, win32 } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { execa } from "execa";

const [configPath, ...argv] = process.argv.slice(2);
const config = JSON.parse(readFileSync(configPath, "utf8"));

function readStdin() {
  if (argv.includes("--version")) {
    return Promise.resolve("");
  }
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function fileArg(flag) {
  const index = argv.indexOf(flag);
  if (index < 0 || index + 1 >= argv.length) {
    return undefined;
  }
  try {
    return readFileSync(argv[index + 1], "utf8");
  } catch {
    return null;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stdin = await readStdin();

if (config.pidFile) {
  writeFileSync(config.pidFile, String(process.pid));
}

async function readPages() {
  const { url, headers } = JSON.parse(fileArg("--mcp-config")).mcpServers["learn-rig-web"];
  const client = new Client({ name: "fake", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }),
  );
  const pages = [];
  for (const page of config.readPages) {
    const result = await client.callTool({ name: "read_page", arguments: { url: page } });
    pages.push({ url: page, isError: result.isError === true, text: result.content[0].text });
  }
  await client.close();
  return pages;
}
const pages = config.readPages && !argv.includes("--version") ? await readPages() : undefined;

if (config.report) {
  appendFileSync(
    config.report,
    `${JSON.stringify({
      argv,
      stdin,
      envKeys: Object.keys(process.env).sort(),
      cwd: process.cwd(),
      pid: process.pid,
      mcpConfig: fileArg("--mcp-config"),
      instructions: fileArg("--append-system-prompt-file"),
      pages,
    })}\n`,
  );
}

if (argv.includes("--version")) {
  process.stdout.write(config.versionOutput ?? `${config.version ?? "2.1.327"} (Claude Code)\n`);
  process.exit(config.versionExitCode ?? 0);
}

if (config.childPidFile) {
  const child = execa(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    reject: false,
  });
  writeFileSync(config.childPidFile, String(child.pid));
}

function countRun() {
  const statePath = `${configPath}.state`;
  let run = 0;
  try {
    run = Number.parseInt(readFileSync(statePath, "utf8"), 10) || 0;
  } catch {
    // First run.
  }
  writeFileSync(statePath, String(run + 1));
  return run;
}
const isList = (value) => Array.isArray(value) && value.length > 0;
const run = isList(config.sequence) || isList(config.outputs) ? countRun() : 0;
const forRun = (list) => list[Math.min(run, list.length - 1)];

if (isList(config.outputs)) {
  const files = Object.entries(forRun(config.outputs));
  for (const [path] of files) {
    if (
      path === "" ||
      isAbsolute(path) ||
      win32.isAbsolute(path) ||
      /^[a-z]:/i.test(path) ||
      path.split(/[\\/]/).includes("..")
    ) {
      process.stderr.write(`unsafe output path: ${path}\n`);
      process.exit(2);
    }
  }
  for (const [path, text] of files) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

const lines = [];
const fixture = isList(config.sequence) ? forRun(config.sequence) : config.fixture;
if (fixture) {
  lines.push(
    ...readFileSync(fixture, "utf8")
      .split(/\r?\n/)
      .filter((line) => line !== ""),
  );
}
lines.push(...(config.lines ?? []));

for (const line of lines) {
  if (config.delayMs) {
    await sleep(config.delayMs);
  }
  process.stdout.write(`${line}\n`);
}

if (config.stderr) {
  process.stderr.write(config.stderr);
}

if (config.hang) {
  setInterval(() => {}, 1000);
} else {
  process.exitCode = config.exitCode ?? 0;
}
