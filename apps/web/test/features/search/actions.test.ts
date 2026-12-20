import { describe, expect, it, vi } from "vitest";
import { type ActionContext, runAction } from "../../../src/features/search/actions.js";
import type { ActionId } from "../../../src/features/search/registry.js";

function context(calmMode = false) {
  const ctx = {
    patchSettings: vi.fn(),
    navigate: vi.fn(),
    showToast: vi.fn(),
    settings: { theme: "system", calmMode },
  } satisfies ActionContext;
  return ctx;
}

describe("runAction", () => {
  it.each<[ActionId, keyof ReturnType<typeof context>, unknown]>([
    ["theme-paper", "patchSettings", { theme: "light" }],
    ["theme-graphite", "patchSettings", { theme: "dark" }],
    ["theme-system", "patchSettings", { theme: "system" }],
    ["game-off", "patchSettings", { calmMode: true }],
    ["game-on", "patchSettings", { calmMode: false }],
    ["review-start", "navigate", "/review?start=1"],
    ["course-add", "navigate", "/?add=course"],
  ])("%s calls %s with %o", (id, fn, value) => {
    const ctx = context(id === "game-on");
    runAction(id, ctx);
    expect(ctx[fn]).toHaveBeenCalledWith(value);
  });

  it.each(["theme-paper", "theme-graphite", "theme-system", "review-start", "course-add"] as const)(
    "%s shows no toast",
    (id) => {
      const ctx = context();
      runAction(id, ctx);
      expect(ctx.showToast).not.toHaveBeenCalled();
    },
  );

  it("turns game elements off with a toast whose Undo turns them back on", () => {
    const ctx = context(false);
    runAction("game-off", ctx);
    expect(ctx.showToast).toHaveBeenCalledOnce();
    const toast = ctx.showToast.mock.calls[0]?.[0];
    expect(toast.message).toBe("Game elements off");
    expect(toast.action.label).toBe("Undo");
    toast.action.onClick();
    expect(ctx.patchSettings.mock.calls).toEqual([[{ calmMode: true }], [{ calmMode: false }]]);
  });

  it("turns game elements on with an Undo back to off", () => {
    const ctx = context(true);
    runAction("game-on", ctx);
    const toast = ctx.showToast.mock.calls[0]?.[0];
    expect(toast.message).toBe("Game elements on");
    toast.action.onClick();
    expect(ctx.patchSettings.mock.calls).toEqual([[{ calmMode: false }], [{ calmMode: true }]]);
  });

  it("only accepts allowlisted ids", () => {
    const ctx = context();
    // @ts-expect-error an unknown action id does not type-check
    runAction("delete-course", ctx);
    expect(ctx.patchSettings).not.toHaveBeenCalled();
    expect(ctx.navigate).not.toHaveBeenCalled();
  });
});
