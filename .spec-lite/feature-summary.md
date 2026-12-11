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
- **`rig`** prints `--version` and `--help` and maps errors to exit codes 0/1/2/3 in one place. It has no commands yet.
- **`pnpm validate:fixtures`** validates every paper rig in `fixtures/rigs/`. It reports "0 paper rigs found" until FEAT-002 adds rigs and `rig validate`.

---

## Learning Shell

**FEAT-001 — Workspace foundation** *(updated: 2026-12-11 by implement)*
Source spec: [spec.md](features/FEAT-001-workspace_foundation/spec.md)
The shell (`apps/web`, React 19 + Vite 8 + Tailwind v4) renders a placeholder page titled "learn-rig". It is styled only through `@learn-rig/ui` semantic token classes (`bg-surface`, `text-fg`) backed by a placeholder theme that FEAT-014 replaces.
