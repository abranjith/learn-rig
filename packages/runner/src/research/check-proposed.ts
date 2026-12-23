import {
  hostAllowed,
  isSearchPage,
  type PlannedSource,
  THIN_PAGE_CHARS,
} from "@learn-rig/contract";
import pLimit from "p-limit";
import type { JobLogDraft } from "../job/log.js";
import { pageText } from "../sources/page-tool.js";
import type { PageHop, WebPageRead } from "../sources/read-web.js";

/**
 * Checks the pages an agent proposed as sources (FEAT-024). learn-rig opens every page itself:
 * an address the agent invented, never opened, or can't be read is refused with a reason the
 * agent gets back. The date, the length and the final address come from the page, never from the
 * agent.
 */

/** Pages opened at the same time. */
const PAGES_AT_ONCE = 4;
export const MAX_TITLE_CHARS = 200;
const MAX_WHY_CHARS = 300;
export const MAX_MEDIA_TYPE_CHARS = 100;
const MAX_LOGGED_URL_CHARS = 2048;
const MAX_LOGGED_HOST_CHARS = 253;
const MAX_LOGGED_HOSTS = 6;
const MAX_PROBLEM_CHARS = 2000;

export interface ProposedPage {
  /** The topic the page is for; absent for a main reference of the outline. */
  readonly topic?: string;
  readonly url: string;
  readonly title?: string | undefined;
  readonly why: string;
  readonly bridge?: string | undefined;
}

/** An address the agent opened in this task, and where it ended when it could be read. */
export interface OpenedPage {
  readonly url: string;
  readonly finalUrl?: string;
}

export interface CheckedPage {
  readonly topic?: string;
  /** The address as the agent gave it. */
  readonly url: string;
  /** Too little text to count toward the sources a topic needs. */
  readonly thin: boolean;
  /** Everything but the id, which depends on the file it goes into. */
  readonly source: Omit<PlannedSource, "id">;
}

export interface RefusedPage {
  readonly topic?: string;
  readonly url: string;
  readonly problem: { readonly code: string; readonly message: string };
}

export interface CheckedPages {
  readonly readable: readonly CheckedPage[];
  readonly refused: readonly RefusedPage[];
}

export interface CheckProposedInput {
  readonly taskId: string;
  readonly attempt: number;
  readonly proposed: readonly ProposedPage[];
  readonly opened: readonly OpenedPage[];
  /** Sites the learner doesn't want. */
  readonly avoid: readonly string[];
  readonly openPage: (url: string) => Promise<WebPageRead>;
  readonly clock: () => Date;
  readonly log: (event: Extract<JobLogDraft, { type: "page_checked" }>) => void;
}

type Outcome =
  | { readonly problem: RefusedPage["problem"]; readonly hops: readonly PageHop[]; at?: string }
  | { readonly read: Extract<WebPageRead, { text: string }>; readonly openedAt: string };

