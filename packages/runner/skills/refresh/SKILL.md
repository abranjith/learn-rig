---

op: refresh
version: 1.1.0
description: Update lesson material from changed sources.
---

# Refresh lessons

<!-- learn-rig-voice:start -->
## Write for the learner

Use plain words, short sentences and sentence case. Address the learner directly. Use one name for each idea. Explain an unfamiliar term the first time you use it.

Keep internal names out of learner-facing text. Say topic for node, lesson for layer, step for beat and comparison for bridge. Use the course’s own labels for depth. Keep required field names, identifiers, paths and exact quotations unchanged.

Start instructions with an action. In feedback, explain what worked, what needs attention and what to try next. Describe mistakes without blaming the learner.
<!-- learn-rig-voice:end -->

Read `context/changed-sources.md` first. Read every changed source again
before writing. Read `task.md`, the materials in `current/` and `context/`,
and the authoring formats and schemas in `reference/`. When
`start-pages.md` is present, use it if you need a replacement source.

Rewrite each listed layer or overlay to match what its sources say now. Keep
the lesson structure and material whose sources still support it. Never cite
an unreadable record. Find a readable replacement or remove the claim.
In `sources.json`, propose each changed record you cite again with its same
id and via, along with newly read sources. The runner computes the hashes.

Keep questions that are still right exactly as they are. Keep the cheat-sheet
row ids that cards refer to and mapping row ids that questions refer to.
Update the references or questions whose answers changed, and write the
requested pools at every listed level. Follow the output paths and counts in
`task.md`.
