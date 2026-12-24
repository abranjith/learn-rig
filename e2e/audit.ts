import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Page } from "@playwright/test";
import { findBannedTerms } from "../scripts/checks/match-vocabulary.ts";

// Reuse the same axe engine as the Storybook accessibility checks.
const ui = createRequire(new URL("../packages/ui/package.json", import.meta.url));
const axe = createRequire(ui.resolve("@storybook/addon-a11y")).resolve("axe-core");
/** Checks accessibility and plain words in one part of the page. */
export async function audit(page: Page, selector: string) {
  await page.evaluate(readFileSync(axe, "utf8"));
  const issues = await page.evaluate(async (target) => {
    const api = (
      window as unknown as {
        axe: {
          run: (
            root: string,
            opts: unknown,
          ) => Promise<{
            violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[];
          }>;
        };
      }
    ).axe;
    const { violations } = await api.run(target, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]);
  }, selector);
  expect(issues).toEqual([]);
  const { banned } = JSON.parse(readFileSync("scripts/checks/config/vocabulary.json", "utf8"));
  // biome-ignore lint/performance/useDomNodeTextContent: check only learner-visible text.
  expect(findBannedTerms(await page.locator(selector).innerText(), banned)).toEqual([]);
}
