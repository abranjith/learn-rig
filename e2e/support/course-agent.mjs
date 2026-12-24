// A fake `claude` that makes a small course: an outline, sources for it and its lessons. Run as
// `node course-agent.mjs <config.json> <claude args…>`, like `fake-claude.mjs`, which only prints
// recorded lines. The config comes as an argument because the runner passes the agent only an
// allowlisted environment.
//
// Config fields (both optional):
//   control  a folder. Before the work named `outline`, `chapter-<title>` or `lesson-<topic id>` the
//            agent makes `<name>.reached` there, with its process id. While `<name>.hold` exists, it waits.
//   report   a file that gets one JSON line per run: { op, argv, envKeys, pid }
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseDocument } from "yaml";

// The runner has the client of its own page tool.
const runner = createRequire(new URL("../../packages/runner/package.json", import.meta.url));
const load = (path) =>
  import(pathToFileURL(runner.resolve(`@modelcontextprotocol/sdk/client/${path}`)).href);

const VERSION = "2.1.327";
const PAGE_SERVER = "learn-rig-web";
const LONGEST_WAIT_MS = 120_000;

const [configPath, ...argv] = process.argv.slice(2);
const config = JSON.parse(readFileSync(configPath, "utf8"));
if (argv.includes("--version")) {
  process.stdout.write(`${VERSION} (Claude Code)\n`);
  process.exit(0);
}

const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const read = (path) => readFileSync(path, "utf8");
const write = (path, value) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
};
const print = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

const instructions = read(after("--append-system-prompt-file"));
const op = /^# (.+)$/m.exec(instructions)?.[1];
if (config.report) {
  const envKeys = Object.keys(process.env).sort();
  appendFileSync(config.report, `${JSON.stringify({ op, argv, envKeys, pid: process.pid })}\n`);
}
process.stdin.resume();

const servers = JSON.parse(read(after("--mcp-config"))).mcpServers;
const pages = servers[PAGE_SERVER];
print({
  type: "system",
  subtype: "init",
  cwd: process.cwd(),
  session_id: "00000000-0000-4000-8000-000000000001",
  claude_code_version: VERSION,
  permissionMode: "dontAsk",
  tools: [
    ...after("--tools").split(",").filter(Boolean),
    ...(argv.includes("--json-schema") ? ["StructuredOutput"] : []),
    ...(pages ? [`mcp__${PAGE_SERVER}__read_page`] : []),
  ],
  mcp_servers: Object.keys(servers).map((name) => ({ name, status: "connected" })),
  skills: [],
  slash_commands: [],
  plugins: [],
});

