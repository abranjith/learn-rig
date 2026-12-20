// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  askGitConsent,
  consentSource,
  gitConsentQuestion,
  resolveGitInit,
} from "../src/git-consent.js";
import type { Prompter } from "../src/prompts.js";
import { type GitRig, gitRig, looseRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

/** A terminal user who answers the consent question with `answer`, and records the questions. */
function answering(answer: boolean): Prompter & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    confirm: async (message) => {
      asked.push(message);
      return answer;
    },
    input: async () => "",
    password: async () => "",
    checkbox: async () => [],
  };
}

/** A loose swimming rig with a proposed topic list, so `rig approve` has work to commit. */
function proposed(): GitRig {
  const loose = looseRig("swimming-mini");
  const path = join(loose.rigDir, "curriculum.yaml");
  writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
  return loose;
}

describe("resolveGitInit", () => {
  it.each([
    [true, "ask", false, "yes"],
    [true, "always", true, "yes"],
    [false, "always", true, "no"],
    [false, "ask", true, "no"],
    [undefined, "always", false, "yes"],
    [undefined, "ask", true, "ask"],
    [undefined, "ask", false, "no"],
  ] as const)("flag %s, setting %s, can prompt %s → %s", (flag, setting, canPrompt, expected) => {
    expect(resolveGitInit(flag, setting, canPrompt)).toBe(expected);
  });

  it("asks with default No and names the setting", async () => {
    let defaultAnswer: boolean | undefined;
    const prompter = {
      ...answering(true),
      confirm: async (_message: string, options?: { default?: boolean }) => {
        defaultAnswer = options?.default;
        return false;
      },
    };
    expect(await askGitConsent(prompter, "/r")).toBe(false);
    expect(defaultAnswer).toBe(false);
    expect(gitConsentQuestion("/r")).toContain("rig config set git-init always");
  });

  it("names where the consent came from", () => {
    expect(consentSource(true, "ask")).toBe("--git-init");
    expect(consentSource(undefined, "always")).toBe("setting git-init=always");
    expect(consentSource(undefined, "ask")).toBe("your answer");
  });
});

describe("the git-init setting", { timeout: 30_000 }, () => {
  it("is set, read and cleared with rig config", async () => {
    const homedir = tempDir("learn-rig-home-");
    expect((await rig(["config", "set", "git-init", "always"], { homedir })).code).toBe(0);
    const got = await rig(["config", "get", "git-init"], { homedir });
    expect(got.out.trim()).toBe("always");
    const bad = await rig(["config", "set", "git-init", "sometimes"], { homedir });
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("git-init must be one of: ask, always");
  });
});

