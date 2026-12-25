---

name: learn-rig-voice
description: Use when writing or reviewing learn-rig shell copy, labels, buttons, empty states, errors, toasts, aria-labels or documentation for learners.
---

# Write for the learner

Start with what the learner wants to do. Choose plain words and short sentences. Use sentence case. Give each concept one name from the [vocabulary](references/vocabulary.md). Keep internal and contract terms out of visible text and accessible names.

Put the action first on buttons. Replace “Next phase generation” with “Write the next stage”. Explain what happened and what to try next when something fails. Never blame the learner. In an empty state, say what will appear here or where to go next. Check the [examples](references/examples.md).

The CLI and developer documentation keep exact names such as `rig`, `node` and `--dry-run`. When learner documentation introduces the CLI, say “a course (a _rig_ on the command line)”.

The [content rules](references/content-voice.md) also guide lesson authors. Keep the copies in the runner instructions in sync.

## Shell copy

Put every shell string, including accessible names, in `apps/web/src/copy/`. Run `pnpm check vocabulary` to check the banned words in copy, components and stories.
