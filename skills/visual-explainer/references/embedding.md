# Delivery, URLs and embedding

Output is one self-contained offline HTML file with inline CSS/JS and SVG. It works from file URLs or static hosting and requests nothing external. Use Chrome 80+, Firefox 113+ or Safari 16.4+ for packed output. When gzip decompression is unavailable or fails, the page visibly explains the limitation; static About and all guided text remain readable. With JavaScript disabled those static sections still expose the explanation, assumptions and sources.

```html
<iframe src="./http2.html#loss/1" title="HTTP/2 connection"
  width="100%" height="1100" sandbox="allow-scripts allow-popups"
  style="border:0"></iframe>
```

Each iframe has independent playback, inputs and selection. Give it a descriptive title and sufficient height. allow-popups permits source links. Sandboxed frames have opaque origins; same-origin host access requires an unsandboxed same-origin frame. Cross-origin hosts use URLs, not direct API calls. A strict CSP must allow the exact inline script/style hashes (including generated bootstrap blocks), or allow inline script/style for that route. Light/dark follows prefers-color-scheme; setting html data-theme to light/dark overrides the page theme.

## Real routes

Canonical guided URLs use `#<scenario>/<1-based-step>`, optionally `/sel=<shape-id>`. Explore replaces the step with its percent-encoded canonical key. Selection aliases must be declared on active shapes. Run `npm run examples` from the skill directory to generate the pages for these routes.

- HTTP/2 loss at `../examples/http2/http2.html#loss/1`
- Ring Explore at `../examples/consistent-hashing/consistent-hashing.html#explore/a%2Cb%2Cc%7Cring/sel=key-1`
- OAuth redemption at `../examples/oauth2/oauth2.html#explore/on%7Cno/sel=redemption`

Control changes, navigation and selection update history/hash; direct load, hash changes, Back and Forward resolve the same targets. Guided authored step IDs also resolve. Old query-form hashes such as `#scenario=guided&step=1&field=occupancy` work only where the shape declares that alias; the complete [authoring module](authoring.md) declares occupancy. `term` can resolve a scene-local term. Binary field aliases also need a valid block fieldAliases path. Unknown selections are ignored where supported; unknown/malformed routes leave the current page usable. Do not infer a target from prose.

## Host API

For an unsandboxed same-origin iframe after data-sg-ready becomes true:

```js
const ag = iframe.contentWindow.animeGen;
ag.go(0);              // pause and show first position, zero-based
ag.scenario('loss');   // guided scenario starts at its first step
const {scenario,cursor,count,playing} = ag.state;
```

Explore count/cursor describe enabled states in canonical sorted-key order. Scenario visits retain page-local Explore choices; Reset restores the declared initial values. Keep authored links as URLs for standalone and sandboxed delivery. Build commands and dependency boundaries are in [authoring](authoring.md).
