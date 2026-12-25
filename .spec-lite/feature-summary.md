<!-- Maintained by spec-lite | updated by: implement, fix skills -->

# Feature Summary

> **Current state only.** This document reflects what each feature does *right now*, not what it used to do.
> Maintained by the Implement and Fix skills after every code change that affects feature behavior.
> For change history, use source control (e.g., git).

---

## Developer Tooling

**FEAT-021 — Embedded skills library** *(updated: 2026-12-19 by implement)*
Source spec: [spec.md](features/FEAT-021-skills_library/spec.md)
The project catalogue supplies learn-rig-design, learn-rig-voice and a pinned visual-explainer to Claude Code, Codex and Pi. A fresh install syncs managed copies. Use `pnpm skills:sync` after edits, `pnpm skills:update visual-explainer <commit>` to replace the snapshot and `pnpm check skills` to detect drift. The first shell visual, Home's How it works walkthrough, is rendered with the pinned visual-explainer by `pnpm visuals:render` (FEAT-017).

**FEAT-001 — Workspace foundation** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
A pnpm workspace with seven strict-ESM TypeScript packages (`contract`, `runner`, `store`, `ui`, `server`, `web`, `cli`). Tests, type-checks and Vite read sibling packages from source through the `@learn-rig/source` export condition, so no build is needed during development.
- **`pnpm verify`** runs lint (Biome), typecheck, tests (Vitest), repository checks, build and paper-rig validation. CI runs the same steps on Ubuntu (Node 26 and 24) and Windows (Node 26), plus a Playwright smoke job.
- **`pnpm check [--json] [name…]`** enforces the plan's standing rules and exits 0 when clean, 1 on violations, 2 on bad config or usage. The checks are: `dependencies` (package dependency direction; the server may never depend on the runner), `domain-terms` (no subject words in core source), `raw-style` (no palette utilities, hex or color functions outside `packages/ui` themes), `subprocess` (no shell strings), `personal-paths` and `skills`. Biome additionally bans `child_process` everywhere, and `lucide-react` or Radix imports from `apps/web`.
- **`rig`** prints `--version` and `--help` and maps errors to exit codes 0/1/2/3 in one place. Its first command is `rig validate` (FEAT-002).
- **`pnpm validate:fixtures`** runs `rig validate --json` on every paper rig in `fixtures/rigs/` and currently reports "3 paper rigs: 3 passed, 0 failed."

---

## Rig Contract

**FEAT-002 — Rig Contract v1, kind registry, paper rigs and `rig validate`** *(updated: 2026-12-18 by implement)*
Source spec: [spec.md](features/FEAT-002-rig_contract/spec.md)
`@learn-rig/contract` (browser-safe; Node helpers in `@learn-rig/contract/node`) defines, loads and validates a rig: `rig.yaml`, `curriculum.yaml`, `nodes/<id>/L<n>.md`, `nodes/<id>/bridges/<bridge>.md`, `nodes/<id>/practice.yaml`, `nodes/<id>/sources.yaml` and `proposals/<id>.md`.
- **Loading:** `loadRig(reader)` reads through a `RigReader` (in-memory, filesystem with realpath confinement, or a git ref) and returns a typed `Rig` plus diagnostics. Content problems are diagnostics (`severity`, `code`, rig-relative `file`, `field`, `line`), never exceptions. Limits: 1 MiB per file, 20,000 files. An incompatible `contract` range stops loading with `compatibility: incompatible`.
- **Contract version 1.4.0** (FEAT-030) adds `add-track` and `add-phase` changes, `sources`, `sites` and `leftOut` to `pendingChangeSet`. Version 1.3 (FEAT-024) added `planned` sources (at most 12) and site `requests` in `nodes/<id>/sources.yaml`, and an optional `research.yaml` at the course root. A course that uses them needs a range that excludes versions below 1.3.0. Version 1.2 supports optional scenario calibration files (FEAT-012). Version 1.1 added the optional manifest field `startPages` for up to 20 unique plain https URLs, with no fragment, credentials or port. Each host must be one of the policy's web domains (`startPage.domain`). A rig that sets the field must declare a range without 1.0.x (`manifest.contract.feature`).
- **Manifest:** contract range, stable `uuid`, license, `citations: required|optional`, declared non-core kinds with semver ranges, learner, levels with word budgets and analogy use, bridges, mentor, boss flavor, phases, ops. The source policy names sources by id only (MCP ids, local ids, web domains); a command, args, env, URL, path or similar key is rejected (`sourcePolicy.forbidden`).
- **Kind registry:** 11 frozen v1 kinds. Block: `prose`, `hunch`, `beat`, `callout`, `compare`, `diagram` (Mermaid), `analogy`, `cheatsheet`. Practice: `choice` (deterministic `gradeChoice`, set equality), `flashcard`, `scenario` (rubric of point-weighted properties). Core kinds (`prose`, `hunch`, `beat`, `choice`) need no declaration. Unknown directives are `kind.unknown` and point to writing a kind proposal.
- **Layer shape:** hunch with a reveal first, then 3–6 uniquely-id'd beats (ids unique per layer, D7), then an optional cheat sheet; analogies must say where they break. Raw HTML and images are rejected.
- **Gates** (pure, fixed order in `validateRig`): manifest, structure (one active overview and boss per track, prerequisites, cycles, aliases, orphan folders, approved change sets), kinds, layer shape, practice (roles fit kinds, follow-ups test a real beat, at least 2 active non-bridge follow-ups per layer, bridge questions test a mapping row, scenarios only on bosses), sources, bridges, citations (required mode: beats, cheat-sheet rows and mapping rows cite a record of the same node), source policy (domain or subdomain match, listed ids), word budgets, links (`node:<id>[/L<n>]`; no paths, https/mailto only), proposals.
- **Identity.** Each former item id can belong to only one item and cannot match any active or retired item id in the rig. The same rule applies separately to nodes. Validation reports `id.alias.conflict` at the offending `formerly` entry even without `--against`. Content hashes use the normalized body for layers and overlays and canonical `{kind, payload}` for practice items. With a previous rig, the id-stability gate rejects a changed uuid, removed or un-retired ids, and a changed item that kept its id.
- **`rig validate <rig> [--json] [--against <git-ref>]`:** exit 0 when valid (warnings allowed), 2 when invalid. Human output lists `file:line  field  severity  code  message`; `--json` prints a report (`ok`, rig, compatibility, against, counts, diagnostics). `--against` loads the rig at a git ref through the runner's git reader and runs the id-stability gate; outside a repository it exits 3; a rig absent at the ref is noted and skipped. `<rig>` is a folder path or a rig id in the library.
- **Change sets and outline (FEAT-005):** `applyChangeSet(curriculumText, changes)` applies add, retire, rename (nodes only, with `formerly`), move, reorder and requires in order, on the YAML document. A change may refer to ids added earlier in the same set, and `add`/`move` without `after` go before the boss. `curriculumOutline` and `describeChange` print a topic list and a change set for the CLI and, later, the shell.
- **Paper rigs:** `aws-mini` (two levels, `azure` bridge, every block kind, one starting page, `contract: ^1.1.0`), `spanish-mini` (`english` bridge, `pronunciation-drill` proposal) and `swimming-mini` (optional citations, local source only, `practice-log` proposal) all validate with no warnings; the plan §9 negative catalogue is a single test table.

