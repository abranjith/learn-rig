import { describe, expect, it } from "vitest";
import { lessonModeSchema, settingsPatchSchema, settingsSchema } from "../../src/index.js";

const settings = {
  theme: "system",
  calmMode: false,
  dayStartsAtHour: 4,
  lessonMode: "scroll",
  rigs: {},
};

describe("lesson mode setting", () => {
  it("accepts both modes", () => {
    expect(lessonModeSchema.options).toEqual(["scroll", "step"]);
    expect(settingsSchema.parse({ ...settings, lessonMode: "step" }).lessonMode).toBe("step");
  });

  it("rejects a missing or unknown mode in full settings", () => {
    const { lessonMode: _, ...missing } = settings;
    expect(settingsSchema.safeParse(missing).success).toBe(false);
    expect(settingsSchema.safeParse({ ...settings, lessonMode: "fast" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...settings, lessonMode: "Step" }).success).toBe(false);
  });

  it("accepts the mode alone in a patch and rejects an unknown one", () => {
    expect(settingsPatchSchema.parse({ lessonMode: "step" })).toEqual({ lessonMode: "step" });
    expect(settingsPatchSchema.safeParse({ lessonMode: "fast" }).success).toBe(false);
    expect(settingsPatchSchema.parse({})).toEqual({});
  });
});
