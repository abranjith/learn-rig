import { expect, it, vi } from "vitest";
import {
  readAppearance,
  readReaderMode,
  writeAppearance,
  writeReaderMode,
} from "../../src/lib/storage.js";

it("handles missing, corrupt and unknown values", () => {
  expect(readAppearance()).toEqual({ theme: "system", calm: false });
  localStorage.setItem("learn-rig.appearance", "broken");
  expect(readAppearance()).toEqual({ theme: "system", calm: false });
  localStorage.setItem("learn-rig.appearance", '{"theme":"new-theme","calm":true}');
  expect(readAppearance()).toEqual({ theme: "system", calm: true });
  expect(readReaderMode()).toBe("step");
  writeReaderMode("scroll");
  expect(readReaderMode()).toBe("scroll");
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
