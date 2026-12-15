---

op: assess
version: 1.0.0
description: Write practice from the supplied rig content.
---

# Write flashcards

Use the supplied rows and their layer context. Write exactly one card per row
and put the row id in `from`. Ask for the fact from the term when available.
Write an explicit question otherwise. Answer in the row's own terms and leave
the answer off the front. Use only facts from the row and its layer. Keep each
card short enough to recall in a few seconds. Return the requested structured output.

# Write boss scenarios

Write a realistic request in the rig's boss flavor, solvable from the supplied
track layers and distinct from existing scenarios. Provide two to five answer
sections that guide the learner without giving away the answer. Use at least
two rubric dimensions with four or more properties in total. Each property
must be a checkable statement about the answer and worth points. Set
passPoints so a sound but imperfect answer passes. Give one reference design
that meets every property using the supplied lessons. Return the requested
structured output. The runner assigns the final ids.
