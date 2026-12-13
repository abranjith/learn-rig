import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/** The static Storybook build the `ui` Playwright project runs against. */
export const STORYBOOK_INDEX = join(
  import.meta.dirname,
  "..",
  "..",
  "packages",
  "ui",
  "storybook-static",
  "index.json",
);

let cached: ReadonlySet<string> | undefined;

/** Story ids in the built Storybook. Fails clearly when the build is missing. */
export function storyIds(indexPath = STORYBOOK_INDEX): ReadonlySet<string> {
  if (cached !== undefined && indexPath === STORYBOOK_INDEX) {
    return cached;
  }
  let raw: string;
  try {
    raw = readFileSync(indexPath, "utf8");
  } catch {
    throw new Error(
      `Storybook build not found at ${indexPath}. Run "pnpm --filter @learn-rig/ui build-storybook" first.`,
    );
  }
  const index = JSON.parse(raw) as { entries?: Record<string, { type?: string }> };
  const ids = new Set(
    Object.entries(index.entries ?? {})
      .filter(([, entry]) => entry.type === "story")
      .map(([id]) => id),
  );
  if (indexPath === STORYBOOK_INDEX) {
    cached = ids;
  }
  return ids;
}

export interface StoryGlobals {
  readonly theme: "light" | "dark";
  readonly calm: boolean;
}

/** The iframe URL of a story with the given toolbar globals. Throws on an unknown id. */
export function storyUrl(
  id: string,
  globals: StoryGlobals,
  ids: ReadonlySet<string> = storyIds(),
): string {
  if (!ids.has(id)) {
    throw new Error(
      `Unknown story id "${id}". Check the story's title and export name; known ids include: ${[
        ...ids,
      ]
        .filter((known) => known.split("--")[0] === id.split("--")[0])
        .join(", ")}`,
    );
  }
  const calm = globals.calm ? "on" : "off";
  return `/iframe.html?id=${encodeURIComponent(id)}&viewMode=story&globals=theme:${globals.theme};calm:${calm}`;
}

/** Opens a story and waits until it has rendered and its fonts have loaded. */
export async function openStory(page: Page, id: string, globals: StoryGlobals): Promise<void> {
  await page.goto(storyUrl(id, globals));
  await page.locator("#storybook-root > *").first().waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}
