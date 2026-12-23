import type { AgentPlatform } from "../../agent/types.js";

/**
 * The agent's environment is an allowlist (FEAT-003 spec, D5): OS essentials, proxy and
 * certificate settings, and `CLAUDE_CONFIG_DIR` (where the login lives). Everything else is
 * dropped, including the `CLAUDECODE` / `CLAUDE_CODE_*` variables a parent Claude Code session
 * sets (observed 2026-12-11) and API keys.
 */
const COMMON = [
  "PATH",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "CLAUDE_CONFIG_DIR",
];

const WIN32 = [
  "PATHEXT",
  "SystemRoot",
  "SystemDrive",
  "windir",
  "ComSpec",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "ProgramData",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "TEMP",
  "TMP",
];

const POSIX = [
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "LANG",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
];

/** Builds the environment for an agent process from the parent's. Values are copied as is. */
export function buildAgentEnv(
  parentEnv: Readonly<Record<string, string | undefined>>,
  platform: AgentPlatform,
): Record<string, string> {
  const names = [...COMMON, ...(platform === "win32" ? WIN32 : POSIX)];
  const env: Record<string, string> = {};
  if (platform === "win32") {
    // Windows names are case-insensitive (`Path` is `PATH`); keep the first spelling found.
    const allowed = new Set(names.map((name) => name.toLowerCase()));
    const taken = new Set<string>();
    for (const [key, value] of Object.entries(parentEnv)) {
      const folded = key.toLowerCase();
      if (value !== undefined && allowed.has(folded) && !taken.has(folded)) {
        env[key] = value;
        taken.add(folded);
      }
    }
    return env;
  }
  const allowed = new Set(names);
  for (const [key, value] of Object.entries(parentEnv)) {
    if (value !== undefined && (allowed.has(key) || /^LC_[A-Z_]+$/.test(key))) {
      env[key] = value;
    }
  }
  return env;
}

const LOCAL_HOST = "127.0.0.1";

/**
 * Keeps requests to this computer away from the user's proxy, which can't reach the page tool.
 * Existing exceptions stay; a lone `*` already means "no proxy at all".
 */
export function reachLocalServer(
  env: Readonly<Record<string, string>>,
  platform: AgentPlatform,
): Record<string, string> {
  const add = (value: string | undefined): string => {
    const hosts = (value ?? "").split(/[\s,]+/).filter((host) => host !== "");
    return hosts.includes("*") || hosts.includes(LOCAL_HOST)
      ? (value as string)
      : [...(value === undefined || value.trim() === "" ? [] : [value]), LOCAL_HOST].join(",");
  };
  if (platform === "win32") {
    // One variable, whatever its spelling.
    const name = Object.keys(env).find((key) => key.toLowerCase() === "no_proxy") ?? "NO_PROXY";
    return { ...env, [name]: add(env[name]) };
  }
  return {
    ...env,
    NO_PROXY: add(env.NO_PROXY ?? env.no_proxy),
    no_proxy: add(env.no_proxy ?? env.NO_PROXY),
  };
}
