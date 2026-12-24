# Paper rigs

Small, hand-written rigs that prove the Rig Contract works for very different subjects
(plan §7). Each subfolder that contains a rig manifest is a paper rig.

| Rig | Subject | What it proves |
|---|---|---|
| `aws-mini` | A technical subject | The richest rig: two levels, an `azure` bridge, every block kind, scenarios on both bosses, a retired node, a retired item and aliased ids (`formerly`). Planned sources, a site request and `research.yaml` (contract 1.3). No proposal. |
| `spanish-mini` | A spoken language | An `english` bridge with false friends, choice, flashcard and scenario practice, web sources from two reference domains, and the `pronunciation-drill` kind proposal. |
| `swimming-mini` | A physical skill | `citations: optional` with some uncited beats, a local-only source policy (`coaching-notes`), no bridges, `analogies: encouraged`, and the `practice-log` kind proposal. |

- **Only `aws-mini` uses Rig Contract 1.3.** The other two stay as they were, which proves that
  older rigs still validate.
- **No rig has waiting changes.** `fixtures/updates/aws-mini.yaml` holds a `pendingChangeSet` with
  everything Rig Contract 1.4 adds. Tests append it to `aws-mini`'s curriculum; it is not a rig.
- **Calibration cases:** `aws-mini` and `swimming-mini` each have a `calibration/<scenario>.yaml`
  (Rig Contract 1.2) with three hand-graded answers (`strong`, `partial` at exactly the pass mark,
  and `weak` with a blank section). `rig grade <rig> --calibrate` grades them and reports the
  spread against the hand grades.
- **Validate one:** `pnpm rig validate fixtures/rigs/<name>` (add `--json` for the report).
- **Validated in CI:** `pnpm validate:fixtures` runs `rig validate <rig> --json` on every
  paper rig and fails if any rig fails.
- **Must stay clean:** `packages/contract/test/paper-rigs.test.ts` asserts each rig has no
  errors and no warnings, and that together they use every registered kind.
- **Negative cases** don't live here: `packages/contract/test/negative.test.ts` breaks aws-mini
  in memory, one row per plan §9 case. Add a row there for a new rule.
- **Exempt from the domain-term check and from Biome:** subject words belong here, not in core
  code, and Biome would reflow the front matter.