let calls = 0;
/** Tells the runner about one tool call, and its result. */
function tool(name, input, text, isError = false) {
  const id = `toolu_${calls++}`;
  print({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
  const result = { type: "tool_result", tool_use_id: id, content: text, is_error: isError };
  print({ type: "user", message: { content: [result] } });
}

/** Lets the test see how far the agent is, and hold it there. */
async function reach(name) {
  if (!config.control) return;
  writeFileSync(join(config.control, `${name}.reached`), String(process.pid));
  const end = Date.now() + LONGEST_WAIT_MS;
  // A control folder that is gone means the test is over.
  while (existsSync(join(config.control, `${name}.hold`))) {
    if (Date.now() > end) throw new Error(`nobody let ${name} go on`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function openPages(urls) {
  const { Client } = await load("index.js");
  const { StreamableHTTPClientTransport } = await load("streamableHttp.js");
  const client = new Client({ name: "course-agent", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(pages.url), {
      requestInit: { headers: pages.headers },
    }),
  );
  for (const url of urls) {
    const result = await client.callTool({ name: "read_page", arguments: { url } });
    const { text } = result.content[0];
    tool(`mcp__${PAGE_SERVER}__read_page`, { url }, text, result.isError === true);
  }
  await client.close();
}

const PROFILE = {
  title: "Brewing green tea",
  description: "Brew a good cup of green tea, and know why it works.",
  levels: [{ label: "Overview", guidance: "The core idea.", wordBudget: 250 }],
  mentor: { name: "Rowan", voice: "Patient and brief." },
  boss: { flavor: "Brew a cup without notes." },
  phases: ["water", "leaves"].map((track) => ({
    id: track,
    title: track === "water" ? "Water" : "Leaves",
    op: "author",
    args: { level: "L0", tracks: [track] },
  })),
};
const chapter = (id, title, topics) => ({
  id,
  title,
  nodes: [
    { id: `${id}-overview`, title: `${title} at a glance`, role: "overview" },
    ...topics.map(([topic, name]) => ({ id: topic, title: name, summary: `About: ${name}.` })),
    { id: `${id}-review`, title: `${title} review`, role: "boss" },
  ],
});
const CURRICULUM = {
  status: "proposed",
  tracks: [
    chapter("water", "Water", [
      ["water-heat", "How hot the water is"],
      ["water-taste", "How the water tastes"],
    ]),
    chapter("leaves", "Leaves", [
      ["leaf-amount", "How many leaves to use"],
      ["leaf-storage", "Where to keep the leaves"],
    ]),
  ],
};

/** What to do, by the title of the skill the run was given. */
const ops = {
  async "Design a new rig"() {
    const interview = read("interview.json");
    tool("Read", { file_path: join(process.cwd(), "interview.json") }, interview);
    await reach("outline");
    tool("WebSearch", { query: "how to brew green tea" }, "Two pages.");
    const urls = ["https://one.example.org/course", "https://two.example.com/contents"];
    await openPages(urls);
    const manifest = parseDocument(read("rig.yaml"));
    for (const [key, value] of Object.entries(PROFILE)) manifest.set(key, value);
    manifest.setIn(["learner", "persona"], "Someone who drinks tea every day.");
    write("rig.yaml", manifest.toString());
    write("curriculum.yaml", CURRICULUM);
    write("research.json", {
      leftOut: [{ title: "Black tea", why: "The goal doesn't need it." }],
      references: urls.map((url) => ({ url, title: "Tea", why: "It orders the topics." })),
      questions: ["Do you use a teapot?"],
    });
  },
  async "Find sources for a chapter"() {
    const work = JSON.parse(read("topics.json"));
    await reach(`chapter-${work.chapter.title.toLowerCase()}`);
    for (const { id } of work.topics) {
      const urls = [`https://one.example.org/${id}`, `https://two.example.com/${id}`];
      await openPages(urls);
      write(
        `planned/${id}.json`,
        urls.map((url) => ({ url, title: "", why: "It explains the idea." })),
      );
    }
  },
  async "Author a lesson"() {
    const topic = /^# Author (\S+) at/m.exec(read("task.md"))[1];
    await reach(`lesson-${topic}`);
    // A course without sources of its own may open the approved sites itself.
    const url = /https:\/\/[^"\s]+/.exec(read("context/planned-sources.md"))[0];
    tool(
      "WebFetch",
      { url, prompt: "What does it say?" },
      "Green tea is brewed with cooled water.",
    );
    write("sources.json", [{ id: "page", via: { type: "web", tool: "web", url } }]);
    const beats = [1, 2, 3].map(
      (n) =>
        `::::beat{#b${n} cite="page"}\nStep ${n} of ${topic} shows one thing you can see in the cup.\n::::`,
    );
    const hunch = "::::hunch\nWhat changes first?\n\n:::reveal\nThe colour.\n:::\n::::";
    write("out/L0.md", `${[hunch, ...beats].join("\n\n")}\n`);
    write("out/questions.yaml", {
      items: [1, 2, 3, 4].map((n) => ({
        id: `q-${topic}-${n}`,
        tests: "b1",
        payload: {
          prompt: `What does cup ${n} show?`,
          options: [
            { id: "a", text: "A change you can see" },
            { id: "b", text: "Nothing at all" },
          ],
          answer: ["a"],
          explanation: "The colour changes first.",
        },
      })),
    });
  },
};

if (ops[op] === undefined) throw new Error(`course-agent.mjs has no answer for ${op}`);
await ops[op]();
print({ type: "assistant", message: { content: [{ type: "text", text: "Done." }] } });
print({
  type: "result",
  subtype: "success",
  is_error: false,
  duration_ms: 10,
  num_turns: 1,
  total_cost_usd: 0.01,
  usage: { input_tokens: 1, output_tokens: 1 },
  permission_denials: [],
  result: "Done.",
});
process.stdin.destroy();
