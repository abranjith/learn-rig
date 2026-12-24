import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hostAllowed } from "@learn-rig/contract";
import type { AgentEventDraft } from "../../src/agent/types.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import type { WebPageRead } from "../../src/sources/read-web.js";
import { FIXTURES } from "./temp-repo.js";
import { readEvents, usageEvent, type Workspace, workspaceAgent } from "./test-ops.js";
import { UPDATE } from "./update.js";

/**
 * A small fake web for research runs: every page exists, unless its address holds one of the
 * words below. A scripted agent opens pages through the same page tool hook as a real one.
 */

const TOPIC = /- id: (\S+)\n\s+title: (.+)/g;
const LONG = "A sentence a lesson can use. ".repeat(80);

export function fakePage(address: string): WebPageRead {
  const url = new URL(address);
  const hops = [{ host: url.hostname, contacted: true }];
  if (/^\/moved/.test(url.pathname)) {
    url.hostname = "moved.example.net";
    hops.push({ host: url.hostname, contacted: true });
  }
  if (/^\/inside/.test(url.pathname)) {
    hops.push({ host: "intranet.example.org", contacted: false });
    const problem = { code: "private_address", message: "it leads to a private address" };
    return { problem, hops } as never;
  }
  if (/\/missing/.test(url.pathname)) {
    return { problem: { code: "http_error", message: "the page answered 404." }, hops } as never;
  }
  return {
    text: /\/thin/.test(url.pathname) ? "Only a line." : LONG,
    finalUrl: url.href,
    mediaType: "text/html",
    hops,
    title: `Page ${url.pathname}`,
    published: "2025-03-04",
  } as WebPageRead;
}

export interface FakeWeb {
  readonly env: Pick<RunnerEnv, "pageTool" | "openPage">;
  /** Opens a page the way the agent of this run does. */
  open(ws: Workspace, url: string): void;
  /** Addresses learn-rig opened itself. */
  readonly checked: string[];
}

export function fakeWeb(): FakeWeb {
  type Setup = Parameters<RunnerEnv["pageTool"]>[0];
  const setups = new Map<string, Setup>();
  const checked: string[] = [];
  return {
    checked,
    env: {
      pageTool: async (setup) => {
        const token = String(setups.size).padStart(43, "t");
        setups.set(token, setup);
        return { endpoint: { url: "http://127.0.0.1:9/mcp", token }, close: async () => {} };
      },
      openPage: async (url) => {
        checked.push(url);
        return fakePage(url);
      },
    },
    open(ws, url) {
      const setup = setups.get(ws.spec.pageTool?.token ?? "");
      if (setup === undefined) throw new Error("this run has no page tool");
      const { hostname } = new URL(url);
      const read = hostAllowed(hostname, setup.blocked ?? [])
        ? ({
            problem: { code: "avoided_site", message: "the learner doesn't want it" },
            hops: [{ host: hostname, contacted: false }],
          } as never)
        : fakePage(url);
      setup.onPage?.({ url, read });
    },
  };
}

export interface Proposed {
  readonly url: string;
  readonly why?: string;
  readonly title?: string;
  readonly bridge?: string;
}

/** Opens the pages and writes the topic's file, as the skill asks. */
export function propose(
  web: FakeWeb,
  ws: Workspace,
  topic: string,
  pages: readonly (string | Proposed)[],
): void {
  // A run that only sees short ids has the one comparison of the paper course as `b1`.
  const short = !isNotesRun(ws) && ws.read("course.json").includes('"b1"');
  const list = pages.map((page): Proposed => {
    const entry = typeof page === "string" ? { url: page } : page;
    const bridge = short && entry.bridge === "azure" ? { bridge: "b1" } : {};
    return { title: "", why: "It explains the idea.", ...entry, ...bridge };
  });
  for (const { url } of list) web.open(ws, url);
  writeIn(ws, `planned/${nameIn(ws, topic)}.json`, JSON.stringify(list));
}

export function writeIn(ws: Workspace, path: string, text: string): void {
  mkdirSync(dirname(join(ws.dir, path)), { recursive: true });
  ws.write(path, text);
}

export interface StagedTopic {
  id: string;
  pagesNeeded: number;
  alreadyHas: { url: string }[];
  earlierPages?: { url: string }[];
  alreadyTried: { url: string; reason: string }[];
  comparisonsWithoutPage: string[];
}

/** The topic ids of the paper courses, whose runs only see short ids. */
const IDS = new Map(
  [
    ...["aws-mini", "swimming-mini", "spanish-mini"].map((rig) =>
      readFileSync(join(FIXTURES, rig, "curriculum.yaml"), "utf8"),
    ),
    UPDATE,
  ].flatMap((text) =>
    [...text.replaceAll("\r\n", "\n").matchAll(TOPIC)].map(([, id, title]) => [
      title,
      id as string,
    ]),
  ),
);

const staged = (ws: Workspace) =>
  (JSON.parse(ws.read("topics.json")) as { topics: (StagedTopic & { title: string })[] }).topics;
const courseId = ({ id, title }: { id: string; title: string }) =>
  /^t\d+$/.test(id) ? (IDS.get(title) ?? id) : id;

/** The topics a run is asked for, with the course's ids. */
export const topicsIn = (ws: Workspace): StagedTopic[] =>
  staged(ws).map((topic) => ({ ...topic, id: courseId(topic) }));

/** The name a topic has in this run. */
export const nameIn = (ws: Workspace, topic: string): string =>
  staged(ws).find((entry) => courseId(entry) === topic)?.id ?? topic;

/** True for a run that matches the learner's own notes. */
export const isNotesRun = (ws: Workspace) => ws.spec.prompt.startsWith("Mode: notes");

/** Answers a notes run: reads and proposes one file for the topics named, nothing for others. */
export function matchNotes(
  ws: Workspace,
  topics: readonly string[] = [],
  path = "week-1.md",
): AgentEventDraft[] {
  const [folder] = (
    JSON.parse(ws.read("sources.json")) as { folders: { source: string; folder: string }[] }
  ).folders;
  const note = { source: folder?.source, path, title: "Week one", why: "It shows a mistake." };
  let read = false;
  for (const { id } of topicsIn(ws)) {
    const fits = topics.includes(id);
    read ||= fits;
    writeIn(ws, `planned/${id}.json`, JSON.stringify(fits ? [note] : []));
  }
  return [
    ...(read && folder !== undefined ? readEvents(join(folder.folder, path)) : []),
    usageEvent(0.1),
  ];
}

/** Two good pages on two sites for a topic. */
export const goodPages = (topic: string) => [
  `https://one.example.org/${topic}`,
  `https://two.example.com/${topic}`,
];

/** An agent that finds two good pages for every topic, or does what `special` says. */
export function researchAgent(
  web: FakeWeb,
  special: (ws: Workspace, topics: StagedTopic[]) => AgentEventDraft[] | undefined = () =>
    undefined,
) {
  return workspaceAgent((ws) => {
    const topics = topicsIn(ws);
    const events = special(ws, topics);
    if (events !== undefined) return events;
    if (isNotesRun(ws)) return matchNotes(ws);
    for (const { id } of topics) propose(web, ws, id, goodPages(id));
    return [usageEvent(0.1)];
  });
}
