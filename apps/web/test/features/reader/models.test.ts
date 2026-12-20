import { expect, it } from "vitest";
import { sourceEntry } from "../../../src/features/reader/sources.js";
import { layer } from "../../support/fake-api.js";

it("maps each source type and filters non-HTTPS URLs", () => {
  const source = layer.sources[0];
  if (!source) throw new Error("Expected a fixture source");
  expect(sourceEntry(source)).toMatchObject({
    kind: "web",
    title: "example.org/chapter",
    href: "https://example.org/chapter",
  });
  expect(sourceEntry({ ...source, url: "http://example.org" }).href).toBeUndefined();
  expect(
    sourceEntry({ ...source, via: { type: "mcp", source: "manual", tool: "lookup" } }).title,
  ).toBe("reference · lookup");
  expect(
    sourceEntry({ ...source, via: { type: "local", source: "manual" }, label: "manual.txt" }).title,
  ).toBe("manual.txt");
});
