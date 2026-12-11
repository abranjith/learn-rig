# Paper rigs

Small, hand-written rigs that prove the Rig Contract works for very different subjects
(plan §7). Each subfolder that contains a rig manifest is a paper rig.

- **Validated in CI:** `pnpm validate:fixtures` runs `rig validate <rig> --json` on every
  paper rig and fails if any rig fails.
- **Exempt from the domain-term check:** subject words belong here, not in core code.
- **Added by FEAT-002:** `aws-mini`, `spanish-mini` and `swimming-mini`. Until then this folder
  holds no rigs, and `pnpm validate:fixtures` reports "0 paper rigs found".
