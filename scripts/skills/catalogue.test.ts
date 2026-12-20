import { expect, it } from "vitest";
import { parseCatalogueNames, parseSkillFrontMatter } from "./catalogue.ts";

const skill = (name: string, description: string, body = "body") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
it.each(["", "Upper", "a".repeat(65)])("rejects name %s", (name) =>
  expect(() => parseSkillFrontMatter(skill(name, "ok"))).toThrow(),
);
it.each(["|\n  one\n  two", "x".repeat(1025), ""])("rejects invalid descriptions", (d) =>
  expect(() => parseSkillFrontMatter(skill("a", d))).toThrow(),
);
it("requires body and accepts the upper bounds", () => {
  expect(() => parseSkillFrontMatter(skill("a", "ok", " "))).toThrow();
  expect(parseSkillFrontMatter(skill("a".repeat(64), "x".repeat(1024))).name).toHaveLength(64);
});
it("reads the first catalogue table only", () =>
  expect(
    parseCatalogueNames(
      "## Other\n| [x](x) |\n## Catalogue\n| [a](./a) |\n| [b](b) |\n\n| [c](c) |",
    ),
  ).toEqual([
    { name: "a", line: 4 },
    { name: "b", line: 5 },
  ]));
