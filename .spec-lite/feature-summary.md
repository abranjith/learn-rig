<!-- Maintained by spec-lite | updated by: implement, fix skills -->

# Feature Summary

> **Current state only.** This document reflects what each feature does *right now*, not what it used to do.
> Maintained by the Implement and Fix skills after every code change that affects feature behavior.
> For change history, use source control (e.g., git).

---

## Developer Tooling

**FEAT-001 — Workspace foundation** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
A pnpm workspace with seven strict-ESM TypeScript packages (`contract`, `runner`, `store`, `ui`, `server`, `web`, `cli`). Tests, type-checks and Vite read sibling packages from source through the `@learn-rig/source` export condition, so no build is needed during development.
- **`pnpm verify`** runs lint (Biome), typecheck, tests (Vitest), repository checks, build and paper-rig validation. CI runs the same steps on Ubuntu (Node 26 and 24) and Windows (Node 26), plus a Playwright smoke job.
- **`pnpm check [--json] [name…]`** enforces the plan's standing rules and exits 0 when clean, 1 on violations, 2 on bad config or usage. The checks are: `dependencies` (package dependency direction; the server may never depend on the runner), `domain-terms` (no subject words in core source), `raw-style` (no palette utilities, hex or color functions outside `packages/ui` themes), `subprocess` (no shell strings) and `personal-paths`. Biome additionally bans `child_process` everywhere, and `lucide-react` or Radix imports from `apps/web`.
- **`rig`** prints `--version` and `--help` and maps errors to exit codes 0/1/2/3 in one place. Its first command is `rig validate` (FEAT-002).
- **`pnpm validate:fixtures`** runs `rig validate --json` on every paper rig in `fixtures/rigs/` and currently reports "3 paper rigs: 3 passed, 0 failed."

---

## Rig Contract

**FEAT-002 — Rig Contract v1, kind registry, paper rigs and `rig validate`** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-002-rig_contract/spec.md)
`@learn-rig/contract` (browser-safe; Node helpers in `@learn-rig/contract/node`) defines, loads and validates a rig: `rig.yaml`, `curriculum.yaml`, `nodes/<id>/L<n>.md`, `nodes/<id>/bridges/<bridge>.md`, `nodes/<id>/practice.yaml`, `nodes/<id>/sources.yaml` and `proposals/<id>.md`.
- **Loading:** `loadRig(reader)` reads through a `RigReader` (in-memory, filesystem with realpath confinement, or a git ref) and returns a typed `Rig` plus diagnostics. Content problems are diagnostics (`severity`, `code`, rig-relative `file`, `field`, `line`), never exceptions. Limits: 1 MiB per file, 20,000 files. An incompatible `contract` range stops loading with `compatibility: incompatible`.
- **Manifest:** contract range, stable `uuid`, license, `citations: required|optional`, declared non-core kinds with semver ranges, learner, levels with word budgets and analogy use, bridges, mentor, boss flavor, phases, ops. The source policy names sources by id only (MCP ids, local ids, web domains); a command, args, env, URL, path or similar key is rejected (`sourcePolicy.forbidden`).
- **Kind registry:** 11 frozen v1 kinds. Block: `prose`, `hunch`, `beat`, `callout`, `compare`, `diagram` (Mermaid), `analogy`, `cheatsheet`. Practice: `choice` (deterministic `gradeChoice`, set equality), `flashcard`, `scenario` (rubric of point-weighted properties). Core kinds (`prose`, `hunch`, `beat`, `choice`) need no declaration. Unknown directives are `kind.unknown` and point to writing a kind proposal.
- **Layer shape:** hunch with a reveal first, then 3–6 uniquely-id'd beats (ids unique per layer, D7), then an optional cheat sheet; analogies must say where they break. Raw HTML and images are rejected.
- **Gates** (pure, fixed order in `validateRig`): manifest, structure (one active overview and boss per track, prerequisites, cycles, aliases, orphan folders, approved change sets), kinds, layer shape, practice (roles fit kinds, follow-ups test a real beat, at least 2 active non-bridge follow-ups per layer, bridge questions test a mapping row, scenarios only on bosses), sources, bridges, citations (required mode: beats, cheat-sheet rows and mapping rows cite a record of the same node), source policy (domain or subdomain match, listed ids), word budgets, links (`node:<id>[/L<n>]`; no paths, https/mailto only), proposals.
- **Identity:** content hashes are computed, not stored (D1): normalized body for layers and overlays, canonical `{kind, payload}` for practice items. With a previous rig, the id-stability gate rejects a changed uuid, removed or un-retired ids, and a changed item that kept its id.
- **`rig validate <path> [--json] [--against <git-ref>]`:** exit 0 when valid (warnings allowed), 2 when invalid. Human output lists `file:line  field  severity  code  message`; `--json` prints a report (`ok`, rig, compatibility, against, counts, diagnostics). `--against` loads the rig at a git ref through the runner's git reader and runs the id-stability gate; outside a repository it exits 3; a rig absent at the ref is noted and skipped. A bare rig id is not resolved yet (exit 2, until FEAT-003).
- **Paper rigs:** `aws-mini` (two levels, `azure` bridge, every block kind), `spanish-mini` (`english` bridge, `pronunciation-drill` proposal) and `swimming-mini` (optional citations, local source only, `practice-log` proposal) all validate with no warnings; the plan §9 negative catalogue is a single test table.

