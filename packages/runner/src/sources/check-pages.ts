import type { SourcePolicy } from "@learn-rig/contract";
import { readWebSource } from "./read-web.js";
import type { ReadProblem } from "./types.js";

/**
 * Starting pages (FEAT-005 TASK-008, Rig Contract 1.1): web pages the user named as places to
 * begin reading. The CLI checks each one with the runner's own web reader before `rig new`, so
 * a page the runner could never read again (off the allowed domains, a PDF, a page built by
 * JavaScript) is caught before a job is paid for. A starting page is a hint, not a citation:
 * nothing here records a source.
 */

/** One page's check. */
export interface StartPageCheck {
  readonly url: string;
  readonly ok: boolean;
  readonly problem?: ReadProblem;
}

export interface StartPageCheckOptions {
  /** `learn-rig/<version>`: nothing personal. */
  readonly userAgent: string;
  /** Sites the learner blocked: a page that redirects to one is refused too. */
  readonly blocked?: readonly string[];
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

/** Reads each page with the web reader under the policy's domains, one at a time, in order. */
export async function checkStartPages(
  urls: readonly string[],
  policy: SourcePolicy,
  options: StartPageCheckOptions,
): Promise<StartPageCheck[]> {
  const out: StartPageCheck[] = [];
  for (const url of urls) {
    const read = await readWebSource(url, {
      domains: policy.web.domains,
      userAgent: options.userAgent,
      ...(options.blocked === undefined ? {} : { blocked: options.blocked }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    out.push("problem" in read ? { url, ok: false, problem: read.problem } : { url, ok: true });
  }
  return out;
}

/** The staged file that lists a rig's starting pages for the agent. */
export const START_PAGES_FILE = "start-pages.md";

/** `start-pages.md` for the given pages; empty when there are none (nothing is staged). */
export function startPagesFiles(
  pages: readonly string[] | undefined,
): Readonly<Record<string, string>> {
  if (pages === undefined || pages.length === 0) {
    return {};
  }
  const text = [
    "# Starting pages",
    "",
    "Start reading here; cite only what you read.",
    "These pages are where the rig's author asked you to begin. They are not sources by",
    "themselves: a page becomes a source only when you read it and cite it.",
    "",
    ...pages.map((page) => `- ${page}`),
    "",
  ].join("\n");
  return { [START_PAGES_FILE]: text };
}
