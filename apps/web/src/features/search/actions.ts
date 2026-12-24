import type { SettingsPatch } from "@learn-rig/contract";
import { TOAST_HOTKEY } from "@learn-rig/ui";
import { searchCopy } from "../../copy/search.js";
import * as paths from "../../routes/paths.js";
import type { ActionId } from "./registry.js";

export interface ToastRequest {
  readonly message: string;
  readonly action?: { readonly label: string; readonly onClick: () => void };
  /** Read out after the message: how to reach the action by keyboard. */
  readonly actionHint?: string;
}

export interface ActionContext {
  /** Saves a settings change; settles once the server has answered. */
  readonly patchSettings: (patch: SettingsPatch) => Promise<unknown>;
  readonly navigate: (to: string) => void;
  readonly showToast: (toast: ToastRequest) => void;
  /** The settings as they are before the action runs, for Undo. */
  readonly settings: {
    readonly theme: string;
    readonly calmMode: boolean;
    readonly lessonMode: "scroll" | "step";
  };
}

function settingFailed(ctx: ActionContext) {
  ctx.showToast({ message: searchCopy.settingFailed });
}

/** Saves a setting that shows itself at once (the theme), with a message only if it fails. */
function save(ctx: ActionContext, patch: SettingsPatch) {
  void ctx.patchSettings(patch).catch(() => settingFailed(ctx));
}

/**
 * Saves a setting and, once the server has it, shows a toast whose Undo saves the previous value.
 * A failed save, or a failed Undo, shows that nothing changed instead.
 */
function saveWithUndo(
  ctx: ActionContext,
  patch: SettingsPatch,
  previous: SettingsPatch,
  message: string,
) {
  const failed = () => settingFailed(ctx);
  void ctx.patchSettings(patch).then(
    () =>
      ctx.showToast({
        message,
        action: {
          label: searchCopy.undo,
          onClick: () => void ctx.patchSettings(previous).catch(failed),
        },
        actionHint: searchCopy.undoHint(TOAST_HOTKEY),
      }),
    failed,
  );
}

function setLessonMode(lessonMode: "scroll" | "step", ctx: ActionContext) {
  saveWithUndo(
    ctx,
    { lessonMode },
    { lessonMode: ctx.settings.lessonMode },
    lessonMode === "step" ? searchCopy.stepsOneAtATime : searchCopy.stepsAllAtOnce,
  );
}

function setGame(calmMode: boolean, ctx: ActionContext) {
  saveWithUndo(
    ctx,
    { calmMode },
    { calmMode: ctx.settings.calmMode },
    calmMode ? searchCopy.gameOff : searchCopy.gameOn,
  );
}

/**
 * Runs one allowlisted search action. This switch is the only place a registry action runs; it
 * has no default branch, so a new ActionId fails to type-check until it is handled here.
 */
export function runAction(id: ActionId, ctx: ActionContext): void {
  switch (id) {
    case "theme-paper":
      save(ctx, { theme: "light" });
      return;
    case "theme-graphite":
      save(ctx, { theme: "dark" });
      return;
    case "theme-system":
      save(ctx, { theme: "system" });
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
    case "course-create":
      ctx.navigate(paths.createCourse());
      return;
    case "course-add":
      ctx.navigate(paths.homeAddCourse());
      return;
  }
  id satisfies never;
}
