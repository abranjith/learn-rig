# Start with the platform

Support current Chromium, Edge, Firefox and Safari. Keep the fallback usable. Document why the platform falls short in the feature spec before adding a JavaScript UI dependency.

| Need                        | Platform feature                                                               | Fallback                               |
| --------------------------- | ------------------------------------------------------------------------------ | -------------------------------------- |
| Selected-state styling      | `:has()` (option cards, segmented controls, filter chips)                      | None needed (baseline)                 |
| Entrance motion             | `@starting-style`, `transition-behavior: allow-discrete`                       | Appears without motion                 |
| Reveal on scroll            | `animation-timeline: view()` inside `@supports`                                | Static                                 |
| Page changes                | View Transitions API                                                           | Instant navigation                     |
| Smooth expanders            | `<details name>` exclusive accordions, `::details-content`, `interpolate-size` | Instant open                           |
| Modal surfaces              | `<dialog>` (search, level-up, confirmations)                                   | Radix dialog where focus rules need it |
| Tooltips and source cards   | `popover` + CSS anchor positioning                                             | Radix popover                          |
| Colour                      | `color-mix(in oklch, …)` for tints, `oklch()` tokens                           | Precomputed tokens                     |
| Responsive components       | Container queries (course cards, lanes, peek panel)                            | Media queries                          |
| Typography                  | `text-wrap: balance` (headings), `pretty` (body)                               | Normal wrapping                        |
| Progress rings              | SVG `stroke-dasharray` + `@property` animation                                 | Static ring                            |
| Illustration and characters | Inline SVG animated with CSS keyframes (no SMIL)                               | Static SVG                             |

Start with the fallback style. Wrap enhanced rules in these feature queries where supported.

```css
@supports selector(:has(*)) {
  /* selected card */
}
@supports (transition-behavior: allow-discrete) {
  /* entrance with @starting-style */
}
@supports (animation-timeline: view()) {
  /* reveal */
}
@supports selector(::view-transition-old(root)) {
  /* transition styles */
}
@supports selector(details::details-content) and (interpolate-size: allow-keywords) {
  /* expand */
}
@supports selector(:modal) {
  /* dialog backdrop */
}
@supports selector(:popover-open) and (position-anchor: --source) {
  /* source card */
}
@supports (color: color-mix(in oklch, currentColor, transparent)) {
  /* tint */
}
@supports (color: oklch(50% 0 0)) {
  /* token override */
}
@supports (container-type: inline-size) {
  /* responsive panel */
}
@supports (text-wrap: balance) {
  /* heading */
}
@supports (text-wrap: pretty) {
  /* paragraph */
}
@supports (stroke-dasharray: 1) {
  /* ring */
}
@supports (animation-name: appear) {
  /* SVG keyframes */
}
```

Check document.startViewTransition, dialog.showModal, showPopover and CSS.registerProperty before using those APIs. Allow independent details panels when exclusive grouping is unavailable. Unsupported at-rules can be ignored safely when the base state is visible.