describe("git consent on an existing rig outside a repository", { timeout: 60_000 }, () => {
  it("--git-init makes the rig a repository, then the op commits: two commits", async () => {
    const loose = proposed();
    const result = await rig(["approve", loose.rigDir, "--git-init"], { env: loose.env });
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/made .* a git repository \(--git-init\); committed \d+ files/);
    const log = await loose.git("log", "--format=%s");
    expect(log.split("\n")).toHaveLength(2);
    expect(log).toContain("rig git-init: swimming-mini");
    expect(await loose.git("log", "-1", "--format=%B")).toContain("Rig-Op: approve");
  });

  it("reverting the op keeps the git-init commit", async () => {
    const loose = proposed();
    await rig(["approve", loose.rigDir, "--git-init"], { env: loose.env });
    const message = await loose.git("log", "-1", "--format=%B");
    const jobId = /Rig-Job: (\S+)/.exec(message)?.[1] ?? "";
    const reverted = await rig(["revert", jobId, "--rig", loose.rigDir], { env: loose.env });
    expect(reverted.code).toBe(0);
    expect(await loose.git("log", "--format=%s")).toContain("rig git-init: swimming-mini");
    expect(readFileSync(join(loose.rigDir, "curriculum.yaml"), "utf8")).toContain(
      "status: proposed",
    );
  });

  it("the setting `always` consents without a flag", async () => {
    const loose = proposed();
    const homedir = tempDir("learn-rig-home-");
    await rig(["config", "set", "git-init", "always"], { homedir });
    const result = await rig(["approve", loose.rigDir], { env: loose.env, homedir });
    expect(result.code).toBe(0);
    expect(result.out).toContain("(setting git-init=always)");
  });

  it("--no-git-init wins over the setting: exit 3", async () => {
    const loose = proposed();
    const homedir = tempDir("learn-rig-home-");
    await rig(["config", "set", "git-init", "always"], { homedir });
    const result = await rig(["approve", loose.rigDir, "--no-git-init"], {
      env: loose.env,
      homedir,
    });
    expect(result.code).toBe(3);
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(false);
  });

  it("with neither flag nor setting, and no terminal: exit 3 naming the flag and the setting", async () => {
    const loose = proposed();
    const result = await rig(["approve", loose.rigDir], { env: loose.env });
    expect(result.code).toBe(3);
    expect(result.err).toContain("--git-init");
    expect(result.err).toContain("rig config set git-init always");
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(false);
  });

  it.each([false, true])("asks in the shell job terminal with answer %s", async (answer) => {
    const loose = proposed();
    const prompter = answering(answer);
    const result = await rig(["approve", loose.rigDir, "--job-id=01ARZ3NDEKTSV4RRFFQ69G5FAV"], {
      env: { ...loose.env, LEARN_RIG_SHELL_JOB: "1" },
      prompter,
    });
    expect(prompter.asked).toHaveLength(1);
    expect(result.code).toBe(answer ? 0 : 3);
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(answer);
  });

  it("asks at a terminal; yes makes the repository, no leaves the folder alone", async () => {
    const yes = proposed();
    const prompter = answering(true);
    const result = await rig(["approve", yes.rigDir], { env: yes.env, prompter });
    expect(prompter.asked).toHaveLength(1);
    expect(result.code).toBe(0);
    expect(result.out).toContain("(your answer)");

    const no = proposed();
    const refused = await rig(["approve", no.rigDir], { env: no.env, prompter: answering(false) });
    expect(refused.code).toBe(3);
    expect(existsSync(join(no.rigDir, ".git"))).toBe(false);
  });

  it("an invalid rig is refused with exit 2 and no .git", async () => {
    const loose = proposed();
    writeFileSync(join(loose.rigDir, "rig.yaml"), "id: [\n");
    const result = await rig(["approve", loose.rigDir, "--git-init"], { env: loose.env });
    expect(result.code).toBe(2);
    expect(result.err).toContain("not made a git repository");
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(false);
  });

  it("stray files are refused with exit 2; listing them in .gitignore is fine", async () => {
    const loose = proposed();
    writeFileSync(join(loose.rigDir, "notes.txt"), "mine");
    writeFileSync(join(loose.rigDir, "nodes", "exhale-underwater", "draft.tmp"), "x");
    const refused = await rig(["approve", loose.rigDir, "--git-init"], { env: loose.env });
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("notes.txt");
    expect(refused.err).toContain("nodes/exhale-underwater/draft.tmp");
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(false);

    writeFileSync(join(loose.rigDir, ".gitignore"), "notes.txt\n*.tmp\n");
    const ok = await rig(["approve", loose.rigDir, "--git-init"], { env: loose.env });
    expect(ok.code).toBe(0);
  });

  it("--dry-run previews the init and creates nothing", async () => {
    const loose = proposed();
    const result = await rig(["approve", loose.rigDir, "--git-init", "--dry-run"], {
      env: loose.env,
    });
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/would run git init in .* and commit \d+ files/);
    expect(existsSync(join(loose.rigDir, ".git"))).toBe(false);
  });

  it("a rig already in a repository ignores --git-init with a note", async () => {
    const repo = await gitRig("swimming-mini");
    const result = await rig(["approve", repo.rigDir, "--git-init"], { env: repo.env });
    expect(result.code).toBe(0);
    expect(result.out).toContain("is already inside a git repository; --git-init is ignored");
    expect(await repo.git("rev-list", "--count", "HEAD")).toBe("1");
  });
});
