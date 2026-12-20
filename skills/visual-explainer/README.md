# Visual Explainer

Skillhouse release `1.0.0`.

Build interactive technical explainers as self-contained offline HTML. Readers can step through a mechanism, inspect exact values, and vary inputs to see how outcomes change.

## Prerequisites

- **Build on Windows, macOS, or Linux.** Install Node.js 22 or newer. Scenes are JavaScript ES modules (`.mjs`). The validation and rendering commands use Node.js built-ins. Use npm for `npm run examples` and for installing the optional browser test tools. [Node.js downloads](https://nodejs.org/en/download)
- **View on any OS with a compatible browser.** Open the generated HTML directly from disk. It bundles JavaScript, CSS, and SVG and runs offline. Enable JavaScript for interactivity and use a browser with `DecompressionStream` support for gzip-packed scenes. [Browser compatibility](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream#browser_compatibility)
- **Run the optional browser smoke test.** Install `@playwright/test`. Use Playwright Chromium or set `CHROME_PATH` to a local Chrome or Edge executable. Playwright has its own OS requirements and may need extra system libraries on Linux. [Supported platforms](https://playwright.dev/docs/intro#system-requirements) · [Browser setup](https://playwright.dev/docs/browsers#install-system-dependencies)

## Usage

Use the [skill instructions](SKILL.md) with a request like this:

```text
$visual-explainer Explain consistent hashing with a guided walkthrough and an Explore control that adds or removes a server.
```

Run these commands from the skill directory to build the included UDP example:

```sh
node scripts/validate.mjs examples/udp/scene.mjs --strict
node scripts/render.mjs examples/udp/scene.mjs --out output/udp.html
```

Open `output/udp.html` in a browser. Run `npm run examples` to render all seven example pages beside their sources. The [authoring guide](references/authoring.md) has complete scene modules you can use as a starting point.
