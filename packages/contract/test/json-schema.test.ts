import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  changeSetSchema,
  curriculumSchema,
  layerFrontMatterSchema,
  overlayFrontMatterSchema,
  practiceItemSchema,
  sourceRecordSchema,
} from "../src/index.js";

describe("agent-facing JSON Schemas", () => {
  it.each([
    ["layer front matter", layerFrontMatterSchema],
    ["overlay front matter", overlayFrontMatterSchema],
    ["practice item", practiceItemSchema],
    ["source record", sourceRecordSchema],
    ["curriculum", curriculumSchema],
    ["change set", changeSetSchema],
  ])("%s converts", (_name, schema) => {
    const json = z.toJSONSchema(schema, { io: "input" });
    expect(json.type ?? json.anyOf ?? json.oneOf).toBeDefined();
    expect(JSON.parse(JSON.stringify(json))).toEqual(json);
  });
});