---

## Agent Runs

**FEAT-023 — Safe open-web access** *(updated: 2026-12-23 by implement; the live isolation test has not run yet, deferred to the end of all features)*
Source spec: [spec.md](features/FEAT-023-safe_open_web_access/spec.md)
- Every web read of the runner (sources, `rig refresh`, starting pages) refuses private, local and reserved addresses and local names, also after a redirect, with the reason `private_address`. Proxy environment variables are not used.
- An op may ask for the open web (`openWeb`), but only `new`, `revise` and `research`, and never together with local, MCP or web sources. `new` with research and `research` ask for it (FEAT-024), and so does `revise` on a proposed plan without private sources (FEAT-025).
- An open-web attempt gets learn-rig's own `read_page` tool (at most 20,000 characters per page) and web search; the agent's own web tool is denied. The job log records every host contacted or refused as `web_page`.

**FEAT-003 — Agent adapter boundary and Claude Code adapter** *(updated: 2026-12-12 by implement)*
Source spec: [spec.md](features/FEAT-003-agent_adapter/spec.md)
`@learn-rig/runner` runs coding agents through an agent-neutral boundary (`src/agent/`, vendor-free, enforced by a test); Claude Code is the only adapter (`src/adapters/claude-code/`), created with `createClaudeCodeAdapter()` or `createAgentAdapter("claude-code")`.
- **Boundary:** `AgentAdapter` has `preflight()` (cached `AgentInfo`; throws `AgentPreflightError` `agent_missing` / `agent_unsupported`), `run(spec, signal)` (never throws; yields `AgentEvent`s ending in exactly one `done`) and `describe()` (dry-run view: MCP secrets redacted, prompt shown as its size). `AGENT_ERROR_POLICY` marks each of 14 error codes as retryable and/or a precondition. `collectRun()` checks stream rules; `createScriptedAdapter()` is the fake for runner tests.
- **Sandbox profile:** a strict Zod value with only workspace file read/write, read-only local sources, fetch domains, web search and registry MCP servers; it can't express code execution. `validateProfile()` checks absolute normalized paths per platform (no UNC), no workspace/local-source nesting, unique ids. `NO_TOOLS()` is the grade/quiz profile.
- **Claude Code run:** supported range `>=2.1.327 <2.2.0`. Every run uses `--print`, stream-json, `--permission-mode dontAsk`, `--permission-prompts none`, `--restricted`, `--setting-sources ""`, `--strict-mcp-config` with a generated `mcp.json`, `--disable-slash-commands`, `--no-session-persistence`, `--max-budget-usd`, an explicit `--tools` list and permission rules (`Read(./**)`, `Edit(./**)`, `WebFetch(domain:…)`, `mcp__<id>`), with code-running tools always denied. The prompt goes on stdin, skill text and MCP config into a 0700 private run folder outside the workspace (removed afterwards), and the environment is an allowlist. Abort, timeout or an early consumer stop kills the whole process tree.
- **Startup isolation check:** the init event must show the preflight version, `dontAsk`, only profile tools/MCP servers/folders, no skills or slash commands, only built-in plugins; otherwise `isolation_violation` and the run is killed. Results map to `usage_limited` (with `resetsAt`), `budget_exceeded`, `max_turns`, `auth_required`, `structured_output_missing`, `protocol`, `agent_failed`, etc.
- **Tests:** argv snapshots per op on win32 and POSIX; replay of recorded 2.1.327 fixtures (plus synthetic rate-limit and 401 streams); process tests against a fake `claude`. `pnpm test:live` (opt-in, never in CI) checks smoke, write/read/web/MCP confinement, project-level isolation with a positive control, no code execution and budget errors. Project-level and user-level isolation both verified live (`ISOLATION.md`).

---

## Op Pipeline

**FEAT-021 — Embedded skills library** *(updated: 2026-12-19 by implement)*
Source spec: [spec.md](features/FEAT-021-skills_library/spec.md)
The new, revise, author, quiz, assess, refresh and grade ops include the learner voice rules in their 1.1.0 instructions. The skills check compares those blocks to the source while runner agents stay isolated from project and personal skills.

