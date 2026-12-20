# Finite Explore spaces

Meaningful variable inputs require a meta scenario with `explore:true`. Build returns `{explore:{controls,initial,states,disabledStates?,maxStates?},views?}`. Each state is a caption/frame/aside snapshot computed in Node. The browser selects data; it never executes models. See the complete [authoring module](authoring.md).

Controls are `{id,label,kind,options:[{value,label}]}`. Values are nonempty strings without comma or pipe. single chooses one option; steps chooses an ordered option through slider/step navigation; multi chooses a subset with optional integer min (default zero). initial contains exactly all control IDs, arrays for multi and strings otherwise, and must name an enabled state.

Canonical keys join control values in declared control order with `|`; multi joins values in declared option order with `,`. Members a,b and mode ring yield `a,b|ring`, never `b,a|ring`. Empty multi produces an empty component. Every legal combination appears exactly once in states or disabledStates with a visible reason. Missing/malformed keys, overlaps and invalid initial values fail validation. Disabled transitions explain why, minimums prevent invalid deselection, and Reset returns to initial. URL keys are percent-encoded; see [embedding](embedding.md).

Default enabled-state budget is 64; exceeding it warns and fails strict validation. Use an explicit positive maxStates override only with a justified size/usability review. Reduce inputs when the Cartesian space grows too large. Gzip/HTML budgets still apply. Browser-side computation and unbounded controls are outside this contract.
