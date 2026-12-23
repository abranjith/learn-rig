import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pLimit from "p-limit";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { hashSourceText } from "../../src/sources/normalize.js";
import { readWebSource } from "../../src/sources/read-web.js";
import { FIXTURES } from "../helpers/temp-repo.js";

/**
 * The address-checked transport against real pages (FEAT-023 TASK-003): `rig refresh` must not
 * report updates that didn't happen. Uses the network, but no agent and no allowance.
 */
const MIN_COMPARED = 8;

/** The distinct web addresses in the paper rigs' recorded sources. */
function fixtureUrls(): string[] {
  const urls = new Set<string>();
  for (const file of readdirSync(FIXTURES, { recursive: true, encoding: "utf8" })) {
    if (/(^|[\\/])sources\.yaml$/.test(file)) {
      const { records = [] } = parse(readFileSync(join(FIXTURES, file), "utf8")) as {
        records?: { via: { type: string; url?: string } }[];
      };
      for (const { via } of records) {
        if (via.type === "web" && via.url !== undefined) urls.add(via.url);
      }
    }
  }
  return [...urls].sort();
}

/** A page's fingerprint, or its problem code. */
async function outcome(url: string, fetch?: typeof globalThis.fetch): Promise<string> {
  const read = await readWebSource(url, {
    domains: [new URL(url).hostname.split(".").slice(-2).join(".")],
    userAgent: "learn-rig/0.0.0",
    ...(fetch === undefined ? {} : { fetch }),
  });
  return "problem" in read ? `problem: ${read.problem.code}` : hashSourceText(read.text);
}

it("reads real pages exactly as Node's fetch does", async () => {
  const limit = pLimit(4);
  const results = await Promise.all(
    fixtureUrls().map((url) =>
      limit(async () => {
        const before = await outcome(url, globalThis.fetch);
        const checked = await outcome(url);
        const after = await outcome(url, globalThis.fetch);
        return { url, before, checked, after };
      }),
    ),
  );
  const stable = results.filter(({ before, after }) => before === after);
  for (const { url } of results.filter((result) => !stable.includes(result))) {
    console.log(`left out, the page changes by itself: ${url}`);
  }
  const pages = stable.filter(({ before }) => !before.startsWith("problem"));
  console.log(
    `${results.length} addresses, ${stable.length} compared, ${pages.length} of them readable`,
  );
  for (const { url, before } of stable.filter((result) => !pages.includes(result))) {
    console.log(`${before}: ${url}`);
  }
  expect(stable.map(({ url, checked }) => [url, checked])).toEqual(
    stable.map(({ url, before }) => [url, before]),
  );
  expect(pages.length).toBeGreaterThanOrEqual(MIN_COMPARED);
});