**FEAT-004 — Runner op pipeline** *(updated: 2026-12-12 by implement)*
Source spec: [spec.md](features/FEAT-004-runner_op_pipeline/spec.md)
Every op runs through one pipeline in `@learn-rig/runner` (`runJob` / `dryRunJob`); the CLI wires it up in `apps/cli/src/op-command.ts`.
- **Home and config (`@learn-rig/store`):** the learn-rig home is `LEARN_RIG_HOME`, else `<os home>/learn-rig`, created on first use with `config.json` (0600 on POSIX), `rigs/`, `jobs/`, `locks/`. `rig config get|set` holds `library` and `agent`. `rig sources add|list|remove` keeps the **source registry**: local folders, MCP servers (stdio or http; env and header values redacted in every listing, dry run and log) and their read tools. Rig arguments resolve as a path, else a rig id in the library.
- **Preflight (all problems listed at once):** bad args or a HEAD rig with errors → exit 2. These exit 3: no repository, git < 2.30, detached HEAD, an operation in progress, no identity, an ignored or dirty rig folder, no commits, an incompatible rig, an unapproved curriculum (ops that need it), source ids missing from the registry, and the agent missing or unsupported. `revert` is exempt from the valid-HEAD check.
- **Rigs outside a repository (FEAT-005):** a rig becomes a git repository only on request. Every op takes `--git-init` / `--no-git-init`, and the `git-init` setting (`ask` by default, or `always`) decides when neither flag is given. `--git-init` runs `git init` plus one initial commit of the rig's files. It refuses stray non-rig files, listing them (exit 2); with no git identity it is exit 3. Ops that create a rig (`createsRig`) run on an unborn branch, and `--dry-run` previews the files the commit would hold.
- **Per job:** a ULID job id; a per-rig lock (stale locks broken by pid/host); a JSONL job log in `<home>/jobs/` (`job_start`, task events, agent events, `gate_result`, `ids_assigned`, `source.*`, `commit`, `job_end`); bounded concurrency (default 2, max 8; flag → rig `ops.<op>` → default); a budget of $1 per task shared by its attempts.
- **Per task:** the staging folder sits outside any repository and is removed afterwards. The agent runs with a sandbox profile built from the op's capabilities, the rig's source policy and the user's registry. Then:
  - output collection and write-scope checks (only the task's node folders, `rig.yaml`, `curriculum.yaml` and `proposals/*.md`);
  - **id assignment** for new and colliding ids, with references following renames;
  - the **source recorder** (observed reads → Source Records with a normalized content hash; local folders, https web with redirect checks, and MCP read-only tools only). A web page with under 200 characters of text after extraction (typically one built by JavaScript) is refused as `too_little_text`, which reaches the agent as `source.unreadable`;
  - when the rig sets `startPages`, every agent op stages `start-pages.md` (start reading here; cite only what you read);
  - the contract gates (id stability against HEAD, citations against the recorded sources), up to 3 attempts with the gate errors fed back.
- **Commit:** one commit per task. It is made under a repository lock, is limited to the rig's own paths, and runs the user's hooks and signing. Trailers: `Rig-Op`, `Rig-Op-Version`, `Rig-Job`, `Rig-Scope`; agent ops also add `Rig-Agent`, `Rig-Agent-Version` and `Rig-Model` (`agent-default` when none was chosen). A failed task leaves the rig byte-identical. This works in all three rig locations: a parent repository, the rig's own repository and the library.
- **Stops:** `usage_limited` stops the job: no new task starts, running tasks are aborted, and the message gives the reset time (exit 1; committed tasks are kept). `auth_required` → exit 3. `isolation_violation` → exit 1. Ctrl-C cancels: no commit is made after the abort.
- **`--dry-run`** prints the settings, agent, gates and per-task staging/invocation (secrets redacted) without a lock, log or staging; `--json` prints the job result.
- **`rig review <rig> [--track|--node] [--level L] [--no-bridges]`:** marks the draft layers and overlays in scope `reviewed` in one commit. Only the front-matter text changes, so content hashes and learner flags are kept. An unknown track or node → exit 2; nothing to review → exit 0 with a message.
- **`rig revert <job-id> [--rig <rig>]`** (whole builds and revisions: FEAT-026)**:** one restoring commit (`Rig-Op: revert`, `Rig-Reverts`, `Rig-Scope: job:<id>`). Each touched file is restored byte for byte to its state before the job's first commit, or deleted if the job added it. The rig is found from the job log (uuid checked), else from `--rig`. It refuses in these cases:
  - not on this branch, or no log and no `--rig` → exit 2;
  - already reverted, later commits to the same files, or a file that was not UTF-8 text before the job → exit 3.

  - undoing the job that made the course while files of later jobs remain → exit 3 (undo from the newest job first).

  Jobs already undone, and the commits that undid them, don't count as later changes. The id-stability gate is off; the other gates still run. Reverting the job that created a rig leaves the folder empty in git.

---

## Rig Designer

**FEAT-030 — Updates through a plan** *(updated: 2026-12-24 by fix)*
Source spec: [spec.md](features/FEAT-030-updates_through_a_plan/spec.md)
- **An approved course changes only on approval.** `rig revise <rig> "<note>"` writes an update into `pendingChangeSet`: new chapters and topics, removals, moves, renames, new parts, sources, sites and left-out topics. `--deepen <chapter>… [--to <depth>]` plans deeper lessons without an outline agent. It is one parent job: raise the contract range once, write the changes, find sources (`research --pending`), then match private notes. `rig revert <parent>` undoes them together. When some sources are missing the update is kept and the exit code is 1.
- **Privacy:** the app passes revision notes in a private file deleted after reading. Task arguments and logs omit the note. An open-web run on a course with private sources gets only the names the learner agreed to for that run. The CLI asks with a checkbox list, or exits 3 without a terminal and names `--share-names <digest>`; `--keep-private <id>` holds names back. The op checks the digest itself. The notes run has no web, and nothing it finds goes into an open-web run.
- **Approval** (`rig approve`, `rig build --approve`) applies the whole update in one commit or changes nothing. A topic without a source (exit 3) or a page that doesn't open (exit 1) blocks it. `rig plan edit` can take a new topic or chapter out of the update, add or remove its pages, block its sites, or drop it with `--discard-changes`.
- **What needs a plan:** new lessons at a depth that no part covers. The API answers `409 needs_plan`, `409 needs_preview` for a rewrite without a preview, and `409 names_changed` for an outdated agreement.
- **Refresh** lists what it would rewrite and asks. Without a terminal it exits 3 when there is something to rewrite, unless `--yes` or `--expect <digest>` is given.
- **Site requests** from lessons can be answered with a plan edit; the lesson that asked can then be rewritten.
- **App:** the plan page shows **Changes to your course** above **Your current course**, with Remove, Approve and build, Approve only, Discard changes and Find sources again. Ask for changes and Go deeper (from a lesson or Course tools) show the names to share. A source check shows its result and the button that rewrites exactly that list. **Site requests** are answered on the plan page.
- **API:** `GET /api/rigs/:rig/plan` also returns `update`, `openWeb` and `siteRequests`; `POST /api/rigs/:rig/open-web-names` returns the names one request would use.

**FEAT-025 — Plan edits and approval** *(updated: 2026-12-24 by fix)*
Source spec: [spec.md](features/FEAT-025-plan_edits_and_approval/spec.md)
- **`rig plan edit <rig> <changes…>`** (op `plan-edit`, no agent): removes topics or chapters with their planned sources, orders topics, chapters and parts, drops a chapter's depth, removes a part, blocks or allows a site, adds or removes a page. All changes are one commit, in the given order, or none is made. An added page is opened first. What lessons already use can't be removed. The pure rules live in the contract (`src/plan/`), shared by the CLI and the server.
- **`rig approve`** refuses (exit 3) a researched plan with a topic that has no source, opens every planned page, and adds the plan's sites to the source policy in the same commit. A page that doesn't open blocks approval (exit 1). On an approved course it applies the pending change set and the sites that wait.
- **`rig revise`** on a private draft works offline. Use Find sources or run `rig research` separately to choose names to share. On a public draft it has open web access, may name topics to research, and then finds sources for those and for new topics in jobs of its own. When only some are found, the outline stays and the exit code is 1. `--no-research` keeps the older behavior. Private sources stay out of every open-web run.
- **Server:** the job API accepts `plan-edit` and answers `409 plan_edit_refused`, with a code per problem, before starting a job that can't apply.

**FEAT-024 — Researched plan** *(updated: 2026-12-23 by implement; trial with real agents passed on three subjects)*
Source spec: [spec.md](features/FEAT-024-researched_plan/spec.md)
- **`rig new` researches first.** Without any source it runs three kinds of job under one parent job: the outline (`new`, with open web access), then `research` (one task and one commit per chapter), then a notes pass when the learner gave local folders or MCP sources. `--avoid <site>` names sites research must not use. `--no-research` keeps the older behavior. With research, `--search`/`--no-search` change nothing and the command says so. A failed later job keeps the outline and names the command to continue.
- **`rig research <rig> [--track <id>…]`** finds two to four pages for each lesson topic that has fewer than two counted sources, also in an existing course. Nothing to do → exit 0. It raises the course's contract range to `^1.3.0` when needed. `--track` researches a chapter again; its old web pages are replaced only where a new counted page was found.
- **Checks:** learn-rig opens every proposed page itself. It refuses pages that are unreadable, end at a site's home page, sit on an avoided site, or that the agent never opened. A page under 1,500 characters is kept as thin and not counted. A short topic goes back to the agent on attempts 1 and 2 and is saved with a warning at the end. Topics that passed are kept when the budget, a usage limit or an agent error ends the run.
- **Privacy:** the app passes revision notes in a private file deleted after reading. Task arguments and logs omit the note. An open-web run never gets the learner's local folders, MCP sources, or the ids, titles and reasons of private planned sources. The notes pass gets those sources and has no web access. Its log leaves out what the agent wrote and every tool argument.
- **`rig plan <rig> [--json]`** prints the chapters, topics, planned sources, sites and open questions.
- **Budget:** $3 per chapter (`RESEARCH_BUDGET_USD`), set from the trial, where a chapter cost $0.85 to $1.60.

**FEAT-005 — `rig new` (Rig Designer), `rig revise`, `rig approve`, `rig bridge add`** *(updated: 2026-12-23 by implement)*
Source spec: [spec.md](features/FEAT-005-rig_designer/spec.md)
- **`rig new <id> [--in <dir>]`** (what follows is `--no-research`; the default flow is FEAT-024): an interview, from flags or prompts at a terminal. It asks for the topic, goal, prior knowledge, time, "compare with", license, sources and starting pages. The flags are `--web`, `--search`/`--no-search`, `--local <id>=<dir>`, `--mcp <id>` and `--url`. The folder and git checks run before the first question. New local folders and MCP servers are added to the registry only after confirmation (`--yes` without a terminal). The `new` op's agent (the Designer) completes `rig.yaml` and writes a **proposed** `curriculum.yaml`, plus kind proposals when needed. The runner sets its own fields over the agent's after every attempt: contract range, uuid, id, license, citations, learner answers, bridges, source policy, `startPages` and ops. It then normalizes the curriculum (status `proposed`, no history). The Designer gates require each track to start with an overview and end with a boss, every concept to have a summary, word budgets that grow with depth, and an L0 `author` phase first. A rig that is its own repository also gets a README, LICENSE and `.gitignore`. The output is the outline, levels, mentor, proposals and the Designer's notes (suggested web domains and questions). A failed run removes the folder it created. Default budget: $3.
- **`--url <https-url>`** (repeatable): the fragment is removed, and anything other than plain https is exit 2. The page's host is added to the web domains exactly, unless a given domain already covers it, and the output lists the domains added this way. Each page is read with the runner's own web reader before the job. Without a terminal, an unreadable page is exit 2; at a terminal, the user may drop it. A starting page is a place to start reading, never a source record. The rig then declares `contract: ^1.1.0`.
- **`rig revise <rig> "<note>"`** (research on a proposed plan is FEAT-025): on a proposed topic list, the Designer rewrites it. HEAD's owned fields are kept, and accepted or rejected proposals are locked (`designer.proposal.locked`). On an approved list, the Designer writes only a change set (the whole update flow is FEAT-030). The change set must apply, and the result must validate: a retirement that strands a `requires` is an error. It is committed as the curriculum's `pendingChangeSet`, which replaces any earlier one and keeps the sources of topics still in it. The output is a diff (proposed) or the change list (approved). On a proposed list, saved sources follow a renamed topic, a removed topic's sources are deleted and named, and new topics without sources are counted with a pointer to `rig research`. A rename to an id that belonged to another topic is refused.
- **`rig approve <rig>`** (source and site checks are FEAT-025): marks a proposed list `approved`, or applies the pending change set, in one commit. Pending kind proposals are listed; nothing to approve → exit 0 with a message.
- **`rig bridge add <rig> <bridge-id> --label <text> [--familiar <text>]`:** declares a bridge in `rig.yaml` (one commit). It works before curriculum approval and queues bridge-only author phases for levels that already have lessons.
- **Live checks:** `pnpm test:live` includes `new` → `approve` and approved `revise` → `approve` with the real agent (opt-in, never in CI).

---

## Rig Authoring

**FEAT-027 — Live build status** *(updated: 2026-12-23 by implement; not yet run with a real agent)*
Source spec: [spec.md](features/FEAT-027-live_build_status/spec.md)
In a terminal, `rig build` keeps one line below its output with what it is doing now, such as `subnets-and-routing/L0: reading docs.aws.amazon.com`. It is rewritten in place, cleared before other output, and absent without a terminal, with `--json` and in tasks of the app.

**FEAT-026 — Build everything** *(updated: 2026-12-24 by fix)*
Source spec: [spec.md](features/FEAT-026-build_everything/spec.md)
- **`rig build <rig>`** writes every unfinished part in `rig.yaml` order, one ordinary job per part under one parent job. It reads what is left from `HEAD` before each part, so a new build continues an earlier one and the plan may change in between. One build per course; other jobs can use the course between parts. `--dry-run [--json]` shows parts and totals without an agent, lock or file.
- **Before the first part:** `--approve` approves a proposed outline, the contract range is raised once to allow 1.3 keys, and planned pages opened over seven days ago are checked (advisory). Undoing the build keeps the approval and the range.
- **Stopping and waiting:** `--pause-after-part` ends the build after each part (exit 0). A usage limit with a known reset time is waited out; without one, or three times in a row without a commit, the build pauses. `--max-total-usd` pauses before the total is passed. Five failures in a row stop the build. Lessons that failed are listed, work that needs them is skipped, and the exit code is 1.
- **Sources:** lessons and refreshes start from the topic's planned pages; challenges get their text in the prompt. In a course with private sources and either a research record or active planned web pages, `author` and `refresh` have no live web access: learn-rig opens the pages and stages them. A lesson can ask for a site or page, saved in `sources.yaml` and shown by `rig status`.
- **`rig revert <build id>`** (also a `rig revise` id) undoes all its jobs in one commit; a job id undoes one part. It refuses a running build and files changed by later jobs, and names what to undo first.
- **State:** job-log events `build_plan`, `part_start`, `part_end`, `build_state`; pause switch in `<home>/builds/`; table `build` (schema version 6), filled on import. `rig status` lists what the latest build couldn't write (`unwritten` in JSON). The app follows and continues builds (FEAT-027).

**FEAT-011 — Shell operations and change review** *(updated: 2026-12-17 by implement)*
Source spec: [spec.md](features/FEAT-011-jobs_ui/spec.md)
Course tools opens validated forms for writing lessons, adding practice or comparisons, checking sources and marking lessons as checked. The authenticated Changes endpoint reads each recorded commit from Git and returns rig-relative file diffs, counts, and availability. Keep records the decision and Revert starts a separate job to restore the affected files.

**FEAT-008 — Rig registration and learner flags** *(updated: 2026-12-15 by implement)*
Source spec: [spec.md](features/FEAT-008-store_server_jobs/spec.md)
`rig add <path>` registers a rig outside the configured library and roots and refuses a duplicate UUID. `rig remove <rig>` removes the registration and preserves the files. `rig status` reads the learner database in read-only mode and groups undismissed flags whose hashes still match the working-tree layer or overlay. Former node IDs resolve to their current IDs.

**FEAT-007 — Practice generation and source refresh** *(updated: 2026-12-14 by implement)*
Source spec: [spec.md](features/FEAT-007-assess_quiz_refresh/spec.md)
`rig quiz` appends follow-up questions to one written layer, and `rig assess` fills gaps in flashcards and boss scenarios using structured output without agent tools. `rig status` reports practice coverage, and `rig next` runs assess phases once their lessons are ready. `rig refresh --check-only` replays cited sources from the working tree and reports changes without writing files. A refresh job uses the committed rig, regenerates affected layers and overlays in one commit per node, and replaces a stale record after the agent reads and cites the source again.

**FEAT-006 — Lesson authoring, coverage, and phase execution** *(updated: 2026-12-14 by implement)*
Source spec: [spec.md](features/FEAT-006-author_status_next/spec.md)

`rig author` writes draft lessons with cited beats and question pools for an approved curriculum, one commit per node. Concepts get every declared level and overviews get L0. Bridge overlays are written when missing, with per-level bridge questions, and regeneration keeps unchanged question IDs while retiring replaced questions. `rig status` reads working-tree coverage and phase progress. `rig next` runs the first unfinished phase from HEAD, supports limiting the number of tasks, and resumes from commits after an interruption.

---

## Learning Shell

**FEAT-031 — One progress page** *(updated: 2026-12-24 by implement)*
Source spec: [spec.md](features/FEAT-031-single_progress_page/spec.md)
- **`/activity/:id` is the only page of a task**: creating a course, a build, a revision and every single operation. `/create-course/:id` redirects to it. A stage's address (a job with a parent) redirects to its parent with `?step=<id>`, which opens that stage; without the parent it keeps a page.
- **Order:** back link (course, else Home), title and state, what happens now, steps, Keep and Undo, then the closed sections **How this runs**, **Files changed** and **Technical details** (command, task id, exit code, terminal).
- **Steps open** to show time, tries, sources used, pages opened or refused, the reason of a failure in plain words and **Open lesson**. A build's stages hold their lessons, files, Keep this stage and Undo this stage. The running stage is open; stages still to come are listed. A finished stage's log is read when it opens.
- **Time, not cost.** A build shows the time its stages ran and, from one minute, the time it waited. A spending limit shows only when the learner set it.
- **Model:** the adapter's `started` event names the model really used; the pipeline logs `agent_started` for each attempt. Without it the page says Not recorded. Thinking is always Agent's default.
- **Terminal:** closed, and made only when opened. It opens by itself for the one question an app task can ask, whether to set up Git.

**FEAT-029 — Create a course in the app** *(updated: 2026-12-25 by implement)*
Source spec: [spec.md](features/FEAT-029-create_course_in_app/spec.md)
- **Home → Add a course** offers **Create a new course** or **Add a folder**, which opens the system's folder window and adds the chosen course. Search has the action too. The form at `/create-course` asks for the topic, optional answers, a short name, registered sources, sites, pages, a model and a total limit. It asks for a Git tick when the library isn't in a repository. Answers stay in session storage until the course exists, without the tick.
- **Progress** on the task's page (FEAT-031): two or three stages, one line on what happens now, and **Stop research**. When it ends while the page is open, the plan opens. Otherwise the page says why it ended, what was saved, and what to do. Retrying chapters with private sources asks which names to share. Home shows a row for each running creation; Activity shows the short name until the course exists.
- **Add a folder of your own** in the form warns that the AI agent can read everything in the folder, opens the system's folder window (`POST /api/folder-picker`), then registers the folder under its own name (`POST /api/sources`) and ticks it. Only a computer that can't show the window asks for a path. A whole drive, or a folder that holds the learn-rig home or is in it, is refused; an existing source is never replaced. MCP sources and removal stay on the command line.
- **Server:** `GET /api/new-rig-options` and `POST /api/rigs/new` start `rig new`; `POST /api/jobs` still refuses `new`. The answers go to `<home>/creating/<job>/answers.json`, deleted once read, when the job ends and at startup. The job gets its course at the first commit, or at the next import after a crash.
- **`rig new`:** checks the agent before creating anything, reuses an empty folder or one with only an empty `.git`, takes `--max-total-usd`, and leaves the answers and the agent's text out of its log. An app job that can't start logs `job_problem` with a code.
- **After a crash** the job is `interrupted` and the short name works again. A work folder that is still in use is removed at a later start.

**FEAT-028 — Plan page in the app** *(updated: 2026-12-25 by implement; not yet run with a real agent)*
Source spec: [spec.md](features/FEAT-028-plan_page/spec.md)
- **`/courses/:course/plan`** shows a course's chapters, topics with their sources, open questions, what was left out, sites (over five, those that need nothing fold away with a filter) and build order. View plan in the course header, Review the plan on an unapproved course, Course tools and search open it. Course tools no longer approves or revises.
- **Changes** are saved one at a time as `plan-edit` tasks with Undo. After approval only sites, pages and stages that haven't started can change. Edits that would be refused aren't offered.
- **Questions for you** has a box under each question; empty means keep the agent's choice. One button sends all answers as one `revise` note of at most 2,000 characters, shortening questions but never answers. Answers stay in session storage until the task succeeds, and Next step names unsent ones. Items have a labelled **Edit** menu.
- **Ask for changes** sends `revise`; on an approved course the result waits as Changes to your course (FEAT-030). **Find sources** sends `research` for the topics that need sources.
- **Approve and build** starts one `build` task with an optional pause after each stage and an optional spending limit. A researched draft with topics without a source can't be approved. A course without Git needs the learner's tick first.
- **API:** `GET /api/rigs/:rig/plan` returns the plan, waiting changes, `needsGitConsent` and the newest build. Jobs accept `research`. The course reloads after every `plan-edit` and `research`, also after a failure.

**FEAT-027 — Live build status** *(updated: 2026-12-24 by implement; not yet run with a real agent)*
Source spec: [spec.md](features/FEAT-027-live_build_status/spec.md)
- **Course page:** a card shows a build's stage, lessons and challenges written, what is happening now (only a site's host) and, after ten lessons, a range for the time left. It offers the pause switch, Stop (asks first), Continue, Try these again and Hide. Continue is the page's one ink button unless the plan waits for review. Lessons become links as soon as they are saved.
- **Header:** a link on every page for running, waiting and paused builds. It opens the course, or Activity for several builds. On a phone it sits beside the search.
- **Activity:** a build is one task with its own state; its page (FEAT-031) lists the stages in order (approving the plan only when it failed) and offers Keep everything and Undo this build once it has ended.
- **Alerts:** one message per build when it finishes, pauses or stops. Browser notifications are opt-in, per browser, and name only the course.
- The plan page starts a course's first build (FEAT-028).

