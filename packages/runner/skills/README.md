# Op skills

Each agent op's instructions live in a skill file here: `skills/<op>/SKILL.md`. The runner loads
the file with `loadSkill(op, version)` and passes its body to the agent as the run's
instructions. The agent never sees the user's own skills or settings (FEAT-003).

## Format

```text
---
op: <op name, the same as the folder>
version: <the op definition's semver version>
description: <one line: what the op asks the agent to do>
---

<instructions to the agent, in Markdown>
```

Rules:

- **One skill per op, versioned with the op.** When the instructions change in a way that
  changes the output, bump the op's version and the skill's `version` together. The loader
  refuses a skill whose `op` or `version` does not match the op definition.
- **The body is not empty and is at most 256 KiB.**
- **Skills stay domain-neutral.** They describe how to write layers, practice items and source
  records for _any_ subject; the rig supplies the subject. `pnpm check` scans this folder for
  subject words (`scripts/checks/config/domain-terms.json`).
- **Skills never name agent tools or vendors.** They describe what to read and write. The
  sandbox profile decides which tools exist.
- **Sources are proposed, never hashed by the agent.** A skill asks the agent to write
  `{ id, via, section? }` records for the sources it actually read; the runner checks each one
  against the reads it saw and computes the hash itself.
- **An unreadable source is never cited.** When the runner reports a page as unreadable (for
  example a page built by JavaScript, which has almost no text without running it), every
  content skill tells the agent to cite another page, or drop the claim.
- **Starting pages are hints, not citations.** When a rig sets `startPages`, the runner stages
  `start-pages.md` for every agent op. Every skill tells the agent to start reading there, and
  to cite only the pages it actually read.
- **Ids are suggested, never assigned.** The runner assigns new node and practice-item ids, and
  keeps the ids of unchanged items.

FEAT-005 ships the Designer's skills, `new` and `revise`. The content ops (`author`, `assess`,
`quiz`, `refresh`, `grade`) add theirs in later features; each inherits `start-pages.md`.
