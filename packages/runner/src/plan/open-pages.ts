import { type OpenedPage, THIN_PAGE_CHARS } from "@learn-rig/contract";
import pLimit from "p-limit";
import type { JobLogDraft } from "../job/log.js";
import { MAX_MEDIA_TYPE_CHARS, MAX_TITLE_CHARS, plainLine } from "../research/check-proposed.js";
import { pageText } from "../sources/page-tool.js";
import type { WebPageRead } from "../sources/read-web.js";

/**
 * Opens the pages of a plan with learn-rig's own reader (FEAT-025): pages a learner adds, and
 * every planned page before a course is approved.
 */

/** Pages opened at the same time. */
const PAGES_AT_ONCE = 4;
const MAX_LOGGED_URL_CHARS = 2048;
const MAX_LOGGED_HOST_CHARS = 253;
const MAX_LOGGED_HOSTS = 6;
const MAX_PROBLEM_CHARS = 2000;
/** Problems that may be gone a moment later. */
const RETRY: ReadonlySet<string> = new Set(["timeout", "failed"]);

export interface PageToOpen {
  readonly url: string;
  /** Topics that use the page. */
  readonly topics: readonly string[];
}

export interface PageReader {
  readonly openPage: (url: string) => Promise<WebPageRead>;
}

export interface OpenPagesOptions {
  readonly taskId: string;
  readonly clock: () => Date;
  readonly log: (event: Extract<JobLogDraft, { type: "page_checked" }>) => void;
  readonly signal?: AbortSignal | undefined;
}

export type OpenPageResult =
  | { readonly page: OpenedPage }
  | { readonly problem: { readonly code: string; readonly message: string } };

/** Opens each distinct address once, and tries once more after a timeout or a lost connection. */
export async function openPages(
  pages: readonly PageToOpen[],
  readers: PageReader,
  { taskId, clock, log, signal }: OpenPagesOptions,
): Promise<ReadonlyMap<string, OpenPageResult>> {
  const topics = new Map<string, Set<string>>();
  for (const page of pages) {
    const known = topics.get(page.url) ?? new Set();
    for (const topic of page.topics) known.add(topic);
    topics.set(page.url, known);
  }
  const limit = pLimit(PAGES_AT_ONCE);
  const open = async (url: string): Promise<OpenPageResult> => {
    const openedAt = clock().toISOString();
    let read = await readers.openPage(url);
    if ("problem" in read && RETRY.has(read.problem.code) && signal?.aborted !== true) {
      read = await readers.openPage(url);
    }
    const [topic, ...others] = topics.get(url) ?? [];
    const event = {
      type: "page_checked" as const,
      taskId,
      attempt: 1,
      ...(topic === undefined || others.length > 0 ? {} : { topic }),
      via: { type: "web" as const, tool: "web", url },
      hosts: read.hops
        .filter(({ host }) => host !== "")
        .slice(0, MAX_LOGGED_HOSTS)
        .map(({ host }) => host.slice(0, MAX_LOGGED_HOST_CHARS)),
    };
    if ("problem" in read) {
      const { code, message } = read.problem;
      const problem = { code, message: message.slice(0, MAX_PROBLEM_CHARS) };
      log({ ...event, result: "refused", problem });
      return { problem };
    }
    const chars = pageText(read.text).length;
    log({
      ...event,
      finalUrl: read.finalUrl.slice(0, MAX_LOGGED_URL_CHARS),
      result: "readable",
      thin: chars < THIN_PAGE_CHARS,
      chars,
    });
    const final = new URL(read.finalUrl);
    return {
      page: {
        url: read.finalUrl,
        title:
          plainLine(read.title ?? "", MAX_TITLE_CHARS) ||
          plainLine(`${final.hostname}${final.pathname}`, MAX_TITLE_CHARS),
        mediaType: read.mediaType.slice(0, MAX_MEDIA_TYPE_CHARS),
        openedAt,
        ...(read.published === undefined ? {} : { published: read.published }),
        chars,
      },
    };
  };
  const results = await Promise.all(
    [...topics.keys()].map((url) => limit(async () => [url, await open(url)] as const)),
  );
  return new Map(results);
}
