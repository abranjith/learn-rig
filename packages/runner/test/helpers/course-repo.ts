import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type CourseOptions, courseFiles } from "../../../contract/test/helpers/course.js";
import { openWebPage } from "../../src/sources/read-web.js";
import { makeTempRig, type TempRig } from "./temp-repo.js";

/** The small course of the contract's plan tests, committed in a repository of its own. */
export async function makeCourseRepo(
  options: CourseOptions = {},
  extra: Readonly<Record<string, string>> = {},
): Promise<TempRig> {
  const temp = await makeTempRig("swimming-mini");
  for (const entry of await readdir(temp.rigDir)) {
    if (entry !== ".git") await rm(join(temp.rigDir, entry), { recursive: true });
  }
  for (const [path, text] of Object.entries({ ...courseFiles(options), ...extra })) {
    const target = join(temp.rigDir, ...path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text as string);
  }
  await temp.git("add", "-A");
  await temp.git("commit", "-qm", "course");
  return temp;
}

type Answer = { status?: number; type?: string; body?: string; to?: string } | Error;

const TEXT = "A sentence a lesson can use. ".repeat(120);
export const html = (title: string | undefined, body = TEXT) =>
  `<html><head>${title === undefined ? "" : `<title>${title}</title>`}</head><body><p>${body}</p></body></html>`;

/**
 * A web of pages by address, behind learn-rig's real reader. A list answers one request after
 * the other. Addresses it doesn't name answer 404.
 */
export function pageWeb(pages: Readonly<Record<string, Answer | readonly Answer[]>>) {
  const asked: string[] = [];
  const queues = new Map(
    Object.entries(pages).map(([url, answer]) => [
      url,
      (Array.isArray(answer) ? [...answer] : [answer]) as Answer[],
    ]),
  );
  const fetchPage = (async (input: string) => {
    asked.push(input);
    const queue = queues.get(input);
    const answer = queue === undefined ? undefined : queue.length > 1 ? queue.shift() : queue[0];
    if (answer === undefined) return new Response("gone", { status: 404 });
    if (answer instanceof Error) throw answer;
    if (answer.to !== undefined) {
      return new Response(null, { status: 302, headers: { location: answer.to } });
    }
    return new Response(answer.body ?? html("A page"), {
      status: answer.status ?? 200,
      headers: { "content-type": answer.type ?? "text/html; charset=utf-8" },
    });
  }) as typeof fetch;
  return {
    /** Every request, in order. */
    asked,
    fetch: fetchPage,
    openPage: (url: string, options: Partial<Parameters<typeof openWebPage>[1]> = {}) =>
      openWebPage(url, {
        domains: "any-public-host",
        userAgent: "learn-rig/test",
        fetch: fetchPage,
        ...options,
      }),
  };
}
