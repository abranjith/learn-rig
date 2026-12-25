# TODO — Enhancements & Ideas

> Discovered by agents and skills during planning and development.
> Items here are out-of-scope for their current task but worth tracking.

## General

- [ ] Decide whether `pnpm verify` should also run the Playwright smoke test locally once browsers are commonly installed (discovered during: FEAT-001 implementation)
- [ ] `rig migrate`: deterministic, ordered migrations that upgrade a rig between Rig Contract major versions (discovered during: plan_critic)
- [x] Run the FEAT-003 user-level live isolation case (`LEARN_RIG_LIVE_CONFIG_DIR=<throwaway logged-in config dir> pnpm test:live`) and clear the PENDING rows in `packages/runner/src/adapters/claude-code/ISOLATION.md`; blocking before FEAT-004 starts (discovered during: FEAT-003 implementation)
- [ ] Agent auth passthrough setting: let users who authenticate Claude Code with `ANTHROPIC_API_KEY` or a third-party provider (Bedrock, Vertex) opt in to passing those variables to agent runs (discovered during: FEAT-003 spec, environment allowlist)
- [ ] Untested-agent-version override (e.g. `--allow-untested-agent`) and a `rig doctor` command that shows the agent version, supported range and isolation status, for when Claude Code auto-updates past the supported range (discovered during: FEAT-003 spec)
- [ ] Record the source normalization version in each source record (an optional Rig Contract 1.x field) if web/text normalization ever changes after v1, so `refresh` can re-baseline instead of regenerating everything (discovered during: FEAT-004 spec, source recorder)
- [ ] Prune old job logs in `<home>/jobs/` (age or count limit, never for jobs with un-reverted commits pending a decision) (discovered during: FEAT-004 spec, job log)
- [ ] Golden eval set for the `author` op: a few fixed nodes scored on structure, citation coverage and hand-checked facts, rerun when a skill file or model changes (discovered during: plan_critic)
- [ ] Turn on `erasableSyntaxOnly` in `tsconfig.base.json` so typecheck catches syntax Node's strip-only type stripping rejects (a parameter property in `runner/src/ids/assign.ts` passed typecheck but failed when the CLI ran from source) (discovered during: FEAT-004 TASK-011 manual check)
- [ ] `rig revert` restores file content but not the executable bit, and refuses files that were not UTF-8 text before the job (recover by hand with git); consider a byte-exact restore through git itself (discovered during: FEAT-004 TASK-012)
- [x] Run the FEAT-005 live Designer cases. FEAT-007 records the corrected revision case and successful live checks (discovered during: FEAT-005 TASK-010)
- [ ] Create and approve the real `aws` curriculum with six tracks, about 60–80 nodes and an Azure bridge using the learner's chosen sources (discovered during: FEAT-005 TASK-010)
- [ ] Review the first three AWS lessons, finish all applicable L0 cells, record time and cost per task, and validate the completed rig (discovered during: FEAT-006 TASK-007)
- [x] Give the Git-heavy cases in `apps/cli/test/revert.test.ts` more time under parallel Windows runs. REV-002 raised this suite's timeout to 90 seconds (discovered during: FEAT-005 full-suite run)
- [ ] Investigate Windows worker contention in the CLI review, runner approval, server changes and web reader/practice suites. Eleven failures at default parallelism passed with five workers (discovered during: REV-002 verification)
- [ ] Install Python 3, make and g++ in `scripts/ui-baselines.sh` as CI does so the pinned Playwright container can build `node-pty` (discovered during: REV-004 verification)
- [ ] `rig new --url` checks each starting page once, before the job; a page that later becomes unreadable is only noticed when an op cites it. Consider a `rig sources check <rig>` that rereads the starting pages (discovered during: FEAT-005 TASK-008)
- [x] Real learner-flag reader for `rig status` (open the database read-only; show flagged layers per node), replacing FEAT-006's `unavailableFlags()` stub once FEAT-008 creates the database and FEAT-010 records flags (discovered during: FEAT-006 spec, D4)
- [x] `rig next --all`: run phases one after another until done, or until a spending ceiling is reached (discovered during: FEAT-006 spec; done as `rig build` in FEAT-026)
- [ ] FEAT-007 milestone on the real `aws` rig, deferred by the user to the end of the project with the FEAT-005/006 milestones: after the L0 run, run the `l1-networking` phase, `rig assess aws --what cards --track networking` and the `networking-bosses` phase (4–6 scenarios), then check the cards and scenarios by hand and record the cost per op (discovered during: FEAT-007 spec, D9)
- [ ] FEAT-012 milestone on the real `aws` rig, deferred with the FEAT-005/006/007 milestones: after the `networking-bosses` phase, write `calibration/<scenario>.yaml` for one Networking boss, run `rig grade aws --calibrate`, then answer and grade 4–6 Networking bosses in the shell, recording cost and spread (discovered during: FEAT-012 spec, D12)
- [ ] Section-level source hashes, so a change elsewhere on a long page does not make `rig refresh` regenerate layers that cite another section (needs a Rig Contract 1.x field next to the normalization version) (discovered during: FEAT-007 spec, D6)
- [ ] Ship the built shell inside the published CLI package (copy `apps/web/dist` into the CLI build so `rig serve` finds it without `LEARN_RIG_WEB_DIST`) (discovered during: FEAT-008 spec, D11)
- [ ] A `rig db repair` command (or server action) that runs `rebuildReviewItemStates` to rebuild the FSRS projection from the ledger after a crash or an FSRS parameter change (discovered during: FEAT-010 spec)
- [ ] `rig db export <rig>` / "forget this rig": the per-rig learner-history export and purge described in data_model.md §7 (discovered during: FEAT-008 spec)
- [ ] An e2e clock override in the serve setup (for example `LEARN_RIG_TEST_NOW`), so streak freezes and quest rollover can be tested end to end across days (discovered during: FEAT-013 spec, TASK-011)
- [ ] Pass a course's approved sites to Claude Code without the command line (for example in its settings file); 100 long host names pass the 8,000-character limit of a Windows `.cmd` install, and FEAT-026 only stops with a clear message (discovered during: FEAT-026 spec)

