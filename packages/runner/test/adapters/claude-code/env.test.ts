import { describe, expect, it } from "vitest";
import { buildAgentEnv, reachLocalServer } from "../../../src/adapters/claude-code/env.js";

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

describe("reachLocalServer", () => {
  it.each<[string, Record<string, string>, Record<string, string>]>([
    ["unset", {}, { NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" }],
    ["upper case", { NO_PROXY: "a.example" }, both("a.example,127.0.0.1")],
    ["lower case", { no_proxy: "a.example, b.example" }, both("a.example, b.example,127.0.0.1")],
    [
      "both, with their own values",
      { NO_PROXY: "a.example", no_proxy: "b.example" },
      { NO_PROXY: "a.example,127.0.0.1", no_proxy: "b.example,127.0.0.1" },
    ],
    ["already there", { NO_PROXY: "127.0.0.1,a.example" }, both("127.0.0.1,a.example")],
    ["everything", { NO_PROXY: "*" }, both("*")],
    ["empty", { NO_PROXY: "" }, both("127.0.0.1")],
  ])("POSIX, %s", (_name, env, expected) => {
    expect(reachLocalServer({ PATH: "/bin", ...env }, "posix")).toEqual({
      PATH: "/bin",
      ...expected,
    });
  });

  it("win32 changes the one variable there is, in its own spelling", () => {
    expect(reachLocalServer({ No_Proxy: "a.example" }, "win32")).toEqual({
      No_Proxy: "a.example,127.0.0.1",
    });
    expect(reachLocalServer({}, "win32")).toEqual({ NO_PROXY: "127.0.0.1" });
  });
});

function both(value: string): Record<string, string> {
  return { NO_PROXY: value, no_proxy: value };
}
