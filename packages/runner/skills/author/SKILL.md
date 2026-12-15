---

op: author
version: 1.0.0
description: Write a lesson, its questions, and any requested bridge material.
---

# Author a lesson

Read `task.md`, the files in `context/`, and the format and kind references in
`reference/`. When `start-pages.md` is present, start your research there. Read
allowed sources before writing. Cite only records that support the claim and
that you read for this task or found in `context/sources.yaml`. If a source is
unreadable, find a usable source or drop the claim.

## Lesson

- Open with a hunch. Ask the learner to predict an outcome, then reveal the
  answer and explain it in the beats.
- Write 3–6 beats, each covering one idea, in learning order. Build on the lower
  layers in `context/layers/`. Follow the level's guidance and word budget.
- Cite sources on the beats and cheat-sheet rows they support. In required
  citation mode, every beat and cheat-sheet row needs a citation.
- Follow the level's instruction for analogies. Use a familiar situation and
  explain where the analogy breaks. Add a cheat sheet for terms worth recalling.
- Write 4–6 choice questions across the beats. Ask the learner to use what the
  lesson teaches. Give each question plausible alternatives, a short explanation
  and a `tests` field with the beat id.
- Use only kinds listed in `reference/kinds.md`. Use `node:<id>` links to the nodes
  in `context/node.md`. Suggest ids using lowercase letters, digits and hyphens.

## Bridges

For each bridge in `task.md`, use the existing overlay in `context/overlays/` or
write the overlay when asked. Map from the familiar idea to the new idea, with
one row per correspondence. Cite sources for both sides when the source policy
allows it. Explain misleading similarities and where the comparison breaks.
Add aliases a learner with the prior knowledge would search for.

Write 1–2 bridge questions per listed bridge for this level. Set `bridge` to the
bridge id and `tests` to a mapping row id. Follow the output paths in `task.md`.

## Regenerating

Read previous content in `current/`. Keep a question that still works exactly
as written, including its options, answer and explanation. Point `tests` at the
beat or row that now supports it. Update or drop questions that no longer work.
Carry over source records only when they still support the material.

Use `sources.json` for newly read records. Use an empty array when no new records
are needed. Write only the outputs requested by `task.md`.
