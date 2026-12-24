# Choose a control

Use Switch for a persistent on/off setting, SegmentedControl for a few short mutually exclusive choices, ChoiceCard when each option needs explanation and RadioGroup for a single choice from a visible list.

Use the Icon registry for Lucide glyphs. Give IconButton an explicit aria-label every time. Add a tooltip only when the icon is unclear. See components/README.md for local component conventions.

## Components

- `appendix-section.tsx` — Disclose supporting information under a short hint.

- `badge.tsx` — Show one status.
- `breadcrumb.tsx` — Link to ancestors.
- `button.tsx` — Run an action.
- `card.tsx` — Group related content.
- `checkbox.tsx` — Select independent options.
- `choice-card.tsx` — Compare options with descriptions.
- `collapsible.tsx` — Disclose optional content.
- `command.tsx` — Search and choose commands.
- `dialog.tsx` — Request focused input.
- `dropdown-menu.tsx` — Group secondary actions.
- `filter-chips.tsx` — Narrow results to one type.
- `icon-button.tsx` — Offer a compact named action.
- `input.tsx` — Edit one line.
- `kbd.tsx` — Display a shortcut.
- `label.tsx` — Name a field.
- `modal-dialog.tsx` — Open a native modal dialog.
- `popover.tsx` — Show anchored detail.
- `progress.tsx` — Show completion.
- `radio-group.tsx` — Choose one listed option.
- `scroll-area.tsx` — Constrain overflow.
- `search-field.tsx` — Open search from the header.
- `segmented-control.tsx` — Switch among short alternatives.
- `select.tsx` — Choose from a long list.
- `separator.tsx` — Divide adjacent groups.
- `sheet.tsx` — Show a side panel.
- `skeleton.tsx` — Reserve space while loading.
- `switch.tsx` — Change a setting immediately.
- `tabs.tsx` — Navigate peer panels.
- `textarea.tsx` — Edit multiple lines.
- `toggle-group.tsx` — Group pressed controls.
- `toggle.tsx` — Press or release a toolbar action.
- `tooltip.tsx` — Clarify an unfamiliar control.
- `typography.tsx` — Set headings, body and reading text.

## Patterns

- `flow-map.tsx` — Explore connected topics by chapter with the keyboard.

- `beat-stepper.tsx` — Move through lesson steps.
- `build-indicator.tsx` — Show a build in the header.
- `build-status.tsx` — Show how a course build is doing, with its controls.
- `change-list.tsx` — List what would change, by chapter, with one status each.
- `depth-switcher.tsx` — Switch a topic between its written depths.
- `diff-view.tsx` — Compare edits.
- `follow-up-question.tsx` — Ask a related question.
- `game.tsx` — Display progress rewards.
- `hunch-prompt.tsx` — Invite a prediction.
- `job-status.tsx` — Report background progress.
- `lesson-stepper.tsx` — Show where the learner is in a lesson.
- `mapping-callout.tsx` — Highlight a mapping or caveat.
- `mastery.tsx` — Show learning state.
- `mentor-message.tsx` — Present guidance.
- `next-topic-card.tsx` — Hand off to what comes next.
- `report-issue-dialog.tsx` — Collect feedback.
- `rubric-score.tsx` — Break down a score.
- `scoreboard.tsx` — Compare your best, last time and this round.
- `search-row.tsx` — Show one search result.
- `snippet.tsx` — Highlight matching text.
- `source-popover.tsx` — Show a step's sources from its icon.
- `sources-panel.tsx` — Expose source details.
- `stage-list.tsx` — Show the stages of one longer task, with the current one.
- `task-list.tsx` — Show task completion.
- `toast.tsx` — Confirm an action, with an optional Undo that F8 reaches; give it an action hint so screen readers hear how.
- `rank-character.tsx` — Draw a learner’s plant at each rank.
- `xp-ring.tsx` — Show progress to the next level.
- `rank-ladder.tsx` — Compare plant stages.
- `streak-week.tsx` — Show the state of each day this week.
