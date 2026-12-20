import { expect, it } from "vitest";
import { extractVoiceBlock, renderVoiceBlock } from "./voice-block.ts";

const block = renderVoiceBlock("---\nname: demo\n---\n\nHello \n");
it("round trips with CRLF, stripping source metadata only", () => {
  expect(block).toBe(renderVoiceBlock("Hello"));
  expect(extractVoiceBlock(`heading\n${block.replaceAll("\n", "\r\n")}\nend`)).toBe(block);
  expect(extractVoiceBlock(block.replace("Hello", "Hello "))).not.toBe(block);
  expect(extractVoiceBlock("")).toBe("missing");
});
it.each([
  block.split("\n").slice(0, 2).join("\n"),
  `${block}\n${block}`,
  block.split("\n").reverse().join("\n"),
  `${block.split("\n")[0]}\n${block}`,
])("detects broken markers", (s) => expect(extractVoiceBlock(s)).toBe("malformed"));
