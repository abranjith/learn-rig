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

## Learning Shell

**FEAT-001 — Workspace foundation** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
The shell (`apps/web`, React 19 + Vite 8 + Tailwind v4) renders a placeholder page titled "learn-rig". It is styled only through `@learn-rig/ui` semantic token classes (`bg-surface`, `text-fg`) backed by a placeholder theme that FEAT-014 replaces.
