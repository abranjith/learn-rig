# Connect a calendar with OAuth 2.0

MeetPlan uses Authorization Code with S256 PKCE. Native credential pockets show why the password stays with the provider and how codes, verifiers and tokens differ. Guided approved, denied and intercepted paths retain real URL encoding, S256 hashes, byte lengths, messages and outcomes. Explore varies PKCE and code leakage; inspect redemption for exact checks and HTTP text. Credentials/events are deterministic fixtures with no network or real accounts.

From the `visual-explainer` directory:

```sh
node scripts/validate.mjs examples/oauth2/scene.mjs --strict
node scripts/render.mjs examples/oauth2/scene.mjs --out examples/oauth2/oauth2.html
node scripts/smoke.mjs examples/oauth2/oauth2.html --screenshots output/oauth2-shots
```

Open the generated page at `oauth2.html#approved/1` for the approved flow or `oauth2.html#explore/on%7Cno/sel=redemption` to explore redemption. Follow the picture, inspect an object by click/touch or Tab/Enter, and close with Escape. About contains assumptions/sources and Guided steps contains every guided caption, including without JavaScript. See [delivery](../../references/embedding.md).