**FEAT-020 — Your journey** *(updated: 2026-12-21 by fix)*

Source spec: [spec.md](features/FEAT-020-journey_rank_character/spec.md)

The header plant and streak open `/journey`, with level progress, five ranks, a Monday-first streak week, streak savers, daily goals and a course switcher for stickers. Old sticker links open the selected course at #stickers. The profile API includes challenge wins per course (only challenges with a playable scenario count, the same on the course page) and the three most recent replay bests that can still be opened. A level increase opens one celebration per browser after any active review or replay ends. With game elements off, only plain totals and course progress remain.

**FEAT-019 — Lesson reader refresh** *(updated: 2026-12-21 by fix)*
Source spec: [spec.md](features/FEAT-019-lesson_reader/spec.md)

- **Lesson page:** breadcrumb (Home › course › chapter), a lesson stepper (Quick guess → Learn · {n} steps → Check yourself → Next topic) that follows the reading position and jumps to each section, the title, and a depth switcher with the course's depth labels (unwritten depths say "Not written yet"). One depth per page; changing depth focuses the title except on Back.
- **Steps** are numbered cards that rise into view (scroll-driven, progressive). Each has a source icon that opens a popover card (native `popover` with CSS anchor positioning, Radix fallback) and a flag icon "Report a problem with step {n}"; "[1]" markers and "unsourced" are gone. Top-level analogies move to Learn more.
- **Learn more:** one exclusive `<details name>` group: Where this comes from (numbered like the step cards), Cheat sheet, Compare with (Explain with plus the active comparison), Think of it like… ("From step {n}") and Problems in this lesson, each only with content. `?panel=cheatsheet`, `#bridge` and `#sources` open their section once per navigation. The sources sheet and cheat-sheet panel are gone.
- **Check yourself** shows "{n} of {m} answered" and a Beat your best link with the best score (Practise again with game elements off). "Check answer" is ink only in the focused question card. The hand-off is an ink Next topic card (or Back to the course map at the end), with Go deeper and Write {depth} as outline buttons. With game elements on, a next topic the map still hides shows as "Hidden topic". The page order is steps, Check yourself, Learn more, Next topic.
- **Lesson mode** (All at once, the default, or One at a time) is chosen in Settings or search and stored in `learner_setting.lesson_mode` (migration 0003, settings API `lessonMode`), cached locally; the old per-browser step choice is moved to the server once. Step mode shows Check yourself after the last step.
- **Beat your best** (replay page): title "Beat your best · {topic}", a scoreboard (Your best, Last time, This round; a new best gets a mint pulse) and "New best: …"; with game elements off it stays "Practise again" with a plain score. Start/Next and Back to the lesson share one spaced row.
- **View transitions** cross-fade between the course map, lessons and the next topic (the course and lesson titles morph), never with game elements off or reduced motion.

