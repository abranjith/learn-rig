# TODO — Enhancements & Ideas

> Discovered by agents and skills during planning and development.
> Items here are out-of-scope for their current task but worth tracking.

## General

- [ ] Decide whether `pnpm verify` should also run the Playwright smoke test locally once browsers are commonly installed (discovered during: FEAT-001 implementation)
- [ ] `rig migrate`: deterministic, ordered migrations that upgrade a rig between Rig Contract major versions (discovered during: plan_critic)
- [x] Run the FEAT-003 user-level live isolation case (`LEARN_RIG_LIVE_CONFIG_DIR=<throwaway logged-in config dir> pnpm test:live`) and clear the PENDING rows in `packages/runner/src/adapters/claude-code/ISOLATION.md`; blocking before FEAT-004 starts (discovered during: FEAT-003 implementation)
- [ ] Agent auth passthrough setting: let users who authenticate Claude Code with `ANTHROPIC_API_KEY` or a third-party provider (Bedrock, Vertex) opt in to passing those variables to agent runs (discovered during: FEAT-003 spec, environment allowlist)
- [ ] Untested-agent-version override (e.g. `--allow-untested-agent`) and a `rig doctor` command that shows the agent version, supported range and isolation status, for when Claude Code auto-updates past the supported range (discovered during: FEAT-003 spec)
- [ ] Golden eval set for the `author` op: a few fixed nodes scored on structure, citation coverage and hand-checked facts, rerun when a skill file or model changes (discovered during: plan_critic)

## Business Features

- [ ] Daily "Spot the flaw" puzzle kind (Wordle-style: one item with a planted mistake, 3 guesses, share grid); first Phase 2 engagement item (discovered during: planning engagement ideas)
- [ ] "Case file" practice kind (Obra Dinn / Ace Attorney-style deduction with evidence, verified in batches of 3) (discovered during: planning engagement ideas)
- [ ] "Triage speed round" practice mode (Papers, Please-style approve/reject stream with explanations) (discovered during: planning engagement ideas)
- [ ] "Build puzzle" practice kind (assemble pieces into a graph or sequence, checked against declarative constraints) (discovered during: planning engagement ideas)
- [ ] Practice-log kind for physical-skill rigs (swimming, instruments): log a session, minutes and self-rating; replaces the dropped off-screen timer mode (discovered during: removing the focus timer)
- [ ] `rig add <git-url>`: clone a shared rig into the library and register it (discovered during: planning rig locations)
- [ ] `rig verify` fact-check op: a second agent pass that checks each beat and bridge row against its cited sources and flags unsupported claims for review (discovered during: plan_critic)

## User Experience

- [ ] In-shell topic-list editor (MVP edits the proposed curriculum in an external editor or via `rig revise`) (discovered during: planning FEAT-005/FEAT-009)
- [ ] "Another analogy" button: generate an alternative analogy for a block on demand (discovered during: planning bridges and analogies)
- [ ] Image block kind: rig-local images only (no remote URLs, which act as tracking pixels), with alt text required; Contract v1 rejects images (discovered during: FEAT-002 spec)

## Security

- [ ] Rig trust prompt: the first op on a rig registered via `rig add` from outside the library shows its source policy and asks for confirmation (discovered during: plan_critic)

## Performance
