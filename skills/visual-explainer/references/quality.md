# Quality gate

The central picture should explain the mechanism before its caption is read. Readers must inspect exact values, vary meaningful inputs and understand the change. Require deterministic computed state, credible sources, explicit simplifications, real narrow geometry and zero strict warnings.

Reject these anti-slop patterns:

1. Generic boxes labeled "Client", "Server", "Data" moving tokens "Request"/"Response".
2. Explanations restating the label ("client sends request to server").
3. Placeholder/rounded-looking numbers (`1000 bytes`, `seq 1`) where real ones can be computed.
4. "Simplified" with no stated simplification.
5. One linear path with no state, inspector content, alternative scenario.
6. Decorative motion encoding nothing.
7. Colors changing meaning between steps or legend mismatch.

Use native objects, persistent identities, real byte layouts and computed before/after values. Put depth in [cards](cards.md), assumptions/sources in About, definitions in scene-local terms and one useful sentence in why. Caption ≤200 and why ≤130 characters. Meaningful inputs require complete [Explore](explore.md) spaces.

Strict validate, independently render twice and smoke every step/state. Review actual 390px/1440px, light/dark, reduced and normal motion in Chromium, Firefox and WebKit. Verify Next, direct links/history, controls/reset, card values, field↔byte highlighting, Tab/Enter/Escape/touch, coherent selection after scenario/layout changes, overflow, labels and SVG font attributes. Output requests nothing external and logs no errors. JS-disabled output exposes About and all guided text; unsupported gzip decompression explains the limitation visibly.

Screenshots supplement assertions and technical fingerprints. Follow [charts](charts.md) for numeric pictures and [embedding](embedding.md) for delivery. Exactly seven maintained examples: consistent-hashing, oauth2, http2, cdn-cache, udp, quicksort and car-drivetrain.