**FEAT-018 — Course page and flow map** *(updated: 2026-12-21 by fix)*
Source spec: [spec.md](features/FEAT-018-course_flow_map/spec.md)
The course page shows its goal, coach, reading and challenge progress, and Explain with. Map and List share chapter order, visible titles and the first written depth. Up next matches Home, including when a prerequisite was removed. Connectors draw in once (the XP ring now has its own keyframes). Select a topic for its depths and prerequisites, or activate it on a narrow screen to open a sheet. Course tools holds outline review, writing, problems, reports and tasks. Search opens course actions there for confirmation.

**FEAT-017 — Search-first shell and Home** *(updated: 2026-12-24 by implement)*
Source spec: [spec.md](features/FEAT-017-search_first_shell/spec.md)

- **Header:** the "Learn" logo, a main navigation with icons for Home, Review (with a due count) and, on a wide window, Activity (phones show only the icons), a search field in the centre, a journey chip, and a "Settings and more" menu. The journey chip shows the rank character and streak, or a plain "Your journey" link with game elements off. The menu holds Settings, Activity, What words mean and the theme (Paper, Graphite, Match my computer).
- **Home** (`/`) merges the old Library and Review summary: a greeting, then Continue (the next suggested topic with its chapter progress, or "You're up to date" when no cards are due either), a Review card, only when cards are due, that links to `/review?start=1` (which starts a run on arrival), Today's goals (hidden with game elements off or without courses), and Your courses (tinted cards, Add a course, `?add=course`). All of it is one column. Without courses, How it works holds the only Add a course. Each page has one ink button. On the first run, until "Got it", How it works replaces Continue. It has three static steps, Start your first lesson or Add a course, and a "Watch how it works" walkthrough. The walkthrough is a sandboxed frame that loads only when opened, in the theme on screen; its sources are plain text, since the frame can't open links.
- **Search:** `/` or Ctrl/⌘+K opens a native `<dialog>` command centre. It searches courses, pages and actions, lessons (from the server after 2 characters, debounced) and word meanings. Filter chips narrow the types, and up to 5 recent searches are kept in `localStorage`. Actions (theme, game elements with an Undo toast, Start review, Add a course) come from one allowlisted registry. Setting toasts appear only after the save succeeds ("Could not change that setting. Try again." otherwise); the toast pauses on hover or focus, F8 moves to Undo, and an always-present live region announces it. A word opens its meaning in place. The top row stays selected as results arrive. "See all results" opens `/search?q=&type=`, a bookmarkable page driven only by the URL. The dialog's code preloads when the page is idle.
- **Walkthrough files:** `apps/web/visuals/how-it-works/scene.mjs` renders to `apps/web/public/visuals/how-it-works/{light,dark}.html`. `pnpm visuals:render` maps them to the theme tokens, and `pnpm visuals:check` (part of `pnpm verify`) fails when they're stale.

