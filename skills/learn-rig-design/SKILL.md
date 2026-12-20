---

name: learn-rig-design
description: Use when building, reviewing or restyling any learn-rig shell screen, UI component, pattern, Storybook story or visual, including settings cards and controls.
---

# Design for learn-rig

1. Give each screen one next step. Reserve the ink button for that action.
2. Show state through shape and colour with a label. Limit each item to one status chip. Keep metadata in text.
3. Let people open details on demand. Put policy, versions and sources in `<details>` or About this course.
4. Use sentence case and one word per concept. Check learn-rig-voice.
5. Keep icons quiet. Use the registry at 18–20 px and name every icon button.
6. Use motion to explain change. Stop it in calm mode and with reduced motion.
7. Start with the [web platform](references/platform-first.md). Preserve the core flow without enhancements.

## Build a screen

Pick a [pattern and controls](references/components.md) and compose them from `@learn-rig/ui`. For a notification setting, put a labelled Switch in a Card. Use [semantic tokens](references/tokens.md) for Paper and Graphite, then add [motion](references/motion.md) through tokens only. Check the [visual guide](references/visuals.md) before creating an explainer.

Add a same-named story file for each new component or pattern, including a side-by-side `Themes` story. Run the [review checklist](references/checklist.md).