---

## Agent Runs

**FEAT-003 — Agent adapter boundary and Claude Code adapter** *(updated: 2026-12-12 by implement)*
Source spec: [spec.md](features/FEAT-003-agent_adapter/spec.md)
`@learn-rig/runner` runs coding agents through an agent-neutral boundary (`src/agent/`, vendor-free, enforced by a test); Claude Code is the only adapter (`src/adapters/claude-code/`), created with `createClaudeCodeAdapter()` or `createAgentAdapter("claude-code")`.
- **Boundary:** `AgentAdapter` has `preflight()` (cached `AgentInfo`; throws `AgentPreflightError` `agent_missing` / `agent_unsupported`), `run(spec, signal)` (never throws; yields `AgentEvent`s ending in exactly one `done`) and `describe()` (dry-run view: MCP secrets redacted, prompt shown as its size). `AGENT_ERROR_POLICY` marks each of 14 error codes as retryable and/or a precondition. `collectRun()` checks stream rules; `createScriptedAdapter()` is the fake for runner tests.
- **Sandbox profile:** a strict Zod value with only workspace file read/write, read-only local sources, fetch domains, web search and registry MCP servers; it can't express code execution. `validateProfile()` checks absolute normalized paths per platform (no UNC), no workspace/local-source nesting, unique ids. `NO_TOOLS()` is the grade/quiz profile.
- **Claude Code run:** supported range `>=2.1.327 <2.2.0`. Every run uses `--print`, stream-json, `--permission-mode dontAsk`, `--permission-prompts none`, `--restricted`, `--setting-sources ""`, `--strict-mcp-config` with a generated `mcp.json`, `--disable-slash-commands`, `--no-session-persistence`, `--max-budget-usd`, an explicit `--tools` list and permission rules (`Read(./**)`, `Edit(./**)`, `WebFetch(domain:…)`, `mcp__<id>`), with code-running tools always denied. The prompt goes on stdin, skill text and MCP config into a 0700 private run folder outside the workspace (removed afterwards), and the environment is an allowlist. Abort, timeout or an early consumer stop kills the whole process tree.
- **Startup isolation check:** the init event must show the preflight version, `dontAsk`, only profile tools/MCP servers/folders, no skills or slash commands, only built-in plugins; otherwise `isolation_violation` and the run is killed. Results map to `usage_limited` (with `resetsAt`), `budget_exceeded`, `max_turns`, `auth_required`, `structured_output_missing`, `protocol`, `agent_failed`, etc.
- **Tests:** argv snapshots per op on win32 and POSIX; replay of recorded 2.1.327 fixtures (plus synthetic rate-limit and 401 streams); process tests against a fake `claude`. `pnpm test:live` (opt-in, never in CI) checks smoke, write/read/web/MCP confinement, project-level isolation with a positive control, no code execution and budget errors. Project-level and user-level isolation both verified live (`ISOLATION.md`).

---

## Learning Shell

**FEAT-001 — Workspace foundation** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
The shell (`apps/web`, React 19 + Vite 8 + Tailwind v4) renders a placeholder page titled "learn-rig". It is styled only through `@learn-rig/ui` semantic token classes (`bg-surface`, `text-fg`) backed by a placeholder theme that FEAT-014 replaces.
