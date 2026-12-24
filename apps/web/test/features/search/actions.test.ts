import { describe, expect, it, vi } from "vitest";
import { type ActionContext, runAction } from "../../../src/features/search/actions.js";
import type { ActionId } from "../../../src/features/search/registry.js";

function context(
  calmMode = false,
  lessonMode: "scroll" | "step" = "scroll",
  save: (patch: unknown) => Promise<unknown> = () => Promise.resolve(),
) {
  const ctx = {
    patchSettings: vi.fn(save),
    navigate: vi.fn(),
    showToast: vi.fn(),
    settings: { theme: "system", calmMode, lessonMode },
  } satisfies ActionContext;
  return ctx;
}

/** Lets the save promises and their handlers run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("runAction", () => {
  it.each<[ActionId, keyof ReturnType<typeof context>, unknown]>([
    ["theme-paper", "patchSettings", { theme: "light" }],
    ["theme-graphite", "patchSettings", { theme: "dark" }],
    ["theme-system", "patchSettings", { theme: "system" }],
    ["game-off", "patchSettings", { calmMode: true }],
    ["game-on", "patchSettings", { calmMode: false }],
    ["lesson-step", "patchSettings", { lessonMode: "step" }],
    ["lesson-scroll", "patchSettings", { lessonMode: "scroll" }],
    ["review-start", "navigate", "/review?start=1"],
    ["course-create", "navigate", "/create-course"],
    ["course-add", "navigate", "/?add=course"],
  ])("%s calls %s with %o", (id, fn, value) => {
    const ctx = context(id === "game-on");
    runAction(id, ctx);
    expect(ctx[fn]).toHaveBeenCalledWith(value);
  });

  it.each([
    "theme-paper",
    "theme-graphite",
    "theme-system",
    "review-start",
    "course-create",
    "course-add",
  ] as const)("%s shows no toast", async (id) => {
    const ctx = context();
    runAction(id, ctx);
    await settle();
    expect(ctx.showToast).not.toHaveBeenCalled();
  });

  it("turns game elements off with a toast whose Undo turns them back on", async () => {
    const ctx = context(false);
    runAction("game-off", ctx);
    expect(ctx.showToast).not.toHaveBeenCalled();
    await settle();
    expect(ctx.showToast).toHaveBeenCalledOnce();
    const toast = ctx.showToast.mock.calls[0]?.[0];
    expect(toast.message).toBe("Game elements off");
    expect(toast.action.label).toBe("Undo");
    expect(toast.actionHint).toBe("Press F8 to undo.");
    toast.action.onClick();
    expect(ctx.patchSettings.mock.calls).toEqual([[{ calmMode: true }], [{ calmMode: false }]]);
  });

  it("turns game elements on with an Undo back to off", async () => {
    const ctx = context(true);
    runAction("game-on", ctx);
    await settle();
    const toast = ctx.showToast.mock.calls[0]?.[0];
    expect(toast.message).toBe("Game elements on");
    toast.action.onClick();
    expect(ctx.patchSettings.mock.calls).toEqual([[{ calmMode: false }], [{ calmMode: true }]]);
  });

  it.each([
    ["lesson-step", "scroll", "Lessons show one step at a time", "step"],
    ["lesson-scroll", "step", "Lessons show all steps at once", "scroll"],
  ] as const)("%s from %s shows a toast whose Undo restores it", async (id, from, message, to) => {
    const ctx = context(false, from);
    runAction(id, ctx);
    await settle();
    const toast = ctx.showToast.mock.calls[0]?.[0];
    expect(toast.message).toBe(message);
    expect(toast.action.label).toBe("Undo");
    toast.action.onClick();
    expect(ctx.patchSettings.mock.calls).toEqual([[{ lessonMode: to }], [{ lessonMode: from }]]);
  });

  it.each(["game-off", "game-on", "lesson-step", "lesson-scroll"] as const)(
    "%s says nothing changed, with no Undo, when the save fails",
    async (id) => {
      const ctx = context(false, "scroll", () => Promise.reject(new Error("offline")));
      runAction(id, ctx);
      await settle();
      expect(ctx.showToast.mock.calls).toEqual([
        [{ message: "Could not change that setting. Try again." }],
      ]);
    },
  );

  it.each(["theme-paper", "theme-graphite", "theme-system"] as const)(
    "%s says nothing changed when the save fails",
    async (id) => {
      const ctx = context(false, "scroll", () => Promise.reject(new Error("offline")));
      runAction(id, ctx);
      await settle();
      expect(ctx.showToast.mock.calls).toEqual([
        [{ message: "Could not change that setting. Try again." }],
      ]);
    },
  );

  it("says nothing changed when Undo fails", async () => {
    let calls = 0;
    const ctx = context(false, "scroll", () =>
      calls++ === 0 ? Promise.resolve() : Promise.reject(new Error("offline")),
    );
    runAction("game-off", ctx);
    await settle();
    ctx.showToast.mock.calls[0]?.[0].action.onClick();
    await settle();
    expect(ctx.showToast.mock.calls[1]).toEqual([
      { message: "Could not change that setting. Try again." },
    ]);
  });

  it("only accepts allowlisted ids", () => {
    const ctx = context();
    // @ts-expect-error an unknown action id does not type-check
    runAction("delete-course", ctx);
    expect(ctx.patchSettings).not.toHaveBeenCalled();
    expect(ctx.navigate).not.toHaveBeenCalled();
  });
});
