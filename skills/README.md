# Skills library

This library gives Claude Code, Codex and Pi a shared guide to learn-rig design, copy and offline visuals.

## Catalogue

| Skill                                         | Purpose                    | When agents use it         | Source                                | Version | Consumers              |
| --------------------------------------------- | -------------------------- | -------------------------- | ------------------------------------- | ------- | ---------------------- |
| [visual-explainer](visual-explainer/SKILL.md) | Offline HTML (anime-gen/3) | Explain a process visually | vendored abranjith/skillhouse@7d00201 | 1.0.0   | Claude Code, Codex, Pi |
| [learn-rig-design](learn-rig-design/SKILL.md) | Shell design               | Build UI and stories       | project                               | 1.0.0   | Claude Code, Codex, Pi |
| [learn-rig-voice](learn-rig-voice/SKILL.md)   | Plain language             | Write learner-facing copy  | project                               | 1.0.0   | Claude Code, Codex, Pi |

## Sync your copies

A fresh `pnpm install` runs `prepare`. Run `pnpm skills:sync` after editing a skill or when pnpm skips an up-to-date install. The copies in `.claude/skills`, `.agents/skills` and `.pi/skills` are gitignored. Edit only the sources here.

Each target’s `.learn-rig-skills.json` lists the folders sync owns. If a hand-installed folder conflicts, move it aside before syncing. Other skills stay untouched. Personal skills can take precedence. If sync names a personal copy, move it aside or keep it at the same revision.

Use `pnpm skills:sync --check` for a read-only comparison. Run `pnpm check skills` to verify the catalogue, vendored hashes, managed copies and runner voice blocks.

## Update a vendored skill

Review the upstream installer and choose a full lowercase commit ID. Run the following command with the selected revision.

```sh
pnpm skills:update visual-explainer 7d00201e76ad5a235a2cabf5a679bdd58a962508
```

This runs Skillhouse’s installer, replaces the skill, regenerates `skills.lock.json` and syncs the copies. Windows requires Git Bash. Set `LEARN_RIG_BASH` to override its path. For offline updates append `--source <clean-checkout>` at the same commit. Update the source and version in the table, review the diff and commit the snapshot with its lock. Never patch the vendored files directly.

The old `E:\ai\skills\_backup\anime-gen-0.1.0` is superseded. Follow the [migration guide](visual-explainer/references/migrating.md) for older scenes.

## Add a project skill

Create `skills/<name>/SKILL.md` with only `name` and `description` in YAML front matter, then a non-empty body. Match the folder name with a lowercase letter followed by up to 63 lowercase letters, digits or hyphens. Write a single-line description of 1–1,024 characters. Keep every file UTF-8 text. Link the skill in a new catalogue row, run `pnpm skills:sync` and then `pnpm check skills`.

## Runner boundary

Runner agents load only the instructions packaged for their operation. This isolates them from personal and project skills. Follow the [voice-block rule](../packages/runner/skills/README.md#learner-voice) when changing learner-facing content rules.