**FEAT-016 — Plain-language vocabulary** *(updated: 2026-12-24 by implement)*
Source spec: [spec.md](features/FEAT-016-plain_vocabulary/spec.md)

Shell labels, accessible names and error messages come from `apps/web/src/copy/`. `/words` lists every term in a table with a filter; `/settings#words` leads there. The app says "stage" for a part of a build, "Done", "Stopped" and "Keep or undo?"; the CLI still says part. Course links use topics and numeric depths, and old bookmarks redirect with their filters and sign-in hash intact. `pnpm check vocabulary` checks shell copy, components and UI stories. CLI commands retain their original spelling.

**FEAT-013 — Game layer** *(updated: 2026-12-18 by implement)*
Source spec: [spec.md](features/FEAT-013-game_layer/spec.md)

Home shows three daily goals worth 15 XP each (FEAT-017), and Review estimates a roughly ten-minute review across rigs. Recall XP doubles on the fourth consecutive recall and triples on the seventh, with no effect on scheduling. Seven active streak days earn one streak saver, up to two held, spent only when they cover a whole gap. Studying an overview reveals its track on the map, undiscovered tiles still open, and Sticker book cards upgrade from bronze through foil with mastery. Complete layer replays compare accuracy with the learner’s best, and calm mode keeps study, review, plain scores and Your journey totals while hiding game cues and motion.

**FEAT-012 — Scenario arena: mentor and bosses** *(updated: 2026-12-18 by implement)*
Source spec: [spec.md](features/FEAT-012-scenario_arena/spec.md)
- **Grading:** `rig grade <rig> --scenario <id> --submission <file>` (plus `--followup` for round 2, `--out`, `--json`, `--dry-run`, `--expect-hash`) runs the `grade` op: an agent with no tools whose structured output is checked by the grade gates (known properties, quotes found in the answer, 2–3 follow-ups that probe missed properties). The score is computed from the rubric, never taken from the agent, so `passed` is always `score >= passPoints`. Up to 3 attempts with feedback. Answer text never reaches a log, an argument list or a diagnostic. Round 2 judges only the properties round 1 missed, carries the met ones, and can lift a fail to a pass.
- **Calibration:** `calibration/<scenario>.yaml` (Rig Contract 1.2.0) holds hand-graded answers. `rig validate` warns about bad files; `rig grade --calibrate [--case] [--concurrency]` grades every case and reports per-dimension spread, property and pass agreement, cost, and whether every dimension is within ±1 point.
- **Challenges** at `/courses/:course/challenges` lists each chapter’s challenge with its mastery and scenarios (New, In progress, Grading…, Passed, Not passed; best score; attempts), and offers "Add challenges" for an empty boss on an approved curriculum. Challenges on the map and topic list, the lesson summary, the course page and grading tasks link there. A scenario page has the prompt, what the mentor looks for, and a sectioned answer form with per-device drafts and length limits. Grading runs as a server job (`POST /api/jobs` refuses `grade`), polled every 2 s. The page then shows the mentor's message, the rubric score with quoted evidence, gaps by section, and follow-up questions. The learner answers them for round 2 or finishes. Missed property texts and the reference stay on the server until an attempt is final. Failed rounds explain their code and offer Retry, or Start again when the scenario changed. Attempts are listed with links.
- **Progress:** the first passing grade of each scenario earns 50 XP once, aliases included. A passing grade makes the boss node and every same-track node read before it `applied`. The server stores attempts and rounds, writes answer files privately under `<home>/grading/<jobId>/` (removed after ingest), and reconciles rounds left grading at startup.

