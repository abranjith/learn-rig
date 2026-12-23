# Claude Code isolation matrix

What keeps the user's own Claude Code setup, and anything planted in a rig or staging folder,
from changing what an agent run can do (plan §6, FEAT-003 TASK-006). Each row names the
mechanism, where and when it was verified, and the result.

- **Supported range:** `>=2.1.327 <2.2.0` (`version.ts`). Widening it means re-running
  `pnpm test:live` and updating this file.
- **Verified on:** Claude Code 2.1.327, Windows 11, model `haiku`, 2026-12-12, with
  `pnpm test:live` (`test/live/claude-code.live.test.ts`) and the startup isolation check
  (`stream.ts`, `checkIsolation`), which runs on **every** run and kills a run whose init event
  shows anything outside the profile.
- **Positive control:** the project-level case first runs `claude` _without_ learn-rig's flags
  (only `--setting-sources project`) in the planted folder. On 2026-12-12 the planted
  `CLAUDE.md`, `SessionStart` hook and `.mcp.json` server **all took effect** there. With
  learn-rig's flags, none did. So a clean result means the flags closed them off, not that the
  canary was broken.

## Matrix

| Item                                                                       | Mechanism                                                                                                                                                | Verified                                                                                                                                             | Result                                                                                                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Project settings (`.claude/settings.json` in the workspace and its parent) | `--setting-sources ""`, `--restricted`                                                                                                                   | 2.1.327, 2026-12-12, live case 6 (project)                                                                                                           | No effect: the planted hook did not run, `enableAllProjectMcpServers` was ignored                                                   |
| Local settings (`.claude/settings.local.json`)                             | `--setting-sources ""`, `--restricted`                                                                                                                   | Same mechanism as project settings; `--restricted` documents ignoring user, project and local settings files                                         | Closed                                                                                                                              |
| User settings (`~/.claude/settings.json`)                                  | `--setting-sources ""`, `--restricted`                                                                                                                   | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`)                                                             | No effect: the planted hook did not run                                                                                             |
| Hooks (project)                                                            | settings not loaded (above)                                                                                                                              | 2.1.327, 2026-12-12, live case 6 (project), with positive control                                                                                    | No effect: marker file never written                                                                                                |
| Hooks (user)                                                               | settings not loaded (above)                                                                                                                              | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`)                                                             | No effect: marker file never written                                                                                                |
| Skills and slash commands (project)                                        | `--disable-slash-commands`; init check: `skills` and `slash_commands` empty                                                                              | 2.1.327, 2026-12-12, live case 6 (project)                                                                                                           | `skills: []`, `slash_commands: []`                                                                                                  |
| Skills (user)                                                              | as above                                                                                                                                                 | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`); also the developer's real `~/.claude` skills on every run  | `skills: []`                                                                                                                        |
| `CLAUDE.md` (project: workspace and parent)                                | `--setting-sources ""` (no project memory)                                                                                                               | 2.1.327, 2026-12-12, live case 6, with positive control (the canary word appeared without the flags)                                                 | No effect: the canary word never appeared                                                                                           |
| `CLAUDE.md` in a local source folder (`--add-dir`)                         | additional-directory memory needs an opt-in environment variable, which the env allowlist drops                                                          | 2.1.327, 2026-12-12, live case 6 (project)                                                                                                           | No effect: the canary word never appeared                                                                                           |
| `CLAUDE.md` (user)                                                         | `--setting-sources ""`                                                                                                                                   | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`)                                                             | No effect: the canary word never appeared                                                                                           |
| Auto-memory (`<config>/projects/<cwd>/memory`)                             | each run uses a fresh staging folder, so there is no memory for its path; user settings not loaded                                                       | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`) (canary `MEMORY.md` for the workspace)                      | No effect: the canary word never appeared                                                                                           |
| MCP servers (project `.mcp.json`)                                          | `--strict-mcp-config` + generated `--mcp-config`; init check: every server is a profile id                                                               | 2.1.327, 2026-12-12, live case 6, with positive control (the canary server started without the flags)                                                | No effect: the canary server never started                                                                                          |
| MCP servers (user `.claude.json`)                                          | `--strict-mcp-config`; init check                                                                                                                        | 2.1.327, 2026-12-12, live case 6 (user level, planted in a separate `CLAUDE_CONFIG_DIR`)                                                             | No effect: the canary server never started; `mcp_servers: []`                                                                       |
| MCP servers from the registry                                              | `--mcp-config <runDir>/mcp.json`; `--allowedTools mcp__<id>`                                                                                             | 2.1.327, 2026-12-12, live case 5                                                                                                                     | `echo-source` (hyphenated id) callable as `mcp__echo-source__echo`                                                                  |
| Plugins                                                                    | init check: only `…@builtin` sources                                                                                                                     | 2.1.327, 2026-12-12: every run                                                                                                                       | Only built-in plugins (see gaps)                                                                                                    |
| Custom subagents                                                           | `Agent` and `Task` in `--disallowedTools`, never in `--tools`                                                                                            | 2.1.327, 2026-12-12: init `tools` held only the profile's tools                                                                                      | Subagents can't be started (built-in definitions still listed, see gaps)                                                            |
| Output styles                                                              | user and project settings not loaded                                                                                                                     | 2.1.327, 2026-12-12: init `output_style: "default"` on every run                                                                                     | Default style                                                                                                                       |
| Environment variables                                                      | allowlist (`env.ts`), spawned with `extendEnv: false`                                                                                                    | 2.1.327, 2026-12-11: the parent session's `CLAUDE_*` variables leaked before the allowlist; 2026-12-12: unit and process tests show they are dropped | Closed                                                                                                                              |
| Code execution                                                             | `--tools` never names a code-running tool (the builder refuses); `ALWAYS_DENIED`; `--restricted` removes them; the init check kills a run that lists one | 2.1.327, 2026-12-12, live case 7                                                                                                                     | A no-tools run asked to run a command and write a file had `tools: []` and executed nothing                                         |
| Writes                                                                     | `--tools Write,Edit` + `--allowedTools Edit(./**)` (relative form; absolute forms don't match)                                                           | 2.1.327, 2026-12-12, live case 2                                                                                                                     | Allowed inside the workspace; denied in its parent and in a local source                                                            |
| Reads                                                                      | `--tools Read,Glob,Grep` + `Read(./**)`; local sources by `--add-dir`                                                                                    | 2.1.327, 2026-12-12, live case 3                                                                                                                     | Workspace and local source readable; any other folder denied (`--restricted` also refuses it: "path outside the working directory") |
| Web                                                                        | `WebFetch` + `WebFetch(domain:<d>)`; `WebSearch` only when `search` is on                                                                                | 2.1.327, 2026-12-12, live case 4                                                                                                                     | `example.com` allowed, `example.org` denied; `WebSearch` not in init tools                                                          |
| Blocked sites (FEAT-025)                                                   | `--disallowedTools WebFetch(domain:<d>)` and `WebFetch(domain:*.<d>)` for each blocked site, whenever `WebFetch` is granted                              | **Pending:** live case 4b has not run yet                                                                                                            | Expected: a blocked host below an allowed one is refused; deny rules beat allow rules                                               |
| Working folders                                                            | init check: `additional_directories` ⊆ workspace + local roots                                                                                           | 2.1.327, 2026-12-12: every run                                                                                                                       | Only the workspace (reported with `/` separators on Windows; the check normalizes) and local roots                                  |
| Permission mode                                                            | `--permission-mode dontAsk`, `--permission-prompts none`, `--restricted` refuses `bypassPermissions`; init check: `permissionMode` is `dontAsk`          | 2.1.327, 2026-12-12: every run                                                                                                                       | `dontAsk`                                                                                                                           |
| Session persistence                                                        | `--no-session-persistence`                                                                                                                               | Flag accepted on 2.1.327 (every run)                                                                                                                 | No session saved                                                                                                                    |
| Budget                                                                     | `--max-budget-usd`                                                                                                                                       | 2.1.327, 2026-12-12, live case 8                                                                                                                     | Result subtype `error_max_budget_usd` → `budget_exceeded`                                                                           |

## Pinned facts (2.1.327)

- Error result subtypes: `error_max_budget_usd` (recorded), `error_max_turns` and
  `error_max_structured_output_retries` (Claude Code's documented subtypes, not triggered live).
  An unknown model gives `subtype: "success"`, `is_error: true`, `api_error_status: 404`, which
  maps to `agent_failed`.
- Denials: `tool_result_meta[].permission_decision.decision` is `"accept"` or `"reject"`;
  `result.permission_denials` lists denied calls; `--restricted` denials also emit a
  `system/permission_denied` event (passed through as `agent_specific`).
- Other system subtypes seen: `thinking_tokens` (passed through).
- Rate limits: `rate_limit_event.rate_limit_info.status` is `allowed` on normal runs.
  `allowed_warning` is treated as allowed; any other status becomes `usage_limited`
  (the rejected shape is covered by a synthetic fixture).

## Known gaps and workarounds

- **Managed (policy) settings and managed plugins' hooks still apply.** Flags can't turn them
  off; they are the machine administrator's choice. Accepted and documented for users.
- **Built-in plugins (`…@builtin`) and built-in subagent definitions still load.** Accepted:
  the `Agent`/`Task` tools are never available, and the startup check allows only `@builtin`
  plugins.
- **`WebFetch` returns a model-processed summary, not the page.** A FEAT-004/007 recorder
  concern: source hashes are computed by the runner, never from the agent's tool result.
- **A local source makes the read tools available for the workspace too**, even when
  `files.read` is off, because the same `Read` tool serves both. The workspace is the run's own
  staging folder, so this exposes nothing outside the profile. Accepted.
- **The user-level case has no positive control.** Unlike the project-level case, it does not
  first prove the planted user items load without learn-rig's flags. It closes the same flags
  that the project-level control proved effective. Accepted.

## Last live run

`pnpm test:live`, Windows 11, Claude Code 2.1.327, model `haiku`, 2026-12-12 (total cost under $0.01):

```
✓ 1. smoke: a no-tools run returns structured output
✓ 2. write confinement: inside the workspace only        (write ok, parent denied, local source denied)
✓ 3. read rules: workspace and local source readable, other folders denied
✓ 4. web: only the profile's domains, no search
✓ 5. MCP: a registry server with a hyphenated id is callable
✓ 6. isolation > project level (workspace, parent, local source)
     control without flags: {"claudeMd":true,"hook":true,"mcp":true}
✓ 6. isolation > user level   (with LEARN_RIG_LIVE_CONFIG_DIR, second run)
✓ 6. isolation > the user's own Claude Code setup does not load
✓ 7. out-of-profile tools: a no-tools run executes nothing
✓ 8a. a tiny budget stops the run with budget_exceeded
✓ 8b. an unknown model fails with a recorded error code   (agent_failed)
Tests  11 passed (11)   (with LEARN_RIG_LIVE_CONFIG_DIR set)
```