/** One line of plain text: no control characters, no markup, cut to a length. */
export function plainLine(value: string, max: number): string {
  const line = value
    .replace(/<[^<>]*>/g, " ")
    .replace(/!?\[([^\][]*)\]\([^()]*\)/g, "$1")
    .replace(/[<>`*]/g, "")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .replace(/^#+ /, "")
    .trim();
  if (line.length <= max) {
    return line;
  }
  const end = /[\uD800-\uDBFF]/.test(line.charAt(max - 2)) ? max - 2 : max - 1;
  return `${line.slice(0, end).trimEnd()}…`;
}

/** An address without its fragment, or undefined when it isn't one. */
function pageAddress(value: string): URL | undefined {
  if (!URL.canParse(value)) {
    return undefined;
  }
  const url = new URL(value);
  url.hash = "";
  return url;
}

const refused = (code: string, message: string, hops: readonly PageHop[] = []): Outcome => ({
  problem: { code, message },
  hops,
});

async function checkAddress(
  url: URL,
  opened: ReadonlySet<string>,
  input: CheckProposedInput,
): Promise<Outcome> {
  const host = { host: url.hostname, contacted: false };
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    return refused("not_allowed", "it must be a public https page", [host]);
  }
  if (isSearchPage(url)) {
    return refused("not_allowed", "it is a list of search results, not a page", [host]);
  }
  if (hostAllowed(url.hostname, input.avoid)) {
    return refused("avoided_site", `the learner doesn't want pages from ${url.hostname}`, [host]);
  }
  if (!opened.has(url.href)) {
    return refused("not_opened", "you proposed it without opening it", [host]);
  }
  const openedAt = input.clock().toISOString();
  const read = await input.openPage(url.href);
  if ("problem" in read) {
    return { problem: read.problem, hops: read.hops };
  }
  const final = new URL(read.finalUrl);
  const ended = (code: string, message: string): Outcome => ({
    problem: { code, message },
    hops: read.hops,
    at: read.finalUrl,
  });
  if (hostAllowed(final.hostname, input.avoid)) {
    return ended("avoided_site", `it ended at ${final.hostname}, a site the learner doesn't want`);
  }
  if (final.pathname === "/" && final.search === "") {
    return ended("home_page", "it ended at a site's home page; give the exact page");
  }
  return { read, openedAt };
}

function hostsOf(hops: readonly PageHop[]): string[] {
  return hops
    .filter(({ host }) => host !== "")
    .slice(0, MAX_LOGGED_HOSTS)
    .map(({ host }) => host.slice(0, MAX_LOGGED_HOST_CHARS));
}

export async function checkProposedPages(input: CheckProposedInput): Promise<CheckedPages> {
  const opened = new Set(
    input.opened.flatMap(({ url, finalUrl }) =>
      [url, finalUrl].flatMap((value) =>
        value === undefined ? [] : [pageAddress(value)?.href ?? ""],
      ),
    ),
  );
  const limit = pLimit(PAGES_AT_ONCE);
  // One check per address, however many topics it is proposed for.
  const checks = new Map<string, Promise<Outcome>>();
  const outcomes = await Promise.all(
    input.proposed.map((page) => {
      const url = pageAddress(page.url);
      if (url === undefined) {
        return refused("not_allowed", "it isn't a web address");
      }
      let check = checks.get(url.href);
      if (check === undefined) {
        check = limit(() => checkAddress(url, opened, input));
        checks.set(url.href, check);
      }
      return check;
    }),
  );

  const readable: CheckedPage[] = [];
  const refusals: RefusedPage[] = [];
  const kept = new Set<string>();
  const logged = new Set<string>();
  for (const [index, page] of input.proposed.entries()) {
    const outcome = outcomes[index] as Outcome;
    const topic = page.topic === undefined ? {} : { topic: page.topic };
    const text = "read" in outcome ? pageText(outcome.read.text) : "";
    const thin = "read" in outcome && text.length < THIN_PAGE_CHARS;
    const url = pageAddress(page.url);
    const once = `${page.topic ?? ""} ${url?.href}`;
    // What isn't an address has no host to record.
    if (url !== undefined && !logged.has(once)) {
      logged.add(once);
      const finalUrl = "read" in outcome ? outcome.read.finalUrl : outcome.at;
      input.log({
        type: "page_checked",
        taskId: input.taskId,
        attempt: input.attempt,
        ...topic,
        via: { type: "web", tool: "web", url: page.url },
        ...(finalUrl === undefined ? {} : { finalUrl: finalUrl.slice(0, MAX_LOGGED_URL_CHARS) }),
        hosts: hostsOf("read" in outcome ? outcome.read.hops : outcome.hops),
        ...("read" in outcome
          ? { result: "readable", thin, chars: text.length }
          : {
              result: "refused",
              problem: {
                code: outcome.problem.code,
                message: outcome.problem.message.slice(0, MAX_PROBLEM_CHARS),
              },
            }),
      });
    }
    if (!("read" in outcome)) {
      refusals.push({ ...topic, url: page.url, problem: outcome.problem });
      continue;
    }
    const { read, openedAt } = outcome;
    // Two addresses that end at the same page are one source of a topic.
    const same = `${page.topic ?? ""} ${page.bridge ?? ""} ${read.finalUrl}`;
    if (kept.has(same)) {
      continue;
    }
    kept.add(same);
    const final = new URL(read.finalUrl);
    const title =
      [page.title, read.title]
        .map((value) => plainLine(value ?? "", MAX_TITLE_CHARS))
        .find((value) => value !== "") ??
      plainLine(`${final.hostname}${final.pathname}`, MAX_TITLE_CHARS);
    readable.push({
      ...topic,
      url: page.url,
      thin,
      source: {
        via: { type: "web", tool: "web", url: read.finalUrl },
        title,
        mediaType: read.mediaType.slice(0, MAX_MEDIA_TYPE_CHARS),
        why: plainLine(page.why, MAX_WHY_CHARS) || title,
        openedAt,
        ...(read.published === undefined ? {} : { published: read.published }),
        chars: text.length,
        ...(page.bridge === undefined ? {} : { bridge: page.bridge }),
      },
    });
  }
  return { readable, refused: refusals };
}
