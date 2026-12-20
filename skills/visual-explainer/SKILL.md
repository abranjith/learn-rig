---
name: visual-explainer
description: Build interactive, visually native technical explainers as self-contained offline HTML from deterministic JavaScript scenes.
---

# Draw the explanation

Start with the topic's objects and the question a reader should answer. Sketch a native picture before writing prose: credentials in holders' pockets, ownership on a ring, persistent identities in bars, frames in pipe lanes, events on a timeline, or custom primitives for any topic those helpers do not fit. The generic stage accepts arbitrary topics.

1. State audience, misconception, assumptions and credible sources in one About section. Compute real technical state at build time.
2. Give persistent objects stable IDs, useful keyboard labels and cards with exact values. Author real wide and narrow geometry.
3. Write short guided snapshots: caption ≤200 characters, optional one-line why ≤130. Put depth in inspector cards, scene-local terms and About. Motion must encode change.
4. If changing an input changes the outcome, add finite Explore controls and precompute the entire legal space.
5. Validate strictly, render independently twice, smoke every step/state, then review 390px/1440px, light/dark and reduced/normal motion. Test cards, keyboard, controls, values and sources.

Read [authoring](references/authoring.md) for a complete executable module and commands; [pictures](references/pictures.md), [cards](references/cards.md), [Explore](references/explore.md), [charts](references/charts.md) and [quality](references/quality.md) define the contracts. [Embedding](references/embedding.md) covers delivery and URLs; [migration](references/migrating.md) maps v2 content; [extending](references/extending.md) explains development boundaries.

Node.js 22+ runs author modules. The skill has no runtime npm dependencies. Output contains inline CSS, SVG, data and JavaScript; it needs no server or network. Repository testing uses npm development dependencies and installed Playwright browsers.

From the `visual-explainer` directory:

```sh
node scripts/validate.mjs examples/udp/scene.mjs --strict
node scripts/render.mjs examples/udp/scene.mjs --out output/udp.html
node scripts/smoke.mjs output/udp.html --screenshots output/udp-smoke
```

Smoke traverses every guided step and enabled Explore state. On a standalone copy, install `@playwright/test` with `npm install --no-save --package-lock=false @playwright/test`, then run `npx playwright install chromium`. Smoke can also use an installed Chrome or Edge browser with Playwright. Run `npm run examples` in the skill directory to render all seven maintained examples. Use an independent output directory for new topics.

Study complete scenes for [consistent hashing](examples/consistent-hashing/scene.mjs), [OAuth](examples/oauth2/scene.mjs), [HTTP/2](examples/http2/scene.mjs), [CDN cache](examples/cdn-cache/scene.mjs), [UDP](examples/udp/scene.mjs), [quicksort](examples/quicksort/scene.mjs) and [drivetrain](examples/car-drivetrain/scene.mjs). The regeneration command writes each offline page beside its scene.

Use actual results from `lib.bytes` and `lib.algo.Tracer`/`MARKS`. For exact domain data, import a domain pack such as [examples/net](examples/net/index.mjs) (TCP, TLS 1.3, HPACK, HTTP/2, HTTP/1 builders on top of `lib.bytes`), or write a similar pack for a new domain. Models and scene code execute only in Node. Never add browser model computation, eval/Function or author HTML execution.
