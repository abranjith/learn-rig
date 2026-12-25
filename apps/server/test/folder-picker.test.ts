import { expect, it, vi } from "vitest";
import { createFolderPicker, type PickerProcess } from "../src/sources/folder-picker.js";

const signal = new AbortController().signal;
const ended = (exitCode: number | undefined, stdout = "", stderr = ""): PickerProcess => ({
  exitCode,
  stdout,
  stderr,
});
function picker(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, ...results: PickerProcess[]) {
  const run = vi.fn(async (_file: string, _args: readonly string[], _signal: AbortSignal) => {
    const result = results.shift();
    if (result === undefined) throw new Error("no program expected");
    return result;
  });
  return {
    pick: () => createFolderPicker({ platform, env, run })(signal),
    files: () => run.mock.calls.map(([file]) => file),
    run,
  };
}
const desktop = { DISPLAY: ":0" };

it.each([
  ["win32", {}, ended(0, "C:\\Users\\me\\Tea é"), "C:\\Users\\me\\Tea é"],
  ["darwin", {}, ended(0, "/Users/me/Tea/\n"), "/Users/me/Tea/"],
  ["linux", desktop, ended(0, "/home/me/Tea\n"), "/home/me/Tea"],
] as const)("gives the folder on %s", async (platform, env, result, path) => {
  const { pick, run } = picker(platform, env, result);
  expect(await pick()).toEqual({ status: "picked", path });
  expect(run.mock.calls[0]?.[2]).toBe(signal);
});

it.each([
  ["win32", {}, ended(0)],
  ["darwin", {}, ended(1, "", "execution error: User canceled. (-128)")],
  ["linux", desktop, ended(1)],
] as const)("knows a cancel on %s", async (platform, env, result) => {
  expect(await picker(platform, env, result).pick()).toEqual({ status: "cancelled" });
});

it.each([
  ["win32", {}, [ended(1, "", "Add-Type is blocked")]],
  ["win32", {}, [ended(undefined)]],
  ["darwin", {}, [ended(1, "", "no window server")]],
  ["linux", {}, []],
  ["linux", desktop, [ended(undefined), ended(undefined)]],
  ["win32", { SSH_CONNECTION: "x" }, []],
] as const)("says when %s can't show the window", async (platform, env, results) => {
  expect(await picker(platform, env, ...results).pick()).toEqual({ status: "unavailable" });
});

it("runs Windows PowerShell from the system folder, and falls back to KDE's window", async () => {
  const windows = picker("win32", { SystemRoot: "D:\\Win" }, ended(0));
  await windows.pick();
  expect(windows.files()).toEqual(["D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"]);
  const kde = picker("linux", { WAYLAND_DISPLAY: "w" }, ended(undefined), ended(0, "/home/me/a\n"));
  expect(await kde.pick()).toEqual({ status: "picked", path: "/home/me/a" });
  expect(kde.files()).toEqual(["zenity", "kdialog"]);
});
