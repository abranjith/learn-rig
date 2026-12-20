# Shell visuals

Use [visual-explainer](../../visual-explainer/SKILL.md) during development for the first-run walkthrough (FEAT-017) and the level-up storyboard (FEAT-020). Use regular UI controls and inline SVG for everyday feedback.

Keep reviewed scene sources in apps/web/visuals/<name>/ and static output in apps/web/public/visuals/<name>/. Commit both together. Validate strictly, render twice and compare bytes. Map Paper to light and Graphite to dark. Match backgrounds to bg, cards to surface, labels to fg, focus to ring and emphasis to the tested highlighter pairs. Check both themes offline.

The shell only displays static assets. Never run the renderer at runtime or execute a course-supplied scene. Lesson use waits for FEAT-022 and its data-only format.
