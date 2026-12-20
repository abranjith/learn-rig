# Clear charts for stage explainers

Use charts to answer a concrete question. The picture must make the comparison clear before a reader opens a table or inspector. These conventions apply to every `anime-gen/3` plot, not only the drivetrain example.

## Choose a chart that matches the question

| Question | Appropriate presentation |
|---|---|
| How does one numeric quantity change with another? | A line with actual numeric x positions. Keep the supplied sample order. |
| How do several comparable curves differ? | A few directly labeled lines, or small multiples on identical axes when overlap obscures the comparison. |
| How do categories compare at one operating point? | A zero-based bar chart or an exact table; do not connect unrelated categories with a line. |
| What happens around a physical cycle? | An ordered loop, such as pressure versus volume. Sorting by x would destroy the cycle. |
| What is the value right now? | A clear reading or gauge, rather than an unnecessary chart. |

[ONS guidance](https://service-manual.ons.gov.uk/data-visualisation/chart-types/line-chart) describes small multiples as a way to reduce overlap and dependence on colour. The drivetrain uses six panels because eight overlapping lines were hard to identify.

## Visual and numerical rules

- **State the task in the title.** For example, "Compare how each gear trades torque for road speed." Add a short explanation of the comparison and any important limitation.
- **Identify each curve directly.** Every gear panel names its gear, and the curve itself is labeled. Reference lines say "Road load" and "Grip limit"; a detached list of names is insufficient. See [ONS chart elements](https://service-manual.ons.gov.uk/data-visualisation/build-specifications/chart-elements).
- **Use redundant, colorblind-safe identification.** The renderer pairs six contrasting colors with distinct dash patterns, readable labels and a selected-series tag. Color is supplementary, so grayscale and forced-colors readers retain the identities. Keep reference lines thinner and neutral.
- **Preserve true proportions.** Both axes are linear. Plot each numeric value at its actual coordinate; do not space unequal x intervals equally, smooth away model samples, or normalize individual panels. Comparable panels share both domains and tick intervals.
- **Use appropriate scales.** Magnitude comparisons such as wheel torque start at zero. Include every relevant series and current operating point. Use regular tick intervals and show the units on each axis. Explain any change in scale rather than silently changing it.
- **Keep hierarchy clear.** Titles and direct labels lead; primary curves are stronger than reference lines and gridlines. Avoid 3D, decorative fills and excessive annotation.
- **Give explicit units and provenance.** State whether data are measured, simulated or illustrative. Sources belong with the chart. Reference links must use HTTP(S), and links do not fetch anything until activated. See [ONS axes guidance](https://service-manual.ons.gov.uk/data-visualisation/guidance/axes-and-gridlines).
- **Provide a text alternative.** A short explanation and the keyboard-accessible "View chart data" table accompany every plot. Tables retain exact samples even when live readings use rounded display precision. This follows [W3C complex-image guidance](https://www.w3.org/WAI/tutorials/images/complex/).

## Drivetrain: how to read the charts

**Wheel torque versus road speed:** each of six panels shows one gear at full throttle from 1,000 to 6,500 engine rpm. All panels share a 0-250 km/h speed scale. Manual scenarios and Explore share a 0-3,000 N·m torque scale; the entire automatic scenario uses 0-6,000 N·m so converter multiplication is not hidden. Tick steps are 50 km/h and respectively 500 or 1,000 N·m. Panel heights are not independently normalized.

The gear curves show theoretical transmitted torque before tyre grip limits usable push. Grip and road load are expressed as equivalent wheel torque using the model's 0.31 m tyre radius. A filled dot appears only on the selected gear panel; it also reflects current throttle and coupling, so it can sit below a full-throttle curve or above it with converter multiplication. Neutral has a numeric reading but no falsely associated gear marker. A curve ending at 6,500 rpm is not a prediction of the car's maximum achievable speed.

Reference torque is engine torque x gear ratio x (69/17 final drive) x 0.92 efficiency. The original gear samples are unchanged. The road-load and grip references extend from their original 200 km/h limit to 250 km/h using the same build-time equations; no browser physics or new measured data is introduced.

**Engine torque versus engine speed:** the curve shows the full-throttle torque envelope. The hollow marker shows available torque at the current rpm; the filled marker shows actual torque used. Torque is not power, so its peak alone is not a recommended shift point. The wider 0-7,000 rpm and 0-250 N·m axes also accommodate idle and limiter readings.

**Cylinder pressure versus volume:** follow the ordered, closed 720-degree loop. Enclosed area is indicated work before friction. Direct labels identify full throttle, cruise and the selected Explore input. These are idealized model traces, not measured pressure records.

The values come from the embedded illustrative 2.0 L vehicle model. Each chart names that provenance and links the original textbooks for the physical relationships; the references are not presented as measurements of a particular vehicle.

## Authoring API

A plot is a build-time widget in a step or Explore state's `aside` array:

```js
{
  kind: 'plot', id: 'comparison',
  title: 'Compare the two operating curves',
  description: 'Both panels use the same linear scales.',
  layout: 'small-multiples', // omit for an overlay
  xDomain: [0, 100], yDomain: [0, 200],
  xTicks: [0, 25, 50, 75, 100], yTicks: [0, 50, 100, 150, 200],
  xLabel: 'Input (unit)', yLabel: 'Output (unit)',
  series: [
    { id: 'a', label: 'Condition A', role: 'data', labelAt: 'peak',
      points: [[0, 0], [50, 150], [100, 100]] },
    { id: 'b', label: 'Condition B', role: 'data', labelAt: 'peak',
      points: [[0, 0], [50, 100], [100, 80]] },
    { id: 'limit', label: 'Shared limit', role: 'reference', labelAt: 'end',
      points: [[0, 180], [100, 180]] }
  ],
  highlight: 'a', highlightLabel: 'Selected condition',
  markers: [{ id: 'now', label: 'Current reading', x: 50, y: 120,
              panel: 'a', symbol: 'circle' }],
  decimals: { x: 1, y: 2 },
  source: 'Computed illustrative inputs; not measured data.',
  sources: [{ title: 'Relevant primary reference', url: 'https://example.org' }]
}
```

- `layout` accepts `overlay` or `small-multiples`. Each non-reference series gets a panel in small multiples; all panels reuse the authored domains and ticks. More than three overlaid data lines produces a validation warning.
- `role` is `data` (default) or `reference`. References repeat in every panel. The renderer assigns consistent colors and dash patterns in series order.
- `labelAt` is `end` (default) or `peak`. Labels can move to avoid collisions; leader lines keep the association with the true data point. Data geometry never moves to make room for a label.
- `highlight` names a data-series panel in small multiples, and `highlightLabel` supplies its readable tag. These are build-time context values.
- Marker `panel` names the data series it belongs to in small multiples. `null` retains its numeric reading without attaching it to a panel. Omitting it on an overlay retains the normal marker; omitting it in small multiples shares that marker across panels, so specify ownership for a series-specific live point. `symbol: 'ring'` gives a hollow marker; the default is a filled `circle`.
- Coordinates and sampled cycle markers retain the shared numeric-channel binding contract. Plot layout does not execute scene or physical-model code in the browser.
- Optional `decimals.x/y` are integers from 0 to 6 for live display only. Omit them for literal readings. The data table always preserves original values.
- Supply meaningful, concise titles, descriptions, units and model provenance. Source links are validated with the same safe-scheme rule as page sources.

## Verification before accepting a chart

Check desktop and true 390px layouts in light, dark and forced-colors modes. Verify direct labels, line/text contrast, regular ticks, equal panel scales, unclipped values and genuine proportions. Inspect keyboard access to the data table and ensure its arrow keys scroll instead of advancing the scene. Test live markers, pause and state changes against source channels. Confirm charts remain unobscured when scrolling past the stage, and regenerate all maintained HTML after shared renderer changes.