## Business Features

- [ ] Daily "Spot the flaw" puzzle kind (Wordle-style: one item with a planted mistake, 3 guesses, share grid); first Phase 2 engagement item (discovered during: planning engagement ideas)
- [ ] "Case file" practice kind (Obra Dinn / Ace Attorney-style deduction with evidence, verified in batches of 3) (discovered during: planning engagement ideas)
- [ ] "Triage speed round" practice mode (Papers, Please-style approve/reject stream with explanations) (discovered during: planning engagement ideas)
- [ ] "Build puzzle" practice kind (assemble pieces into a graph or sequence, checked against declarative constraints) (discovered during: planning engagement ideas)
- [ ] Practice-log kind for physical-skill rigs (swimming, instruments): log a session, minutes and self-rating; replaces the dropped off-screen timer mode (discovered during: removing the focus timer)
- [ ] `rig add <git-url>`: clone a shared rig into the library and register it (discovered during: planning rig locations)
- [ ] `rig verify` fact-check op: a second agent pass that checks each beat and bridge row against its cited sources and flags unsupported claims for review (discovered during: plan_critic)
- [ ] Read PDFs and pages built by JavaScript as sources; moves into `plan_research_build.md` if its three-subject trial falls short (discovered during: planning research_build)
- [ ] Research on a schedule: re-check a course's sources regularly and offer the result as an update plan (discovered during: planning research_build)
- [ ] Undo one part of a build after later parts changed the same topics; today `rig revert` refuses, because the parts share each topic's `practice.yaml` and `sources.yaml` (discovered during: plan_critic)
- [ ] Look for sources on the familiar side when a comparison is added to an approved course; `rig bridge add` queues its parts without research (discovered during: FEAT-030 spec)

## User Experience