**FEAT-011 — Jobs UI** *(updated: 2026-12-23 by implement)*
Source spec: [spec.md](features/FEAT-011-jobs_ui/spec.md)
Activity shows paged history for shell and CLI tasks, with course and decision filters. Course tools lists the five most recent tasks. A task page (its layout is FEAT-031) shows status, how many of the planned parts have finished (a retry counts once), cancellation, and a live terminal with a plain-text view and Git consent input. From a concept's reader hand-off, learners can start writing the next declared level and open it when the job succeeds.

**FEAT-010 — Practice and progress** *(updated: 2026-12-16 by implement)*
Source spec: [spec.md](features/FEAT-010-practice_progress/spec.md)
- **Follow-up questions:** reading a layer (stepper finished, or the end scrolled into view) appends one `layer_read` per layer, hash and learning day. The hand-off then shows two drawn questions under "Check yourself", unanswered first, in a seeded order that reshuffles on each reset. Grading happens on the server, and answers and explanations are sent only after answering. The first correct answer earns 10 XP once per question, aliases included. Every answered question, right or wrong, creates an FSRS "new" review card that is due at once. "Reset questions" appends `layer_questions_reset`. Reported questions leave the draw and review, and answers to them return `409 question_flagged`. "Generate new questions" starts a `quiz` job when every question is answered.
- **Review** at `/review` shows the due cards across available rigs, plus up to 20 new flashcards a day for read nodes, counts due cards of unavailable rigs, and suggests up to 3 unseen nodes whose prerequisites are met. A review run (ULID) serves cards one at a time. Choice cards are auto-rated: Good when right, Again when wrong. Flashcards are rated 1–4, with keys. `review_item_state` is updated with ts-fsrs (no fuzz) in the rating's transaction, and `rebuildReviewItemStates` replays the ledger. Recalled ratings earn 1–3 XP according to the combo, Again earns zero, and a finished run with a rating earns 10.
- **Progress:** XP, level (level L starts at 50·L·(L−1) XP), streaks (read and answer on one layer, or a finished run, per learning day) and mastery (studied; checked = 2 distinct correct answers at a level that was read; retained = 2 mature cards) are pure derivations of the `progress_event` ledger. XP, level and streak appear on Review, the streak in the header's journey chip, the due count on the header's Review link (FEAT-017), mastery on the map and topic list, and everything on `/journey`. Calm mode hides XP and streak chrome.

**FEAT-009 — Learning shell** *(updated: 2026-12-16 by implement)*
Source spec: [spec.md](features/FEAT-009-shell_reader/spec.md)
- **Home** is described under FEAT-017. Learners can register a folder or remove a course while keeping its files and history. FEAT-018 covers course navigation and author tools.
- **Reader** renders hunches, steps, analogies, strict Mermaid diagrams and the selected comparison; FEAT-019 replaced stacked levels, citation markers and the source and cheat-sheet panels with one depth per page, source cards and Learn more. Back restores the previous scroll position.
- **Issue reports** are append-only learner events tied to the displayed layer or overlay hash, on beats, bridge rows and follow-up questions. A question report lists the question's prompt as its subject. The shell shows open reports in the lesson and in Course tools and supports dismissal. Repeated reports for the same target, hash and reason share one event.
- **Search and settings:** search is the FEAT-017 command centre and results page. Theme, game elements and per-course comparison preferences persist in the learner database. Cached appearance is applied before React renders. The lesson mode is a learner setting (FEAT-019).

**FEAT-027 — Live build status** *(updated: 2026-12-23 by implement; not yet run with a real agent)*
Source spec: [spec.md](features/FEAT-027-live_build_status/spec.md)
`POST /api/jobs` accepts `build` (`approve`, `pauseAfterPart`, `maxTotalUsd`). `GET /api/builds/active`, `POST /api/builds/:id/pause-after-part` and `POST /api/builds/:id/dismiss` report and control builds, also those from a terminal. A course is busy only while a part runs, a second build gets `409 build_running`, and a waiting build takes no slot. The server follows the parts of `build`, `new` and `revise`, reloads a course after commits, and sends `child` and `content` over the job's socket. Totals come from the course, so retries never change them. Job lists leave out children unless `parent` is given.

**FEAT-008 — Local server, catalog, search and jobs** *(updated: 2026-12-23 by implement)*
Source spec: [spec.md](features/FEAT-008-store_server_jobs/spec.md)
`rig serve` starts a loopback-only server, creates or migrates the learner database, and prints a per-launch session URL. The token-protected API serves the catalog, node and layer content, learner settings, and accent-insensitive search with prefixes, aliases, and active bridges. Catalog records and learner history survive missing or unregistered folders. Shell jobs run allowlisted CLI operations with a WebSocket stream, cancellation, Keep, and Revert, and the server imports CLI jobs from their logs. A job's progress gives the planned, started and ended tasks; the planned total comes from the log's `job_plan` event. Pages under `/visuals/` get their own policy (no network, `sandbox allow-scripts`, framed only by the shell) and never fall back to the shell (FEAT-017).

