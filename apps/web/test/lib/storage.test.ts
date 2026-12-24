import { describe, expect, it, vi } from "vitest";
import {
  addRecentSearch,
  clearRecentSearches,
  dismissHowItWorks,
  readAppearance,
  readBuildNotifications,
  readHowItWorksDismissed,
  readLessonMode,
  readRecentSearches,
  takeLegacyReaderMode,
  writeAppearance,
  writeBuildNotifications,
  writeLessonMode,
} from "../../src/lib/storage.js";

it("handles missing, corrupt and unknown values", () => {
  expect(readAppearance()).toEqual({ theme: "system", calm: false });
  localStorage.setItem("learn-rig.appearance", "broken");
  expect(readAppearance()).toEqual({ theme: "system", calm: false });
  localStorage.setItem("learn-rig.appearance", '{"theme":"new-theme","calm":true}');
  expect(readAppearance()).toEqual({ theme: "system", calm: true });
});

describe("lesson mode cache", () => {
  it("defaults to scroll and only reads step exactly", () => {
    expect(readLessonMode()).toBe("scroll");
    writeLessonMode("step");
    expect(readLessonMode()).toBe("step");
    for (const other of ["Step", "scroll", "", "steps"]) {
      localStorage.setItem("learn-rig.lesson-mode", other);
      expect(readLessonMode()).toBe("scroll");
    }
  });

  it("takes the old toggle's choice once", () => {
    expect(takeLegacyReaderMode()).toBeUndefined();
    localStorage.setItem("learn-rig.reader-mode", "step");
    expect(takeLegacyReaderMode()).toBe("step");
    expect(localStorage.getItem("learn-rig.reader-mode")).toBeNull();
    expect(takeLegacyReaderMode()).toBeUndefined();
    localStorage.setItem("learn-rig.reader-mode", "scroll");
    expect(takeLegacyReaderMode()).toBe("scroll");
  });

  it("survives blocked storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readLessonMode()).toBe("scroll");
    expect(() => writeLessonMode("step")).not.toThrow();
    expect(takeLegacyReaderMode()).toBeUndefined();
  });
});

it("survives blocked storage", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(readAppearance()).toEqual({ theme: "system", calm: false });
  expect(() => writeAppearance({ theme: "dark", calm: true })).not.toThrow();
});

describe("recent searches", () => {
  const KEY = "learn-rig.recent-searches";

  it("reads an empty list by default and for bad values", () => {
    expect(readRecentSearches()).toEqual([]);
    for (const bad of ["not json", "{}", '"text"', "null", "42"]) {
      localStorage.setItem(KEY, bad);
      expect(readRecentSearches()).toEqual([]);
    }
  });

  it("drops non-strings and blanks, trims and keeps five", () => {
    localStorage.setItem(KEY, JSON.stringify([" a ", 1, "", "  ", "b", "c", "d", "e", "f", null]));
    expect(readRecentSearches()).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("adds newest first, removes case-insensitive duplicates and caps at five", () => {
    for (const query of ["one", "two", "three", "four", "five"]) addRecentSearch(query);
    expect(addRecentSearch("  TWO ")).toEqual(["TWO", "five", "four", "three", "one"]);
    expect(addRecentSearch("six")).toEqual(["six", "TWO", "five", "four", "three"]);
    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]")).toHaveLength(5);
  });

  it("ignores a blank query and clears the key", () => {
    addRecentSearch("kept");
    expect(addRecentSearch("   ")).toEqual(["kept"]);
    clearRecentSearches();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(readRecentSearches()).toEqual([]);
  });

  it("survives unavailable storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readRecentSearches()).toEqual([]);
    expect(addRecentSearch("x")).toEqual(["x"]);
    expect(() => clearRecentSearches()).not.toThrow();
  });
});

describe("first-run dismissal", () => {
  it("is false until dismissed and only accepts the exact value", () => {
    expect(readHowItWorksDismissed()).toBe(false);
    localStorage.setItem("learn-rig.how-it-works", "yes");
    expect(readHowItWorksDismissed()).toBe(false);
    dismissHowItWorks();
    expect(localStorage.getItem("learn-rig.how-it-works")).toBe("dismissed");
    expect(readHowItWorksDismissed()).toBe(true);
  });
});

import { readSeenLevel, writeSeenLevel } from "../../src/lib/storage.js";

it("accepts only positive whole levels", () => {
  expect(readSeenLevel()).toBeUndefined();
  for (const value of ["", "0", "-1", "1.2", " 3", "2e3", "NaN", "999999999999999999999"]) {
    localStorage.setItem("learn-rig:seen-level", value);
    expect(readSeenLevel()).toBeUndefined();
  }
  writeSeenLevel(4);
  expect(readSeenLevel()).toBe(4);
});

describe("build notifications", () => {
  it("are off until they are turned on, and store only that", () => {
    expect(readBuildNotifications()).toBe(false);
    writeBuildNotifications(true);
    expect(readBuildNotifications()).toBe(true);
    expect(Object.entries(localStorage)).toEqual([["learn-rig.build-notifications", "on"]]);
    writeBuildNotifications(false);
    expect(localStorage).toHaveLength(0);
    localStorage.setItem("learn-rig.build-notifications", "true");
    expect(readBuildNotifications()).toBe(false);
  });

  it("stay off when storage is blocked", () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    expect(() => writeBuildNotifications(true)).not.toThrow();
    expect(() => writeBuildNotifications(false)).not.toThrow();
    expect(readBuildNotifications()).toBe(false);
  });
});