- [ ] Save the last celebrated level in `learner_setting`, so the level-up moment shows once across browsers instead of once per browser (discovered during: FEAT-020 spec, D4)
- [ ] Start Journey's streak week on the locale's first day of the week (`Intl.Locale` week info) instead of always Monday (discovered during: FEAT-020 spec, D5)
- [ ] More themes once the token set settles: a high-contrast theme (AAA pairs) and a sepia reading theme; each is one CSS file plus the contrast test (discovered during: FEAT-014 spec)
- [ ] Warn in `rig add <path>` when the folder is outside a Git repository (discovered during: FEAT-005 spec, git opt-in)
- [ ] `rig serve --reindex-on-change`: optional file watcher that rebuilds a rig's index when its files change; the MVP rebuilds only at startup, after shell jobs and on demand (discovered during: FEAT-008 spec)
- [x] In-shell topic-list editor (MVP edits the proposed curriculum in an external editor or via `rig revise`) (discovered during: planning FEAT-005/FEAT-009) — done as `rig plan edit` in FEAT-025 and the plan page in FEAT-028
- [ ] At 360 px the header’s journey chip covers the end of the "Review" link (discovered during: FEAT-028 screenshots)
- [ ] "Another analogy" button: generate an alternative analogy for a block on demand (discovered during: planning bridges and analogies)
- [x] `rig show <rig>`: print a rig's topic-list outline and any pending change set at any time, not only after `rig new` / `revise` / `approve` (discovered during: FEAT-005 spec) — done as `rig plan` in FEAT-024 TASK-007
- [ ] Image block kind: rig-local images only (no remote URLs, which act as tracking pixels), with alt text required; Contract v1 rejects images (discovered during: FEAT-002 spec)
- [ ] Overlays that grow with each level: let deeper `rig author` levels append mapping rows to a bridge overlay without rewriting earlier rows (FEAT-006 writes an overlay once, D3) (discovered during: FEAT-006 spec)
- [x] Move the reader's step or scroll mode from `localStorage` into `learner_setting`, so it follows the learner across browsers (discovered during: FEAT-009 spec, D11) — done in FEAT-019 TASK-007
- [ ] Arrow-key navigation between concept-map nodes along prerequisite edges; the topic list is the accessible path in the MVP (discovered during: FEAT-009 spec)
- [ ] "Report an issue" on a whole layer or a cheat-sheet row, not only on beats, mapping rows and questions (discovered during: FEAT-009 spec)
- [ ] `rig read <rig> <node> [--level L]`: print a layer's hunch, beats and questions as plain text, for reading before the shell exists (discovered during: FEAT-006 spec)
- [ ] `rig quiz --bridge <b>`: new bridge questions for one overlay (FEAT-007 quiz writes non-bridge follow-ups only) (discovered during: FEAT-007 spec)
- [ ] `rig assess --regenerate` for cards and scenarios: retire and replace them while keeping learner history (FEAT-007 assess only adds) (discovered during: FEAT-007 spec, D2)
- [ ] Inline Markdown (code spans, emphasis) in question prompts, options and flashcards, rendered through the reader's mdast renderer; they are plain text in the MVP (discovered during: FEAT-010 spec, D13)
- [ ] Pause the questions that test a beat while that beat has an open "incorrect" report, not only questions reported directly (discovered during: FEAT-010 spec)
- [ ] Show each rating button's next interval ("Good · 3 d") in the review session (discovered during: FEAT-010 spec, TASK-010)
- [ ] A "Day starts at" control in Settings for `dayStartsAtHour` (the API accepts it and streaks honour it, but the shell has no control) (discovered during: FEAT-010 implementation, docs)
- [ ] Stale flashcards: detect a card whose cheat-sheet row text changed after `rig author --regenerate` or `rig refresh` (for example by recording the row's hash when the card is made) and offer to regenerate it (discovered during: FEAT-007 spec)
- [ ] A header badge for jobs awaiting Keep or Revert, and a bulk "Keep all" in job history (discovered during: FEAT-011 spec)
- [ ] `rig changes <job-id> [--json]`: print a job's per-commit diff in the CLI, matching the shell's Changes view (discovered during: FEAT-011 spec, D1)
- [ ] "Save as a calibration case" from a graded boss attempt in the shell: copy the answer into the rig's `calibration/<scenario>.yaml` with the learner's own hand grade (needs a deterministic op that commits) (discovered during: FEAT-012 spec)
- [ ] "Disagree with this grade": a report on a mentor grade, tied to the grade's job, so disputed grades can become calibration cases (discovered during: FEAT-012 spec)
- [ ] Quest eligibility that ignores retired, flagged and unavailable-rig review items, so a review quest is never impossible (discovered during: FEAT-013 spec, D7)
- [ ] "Review ahead": let a review run take cards due soon when nothing is due, which would also keep review quests achievable (discovered during: FEAT-013 spec)
- [ ] Persist open personal-best replays (or sign their ids) so a server restart doesn't expire them (discovered during: FEAT-013 spec, D11)
- [ ] FEAT-016: read the `pnpm check vocabulary` banned-word list from one source shared with `skills/learn-rig-voice/references/vocabulary.md` (or test that they match), so the skill and the check cannot drift (discovered during: FEAT-021 spec, TASK-006)
- [ ] Show "Coach {name}" on Home's course cards: add the manifest mentor name to the rig list summary (`rigSummarySchema`) so cards need no per-course detail request; the prototype shows it, FEAT-017 leaves it out to keep the API unchanged (discovered during: FEAT-017 spec, TASK-006)
- [ ] "Continue" could resume a partly read lesson (last `layer_read` without answers) instead of always offering the next unseen topic; needs a small `/api/today` addition (discovered during: FEAT-017 spec, TASK-006)
- [ ] Generate Linux baselines for the shell screenshots in `e2e/visual.spec.ts`: `scripts/ui-baselines.sh` installs only Storybook and Playwright, so it needs a variant that builds the CLI and server (native PTY) and runs `--project=chromium e2e/visual.spec.ts --update-snapshots`. Until then the spec skips each screenshot without a baseline (discovered during: FEAT-017 implement, TASK-008)
- [ ] Show which depths of a topic the learner has read in the course map's peek panel ("Overview: read · Working knowledge: ready"), as the prototype does; `/api/rigs/:rig/mastery` returns one state per topic, so it needs a per-depth read flag from `layer_read` events (discovered during: FEAT-018 spec, TASK-003)
- [ ] Mark read depths in the lesson's depth switcher (a check on each depth already read); needs the same per-depth read flag as the peek panel item above (discovered during: FEAT-019 spec, TASK-004)
- [ ] The How it works walkthrough pulses the current step with `animation: … infinite` while it plays (vendored visual-explainer CSS), against plan §8 ("nothing loops forever outside the rank character"); ask upstream for a finite pulse, or stop it in `themePage` post-processing (discovered during: fix ux-redesign-review, REV-012)
- [ ] `e2e/journey.spec.ts` "celebrates a rank once … in dark" timed out waiting for the level-up dialog once in a full 8-worker run, then passed 8 of 8 alone; watch for load-related flakiness in the level-up hold (discovered during: fix ux-redesign-review)
- [ ] Compare two drafts of a course plan and show what changed (discovered during: planning research_build)
- [ ] Depth per topic instead of per chapter, if courses turn out to need it (discovered during: planning research_build)
- [ ] Collect several plan edits on the plan page and save them together as one change; FEAT-028 saves each edit as its own task (discovered during: FEAT-028 spec)
- [ ] Add a folder of notes or an MCP server as a source from the app; the new-course form offers only sources registered on the command line (discovered during: FEAT-029 spec)
- [ ] Choose the folder for your courses in Settings; today only `rig config set library` changes it (discovered during: FEAT-029 spec)
- [ ] Change a topic's or chapter's title or summary on an approved course without changing its id; today only a topic's title can change, and only together with a new id (discovered during: FEAT-030 spec)

## Security

- [ ] Evaluate a high-severity CI audit gate and automated dependency security updates (discovered during: plan review, ongoing practice)
- [ ] Remove the scoped parser override once Tailwind Typography selects a patched version itself (discovered during: REV-004)
- [ ] Recheck Drizzle's dev-only esbuild exception by 2027-03-18 or when drizzle-kit 1.0 is stable, whichever comes first (discovered during: REV-005)
- [x] A command to edit a rig's source policy safely (add or remove web domains, local and MCP ids, with validation and a commit), which can also apply the Designer's suggested domains; today the user edits `rig.yaml` by hand (discovered during: FEAT-005 spec) — done for sites as `rig plan edit --allow-site/--block-site` in FEAT-025
- [ ] A command to add or remove the local folders and MCP servers a course uses, with validation and a commit; today the user edits `rig.yaml` by hand (discovered during: FEAT-025)
- [ ] Rig trust prompt: the first op on a rig registered via `rig add` from outside the library shows its source policy and asks for confirmation (discovered during: plan_critic)
- [ ] Let the user mark an MCP source in their registry as public, so open-web research may use it; until then every MCP source counts as private (discovered during: planning research_build)
- [ ] Use learn-rig's own address-checked page tool instead of the agent's web tool in lesson and refresh runs too, if FEAT-023 adopts it for research (discovered during: plan_critic)
- [ ] Let the user allow an approved site on a private network (a company wiki), or a VPN that answers every name with a reserved address, for the runner's own reads; from FEAT-023 on both are refused (discovered during: FEAT-023 spec)
- [ ] Run `pnpm test:live` at the end of all features, including the two open-web cases (case 9) that have never run, and record the results in `packages/runner/src/adapters/claude-code/ISOLATION.md`. If the long page arrives as an error, lower `PAGE_TOOL_MAX_CHARS`. Uses the Claude allowance: ask first (discovered during: FEAT-023 TASK-008, deferred by the user on 2026-12-23)
- [ ] Check with the live isolation test whether lesson and refresh runs can read Claude Code's built-in list of preapproved documentation sites without those sites being approved for the course; deny them or record the result in `ISOLATION.md` (discovered during: FEAT-025 spec)
- [ ] Clean up staging folders that a killed command-line run leaves in the OS temp folder; for `rig new` they hold the interview answers (discovered during: FEAT-029 spec, DEVIATION 3)
- [ ] Selecting **Continue** at the moment a build pauses can answer `409 build_running`, because the page shows the pause just before the old process has ended; a second click works. Let the server wait for a build that is ending, or enable the button once the task is final (discovered during: FEAT-029 TASK-010, in FEAT-027 code)
- [ ] After a build pauses or ends, the course page can show the last lessons without a link for up to 30 seconds: the paused state is saved before the server has reloaded the course, and `useActiveBuilds` then asks again only every 30 seconds. Save the state after the reload, or ask again soon after a build stops. It also makes `e2e/plan.spec.ts` "changes a plan, undoes it…" fail often (at least 5 of 12 local runs on 2026-12-24) (discovered during: FEAT-030 end-to-end tests)
- [ ] `apps/server/test/ws.test.ts` "from the app streams its parts until it ends" waits for exactly one `child` message and failed once in a full run when a second had already arrived; wait for at least one (discovered during: FEAT-030 final check)
- [x] At 320 px wide the journey chip covers part of the header's **Review** link (discovered during: FEAT-029 TASK-010 screenshots) — fixed in ui-simplify
- [x] One simple progress page for creating, building and tasks: steps that open for details, with the agent, model, limits and time, and a clear way back (discovered during: ui-simplify, user request) — done in FEAT-031
- [ ] Show token use for a task once the agent runs through an SDK; until then the app shows time, never a dollar cost (discovered during: FEAT-031, user decision on 2026-12-24)
- [ ] Let the learner choose a thinking level for a task (discovered during: FEAT-031)
- [x] Plan questions: a question with its answer box, answers kept locally, and one **Update the plan** button that sends them together; a labelled **Edit** instead of the menu icon (discovered during: ui-simplify, user request) — done in plan-questions
- [x] Add a source folder from the create-course form instead of the command line (discovered during: ui-simplify, user request) — done in add-source-folder
- [ ] Make Git truly optional for a course. Every operation commits, and Undo needs those commits, so this needs an architecture decision first. Never turn Git on by itself (discovered during: ui-simplify, user decision on 2026-12-24)
- [ ] In a language course, the research agent fills the familiar side with pages that teach the learner's own language to foreigners; tell the `research` skill to add a familiar-side page only when it explains a difference the learner needs, then check with a real run (discovered during: FEAT-024 TASK-012)

## Performance

- [ ] The API body limit is 64 KiB, so a 20 000-character Arena answer in a script that needs 3–4 bytes per character can hit 413 before the answer limits apply; raise the limit for the submissions route or count bytes in the answer schema (discovered during: FEAT-012 TASK-008)

- [ ] Support whole-layer replays beyond 50 questions if the replay event format is extended (discovered during: FEAT-013 implementation, TASK-008).
