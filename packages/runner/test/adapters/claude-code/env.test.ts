import { describe, expect, it } from "vitest";
import { buildAgentEnv } from "../../../src/adapters/claude-code/env.js";

/** The variables a parent Claude Code session set on 2026-12-11 (spec TASK-003). */
const PARENT_SESSION = {
  CLAUDECODE: "1",
  CLAUDE_CODE_SESSION_ID: "s",
  CLAUDE_CODE_MESSAGING_SOCKET: "sock",
  CLAUDE_CODE_MESSAGING_TOKEN: "tok",
  CLAUDE_EFFORT: "high",
  CLAUDE_CODE_ENTRYPOINT: "cli",
  ANTHROPIC_API_KEY: "key",
  ANTHROPIC_BASE_URL: "https://x",
  AWS_SECRET_ACCESS_KEY: "secret",
  GITHUB_TOKEN: "gh",
  NODE_OPTIONS: "--require evil.js",
};

describe("buildAgentEnv on POSIX", () => {
  const env = buildAgentEnv(
    {
      ...PARENT_SESSION,
      PATH: "/bin",
      HOME: "/home/user",
      USER: "user",
      LANG: "C.UTF-8",
      LC_ALL: "C",
      LC_CTYPE: "C",
      TMPDIR: "/tmp",
      XDG_CONFIG_HOME: "/cfg",
      HTTPS_PROXY: "http://proxy",
      https_proxy: "http://proxy2",
      NO_PROXY: "localhost",
      NODE_EXTRA_CA_CERTS: "/ca.pem",
      SSL_CERT_FILE: "/cert.pem",
      CLAUDE_CONFIG_DIR: "/cfg/claude",
      UNSET: undefined,
      Path: "/not-path",
      LCX: "no",
    },
    "posix",
  );

  it("drops the parent session's variables, API keys and everything unlisted", () => {
    for (const key of [...Object.keys(PARENT_SESSION), "Path", "LCX", "UNSET"]) {
      expect(env).not.toHaveProperty(key);
    }
  });

  it("keeps the allowlist", () => {
    expect(env).toEqual({
      PATH: "/bin",
      HOME: "/home/user",
      USER: "user",
      LANG: "C.UTF-8",
      LC_ALL: "C",
      LC_CTYPE: "C",
      TMPDIR: "/tmp",
      XDG_CONFIG_HOME: "/cfg",
      HTTPS_PROXY: "http://proxy",
      https_proxy: "http://proxy2",
      NO_PROXY: "localhost",
      NODE_EXTRA_CA_CERTS: "/ca.pem",
      SSL_CERT_FILE: "/cert.pem",
      CLAUDE_CONFIG_DIR: "/cfg/claude",
    });
  });

  it("does not pass Windows variables on POSIX", () => {
    expect(buildAgentEnv({ SystemRoot: "C:\\Windows", APPDATA: "x" }, "posix")).toEqual({});
  });
});

describe("buildAgentEnv on win32", () => {
  it("matches names case-insensitively and keeps the original spelling", () => {
    const env = buildAgentEnv(
      {
        ...PARENT_SESSION,
        Path: "C:\\bin",
        PATHEXT: ".EXE",
        SYSTEMROOT: "C:\\Windows",
        windir: "C:\\Windows",
        ComSpec: "C:\\Windows\\cmd.exe",
        USERPROFILE: "C:\\Users\\user",
        APPDATA: "a",
        LOCALAPPDATA: "l",
        "ProgramFiles(x86)": "p86",
        TEMP: "t",
        TMP: "t",
        claude_config_dir: "c",
        HOME: "/home/user",
        LC_ALL: "C",
      },
      "win32",
    );
    expect(env).toEqual({
      Path: "C:\\bin",
      PATHEXT: ".EXE",
      SYSTEMROOT: "C:\\Windows",
      windir: "C:\\Windows",
      ComSpec: "C:\\Windows\\cmd.exe",
      USERPROFILE: "C:\\Users\\user",
      APPDATA: "a",
      LOCALAPPDATA: "l",
      "ProgramFiles(x86)": "p86",
      TEMP: "t",
      TMP: "t",
      claude_config_dir: "c",
    });
  });

  it("keeps only the first of two spellings", () => {
    expect(buildAgentEnv({ Path: "a", PATH: "b" }, "win32")).toEqual({ Path: "a" });
  });

  it("drops a parent session's variables in any case", () => {
    expect(buildAgentEnv({ claudecode: "1", Claude_Code_Session_Id: "x" }, "win32")).toEqual({});
  });
});
