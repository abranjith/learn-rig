import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkVocabulary, findBannedTerms, vocabularySchema } from "./vocabulary.ts";

const config = vocabularySchema.parse(
  JSON.parse(readFileSync("scripts/checks/config/vocabulary.json", "utf8")),
);
const run = (text: string, path = "view.tsx") =>
  checkVocabulary([{ path, text }], { ...config, scan: ["**/*.tsx"] });
it("matches the voice guide", () => {
  expect(new Set(config.banned.map((x) => x.term))).toEqual(
    new Set(
      readFileSync("skills/learn-rig-voice/references/vocabulary.md", "utf8")
        .trim()
        .split("## Banned in shell copy")[1]
        ?.trim()
        .split(", "),
    ),
  );
});
it.each([
  "<p>Open the rig</p>",
  '<p aria-label="Remove rig"/>',
  '<p title={"Jobs"}/>',
  "<p placeholder={`Search ${x} nodes`}/>",
  "<p>Dry run dry-run freezes Boss Paper rig</p>",
])("checks %s", (s) => expect(run(s).length).toBeGreaterThan(0));
it("checks copy and deduplicates by line", () => {
  expect(run('const s="L1 · L2"', "apps/web/src/copy/a.ts")).toMatchObject([
    { line: 1, match: "L1" },
  ]);
  expect(run('const s="rig"', "apps/web/src/copy/cli.ts")).toEqual([]);
  expect(findBannedTerms("tracking nodejs rigour bridget l1", config.banned)).toEqual([]);
  expect(
    run(
      'const rigUuid="jobs"; // rig\n<p className="track-x" data-pattern="job-status">{nodeId}{levelId(1)}</p>',
    ),
  ).toEqual([]);
});
it("requires a reason", () => {
  expect(run("// vocabulary-allow-next-line: example\n<p>rig</p>")).toEqual([]);
  expect(run("// vocabulary-allow-next-line: \n<p>rig</p>")).toMatchObject([{ line: 2 }]);
});
it("rejects syntax errors", () => expect(() => run("<p>")).toThrow("view.tsx"));
it("scans the shell, shared components and stories", () => {
  expect(config.scan).toEqual(
    expect.arrayContaining([
      "apps/web/src/**/*.tsx",
      "packages/ui/src/**/*.tsx",
      "packages/ui/stories/**/*.tsx",
    ]),
  );
});
