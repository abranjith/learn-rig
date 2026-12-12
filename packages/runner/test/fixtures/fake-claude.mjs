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
//   lines          lines to print (after the fixture's)
//   delayMs        pause before each line
//   hang           after printing, stay alive until killed
//   childPidFile   start a child process that stays alive (an MCP-server stand-in); write its pid
//   pidFile        write this process's pid
//   stderr         text written to stderr
//   exitCode       exit code of a run (default 0)
//   versionExitCode exit code of `--version` (default 0)
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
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

const lines = [];
if (config.fixture) {
  lines.push(
    ...readFileSync(config.fixture, "utf8")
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
