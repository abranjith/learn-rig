import type { SettingsPatch } from "@learn-rig/contract";
import { searchCopy } from "../../copy/search.js";
import * as paths from "../../routes/paths.js";
import type { ActionId } from "./registry.js";

export interface ToastRequest {
  readonly message: string;
  readonly action?: { readonly label: string; readonly onClick: () => void };
}

export interface ActionContext {
  readonly patchSettings: (patch: SettingsPatch) => void;
  readonly navigate: (to: string) => void;
  readonly showToast: (toast: ToastRequest) => void;
  /** The settings as they are before the action runs, for Undo. */
  readonly settings: {
    readonly theme: string;
    readonly calmMode: boolean;
    readonly lessonMode: "scroll" | "step";
  };
}

function setLessonMode(lessonMode: "scroll" | "step", ctx: ActionContext) {
  const previous = ctx.settings.lessonMode;
  ctx.patchSettings({ lessonMode });
  ctx.showToast({
    message: lessonMode === "step" ? searchCopy.stepsOneAtATime : searchCopy.stepsAllAtOnce,
    action: { label: searchCopy.undo, onClick: () => ctx.patchSettings({ lessonMode: previous }) },
  });
}

function setGame(calmMode: boolean, ctx: ActionContext) {
  const previous = ctx.settings.calmMode;
  ctx.patchSettings({ calmMode });
  ctx.showToast({
    message: calmMode ? searchCopy.gameOff : searchCopy.gameOn,
    action: { label: searchCopy.undo, onClick: () => ctx.patchSettings({ calmMode: previous }) },
  });
}

/**
 * Runs one allowlisted search action. This switch is the only place a registry action runs; it
 * has no default branch, so a new ActionId fails to type-check until it is handled here.
 */
export function runAction(id: ActionId, ctx: ActionContext): void {
  switch (id) {
    case "theme-paper":
      ctx.patchSettings({ theme: "light" });
      return;
    case "theme-graphite":
      ctx.patchSettings({ theme: "dark" });
      return;
    case "theme-system":
      ctx.patchSettings({ theme: "system" });
      return;
    case "game-off":
      setGame(true, ctx);
      return;
    case "game-on":
      setGame(false, ctx);
      return;
    case "lesson-step":
      setLessonMode("step", ctx);
      return;
    case "lesson-scroll":
      setLessonMode("scroll", ctx);
      return;
    case "review-start":
      ctx.navigate(paths.reviewStart());
      return;
    case "course-add":
      ctx.navigate(paths.homeAddCourse());
      return;
  }
  id satisfies never;
}
