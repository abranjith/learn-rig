import type { GitConsent } from "@learn-rig/runner";
import type { GitInitSetting } from "@learn-rig/store";
import type { Prompter } from "./prompts.js";

/**
 * Git consent (FEAT-005 D3): learn-rig makes a folder a git repository only when the user asks,
 * by the git-init flag, their own `git-init always` setting, or "yes" at a prompt whose default
 * is No. Pure.
 *
 * - `--git-init` → `yes`; `--no-git-init` → `no` (either flag wins over the setting);
 * - else the setting `always` → `yes`;
 * - else (`ask`, the default) → `ask` when the command may prompt, else `no`.
 */
export function resolveGitInit(
  flag: boolean | undefined,
  setting: GitInitSetting,
  canPrompt: boolean,
): GitConsent {
  if (flag !== undefined) {
    return flag ? "yes" : "no";
  }
  if (setting === "always") {
    return "yes";
  }
  return canPrompt ? "ask" : "no";
}

/** The consent question, shared by `rig new` and every op command. */
export function gitConsentQuestion(dir: string): string {
  return `${dir} is not inside a git repository. learn-rig needs one to commit and undo changes. Make the rig its own repository? (tip: \`rig config set git-init always\` to stop asking)`;
}

/** Asks the consent question; the default answer is No. */
export function askGitConsent(prompter: Prompter, dir: string): Promise<boolean> {
  return prompter.confirm(gitConsentQuestion(dir), { default: false });
}

/** What the output says about where the consent came from. */
export function consentSource(flag: boolean | undefined, setting: GitInitSetting): string {
  if (flag === true) {
    return "--git-init";
  }
  return setting === "always" ? "setting git-init=always" : "your answer";
}
