# Develop shared capabilities

Arbitrary topics use existing primitives and helpers; they need no topic runtime registration. Follow [authoring](authoring.md) and [pictures](pictures.md). Change the skill engine only when reusable behavior is required and development is authorized.

Pure build-time computations belong in lib and are exported by lib/index.mjs. Byte encoders require published test vectors; helpers must return deterministic data with real names, units and explanatory field descriptions. Picture helpers produce shapes, views and anchors for both layouts, preserve identity and validate exact input paths. Keep topic models in scenes rather than embedding them in the runtime.

Shared stage behavior lives in stage: validate finite JSON and references before writing output; preserve safe markup, cards, Explore completeness, packing budgets, keyboard accessibility, reduced motion, offline behavior and host routes. In the workshop checkout, add focused behavioral tests to the existing Node entry point and browser suites. Run `npm run check` from the workshop root, retaining coverage gates. Never add author HTML execution, eval/Function, browser-side models or runtime npm dependencies.