**FEAT-001 — Workspace foundation** *(updated: 2026-12-16 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
The workspace builds, typechecks and tests the pnpm packages together. The shell uses React, Vite and Tailwind and applies styling through the `@learn-rig/ui` components and semantic tokens.

---

## Design System

**FEAT-027 — Live build status** *(updated: 2026-12-23 by implement; not yet run with a real agent)*
Source spec: [spec.md](features/FEAT-027-live_build_status/spec.md)
`BuildStatus` is a card with a heading, one state badge, progress and slots; only the heading and state are announced. `BuildIndicator` is the header link with a progress ring or state icon. Neither has looping motion. `JobStatus` counts items as "2 of 5 done".

**FEAT-020 — Journey patterns** *(updated: 2026-12-20 by implement)*

Source spec: [spec.md](features/FEAT-020-journey_rank_character/spec.md)

RankCharacter shows Seed, Sprout, Sapling, Bloom and Grove at levels 1, 2, 4, 6 and 9. XpRing, RankLadder and StreakWeek expose progress, the current rank and daily states in text. Plant and foil animations rest within five seconds and stop with reduced motion or game elements off.

**FEAT-019 — Lesson patterns** *(updated: 2026-12-20 by implement)*
Source spec: [spec.md](features/FEAT-019-lesson_reader/spec.md)
New patterns `LessonStepper`, `DepthSwitcher`, `SourcePopover` (with `SourceList`), `NextTopicCard` and `Scoreboard`, each with stories and a `Themes` story. `BeatStepper` renders numbered step cards with an `actions` slot and shows its mode toggle only with `onModeChange`; `HunchPrompt` takes the highlighter look with "Show the answer"; `FollowUpQuestion` keeps "Check answer" outline until its card has focus and wraps its action row; `AppendixSection` accepts an `id`. Scroll reveals, popover anchoring and view transitions are CSS in `styles.css`, stopped by calm mode and reduced motion.

**FEAT-018 — Course map and appendix** *(updated: 2026-12-20 by implement)*
Source spec: [spec.md](features/FEAT-018-course_flow_map/spec.md)
FlowMap presents chapter lanes with one keyboard tab stop and shows dense prerequisites on focus, hover or selection. AppendixSection groups supporting details under a title and hint. Both respect calm mode and reduced motion.

**FEAT-017 — Search and dialog primitives** *(updated: 2026-12-20 by implement)*
Source spec: [spec.md](features/FEAT-017-search_first_shell/spec.md)
`ModalDialog` (native `<dialog>` with a Radix fallback, focus return, backdrop close and a `@starting-style` entrance), `SearchField` (a button styled as a field, with a shortcut hint), `FilterChips` (real radios in a fieldset), the `SearchRow` pattern and a `Toast` pattern (`popover="manual"` with an optional action). Each has stories with a `Themes` story. A page under an open modal doesn't scroll. Calm mode and reduced motion stop every animation, the dialog backdrop included.

**FEAT-013 — Quest and card feedback** *(updated: 2026-12-18 by implement)*
Source spec: [spec.md](features/FEAT-013-game_layer/spec.md)

QuestList pulses a row when it becomes complete. CodexCard marks an upgrade with a “New tier” label and a single pulse, and hides undiscovered titles.

**FEAT-011 — Job progress and diff patterns** *(updated: 2026-12-17 by implement)*
Source spec: [spec.md](features/FEAT-011-jobs_ui/spec.md)
DiffView shows collapsible per-file changes with line numbers, explicit addition and deletion markers, and contrast-tested tokens in both themes. TaskProgressList shows task states, attempts, retries, short commit IDs, and expandable diagnostics.

**FEAT-014 — Design system (`packages/ui`)** *(updated: 2026-12-13 by implement)*
Source spec: [spec.md](features/FEAT-014-design_system/spec.md)
`@learn-rig/ui` defines the whole look of the shell. It is source-only and imported as `@learn-rig/ui`, `@learn-rig/ui/styles.css` and `@learn-rig/ui/themes`. Docs: `docs/features/design_system.md`.
- **Tokens and themes:** 81 color tokens and the scalar tokens (fonts, reading measure, radius, spacing, durations 120/200/320 ms, easings, shadows), named in `src/tokens/registry.ts` with values in `src/themes/{light,dark,foundation,motion}.css`. The themes are `light` (also the default when no `data-theme` is set) and `dark`. `styles.css` maps every token to a Tailwind utility, removes the default palette, and adds a `calm:` variant, the `motion-*` utilities, the token animations (`fade-in`, `pop`, `pulse-once`, `draw`, `sheen`, `spin-token`) and token-mapped `.prose`. A unit test enforces 4.5:1 for text pairs and 3:1 for marks in both themes.
- **Calm and reduced motion:** `data-calm="true"` on the root or `prefers-reduced-motion` sets every duration to 0 ms. `pnpm check` (`raw-style`) rejects raw durations and easings, as well as raw colors, outside the themes.
- **Runtime:**
  - `applyThemeAttributes(root, {theme, calm}, prefersDark)`.
  - `ThemeProvider({theme: system|light|dark, calm})`, which follows the OS live while the theme is `system`.
  - `useTheme()` returns the preference, the resolved theme and calm.
  - `useThemeTokens()` and `getThemeTokens(element?)` return resolved hex colors, fonts, radius in px and durations in ms; they throw `ThemeTokensError` listing missing tokens.
  - Adapters: `mermaidThemeVariables` and `xtermTheme`.
  - `AccentScope` / `resolveAccent` apply a rig `#rrggbb` accent only when every contrast check passes. Otherwise the result is `{applied:false, reason:"invalid-color"|"low-contrast", ratios, failing}`.
- **Icons:** `<Icon name size label?>` from the fixed `ICON_NAMES`, backed by lucide and overridable with `IconSetProvider`. Icons are decorative (aria-hidden) unless `label` is given. Biome lets only `src/icons` import lucide and only `src/components` import Radix.
- **Components:** 25 owned shadcn/ui components on tokens (Button variants primary|secondary|outline|ghost|danger|link; Badge tones neutral|accent|success|warning|danger|info and the five highlighter tones; Progress honors `max`), plus `Text`, `Heading` and `Prose`.
- **Patterns** (presentational, with English default labels overridable by a `labels` prop):
  - Reading and explanation:
    - `HunchPrompt` and `BeatStepper` (stepped or scroll mode).
    - `FollowUpQuestion` (XP shown only outside practice; can be flagged).
    - `Callout` (note|tip|warning).
    - `Analogy` and `Bridge`, with `whereItBreaks` required by the type and per-row report buttons.
    - `CitationMarker`.
    - `SourcesPanel`: a sheet grouped by web, mcp and local; only `https:` URLs are links.
  - Progress and game:
    - `MasteryBadge`.
    - `CodexCard`: tier ring, foil sheen, and fog of war that never renders the title.
    - `XpCounter` (a live "+N XP"), `StreakBadge`, `QuestList`, and `ComboMeter` (clamped to 1..max).
  - Jobs: `JobStatus`, with the statuses of `job.status` and `job.decision`, an injected `now` and `role="status"`.
- **Storybook 11:**
  - Scripts: `storybook`, `build-storybook` (output in `storybook-static/`) and `test:stories` (Vitest browser mode with axe; any WCAG 2.2 AA violation fails).
  - Every component and pattern needs a same-named story file with a side-by-side `Themes` story (enforced by a unit test).
- **Visual tests:**
  - The Playwright `ui` project serves `storybook-static` on 127.0.0.1:6007.
  - It checks that `getThemeTokens()` matches the theme files in a real browser.
  - It screenshots 9 patterns and 4 components in light, dark and calm, asserting no motion in calm.
  - Baselines are Linux-only, rendered with `sh scripts/ui-baselines.sh [--check]` in the pinned Playwright image. The CI e2e job runs in that image and also runs `test:stories`.

**FEAT-015 — Visual language v2 and control fixes** *(updated: 2026-12-19 by implement)*
Source spec: [spec.md](features/FEAT-015-visual_language/spec.md)

- Paper (`light`), Graphite (`dark`) and Match my computer (`system`) preserve stored preferences. Bricolage Grotesque headings, Inter reading text, primary actions and the five `HIGHLIGHT_TONES` use local fonts and theme tokens.
- `Highlight` marks a word with a line below it. `ChoiceCard` wraps a checkbox or radio and shows grading feedback with text and an icon. `SegmentedControl` keeps a single value selected. `IconButton` requires a label and defaults to a tooltip.
- Home's course cards show one exceptional status chip, with availability taking priority. The rig header retains the mentor and shows pending or proposed changes. Answer rows, switches, tabs, replay actions and long source links use the shared control and spacing rules.
