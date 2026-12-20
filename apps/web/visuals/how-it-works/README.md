# How it works walkthrough

The first-run walkthrough on Home. `scene.mjs` is the source; the shell serves the rendered pages
from `apps/web/public/visuals/how-it-works/` (`light.html` for Paper, `dark.html` for Graphite).

## Re-render

```sh
pnpm visuals:render   # validate strictly, render twice, compare, then write both themes
pnpm visuals:check    # re-render and fail if the committed pages differ (part of pnpm verify)
```

The script (`scripts/visuals/cli.ts`) uses the vendored skill's own `validate.mjs` and
`render.mjs`, then maps the page's colour variables to the `--lr-*` tokens in
`packages/ui/src/themes/light.css` and `dark.css`. Re-render after changing the scene, the
themes or the vendored skill.

- Rendered with visual-explainer at commit `7d00201e76ad5a235a2cabf5a679bdd58a962508` (see
  `skills/skills.lock.json`).
- The server sends these pages a stricter policy: no network, sandboxed, framed only by the shell
  (`apps/server/src/security.ts`).
- Keep the three steps in step with the static list in
  `apps/web/src/features/home/how-it-works.tsx` and `apps/web/src/copy/home.ts`.
