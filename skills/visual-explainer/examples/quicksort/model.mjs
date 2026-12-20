// Quicksort (Lomuto partition) — algorithm kit example.
// The real algorithm runs under lib.algo.Tracer; every explanation is generated from live values.

export const meta = {
  kit: 'algorithm',
  id: 'quicksort',
  title: 'Quicksort, step by step — and how it goes quadratic',
  summary: 'Watch Lomuto-partition quicksort sort ten numbers: every comparison, swap and recursive call, with the code line, variables and call stack in sync. Then see what sorted input does to it, and how median-of-three fixes it.',
  audience: 'Developers who know what sorting is and want to understand quicksort\'s behavior, not just its average-case complexity',
  misconception: 'Quicksort is O(n log n). Only on average: a bad pivot on already-sorted input makes it O(n²).',
  scenarios: [
    { id: 'random', label: 'Shuffled input', description: 'A typical input: pivots split ranges fairly evenly, so recursion stays shallow.' },
    { id: 'sorted', label: 'What if the input is already sorted?', tone: 'red', description: 'The last element is always the largest, so every partition peels off just one element: 45 comparisons and recursion 10 levels deep.' },
    { id: 'median3', label: 'Fix: median-of-three pivot', tone: 'green', description: 'Same sorted input, but the pivot is the median of a[lo], a[mid] and a[hi]. Splits become balanced again.' },
  ],
  assumptions: [
    'Uses the Lomuto partition scheme with the last element as pivot (CLRS style); Hoare partitioning makes fewer swaps.',
    'Comparisons count only element-vs-element comparisons (a[j] < pivot and median-of-three checks), not loop-bound checks.',
    'Swaps are counted even when i === j (a no-op swap), because the code performs them.',
  ],
  sources: [
    { title: 'Cormen et al., Introduction to Algorithms, ch. 7 (Quicksort)', url: 'https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/' },
    { title: 'Sedgewick & Wayne, Algorithms 4e — 2.3 Quicksort', url: 'https://algs4.cs.princeton.edu/23quicksort/' },
  ],
};

export const SHUFFLED = [38, 27, 43, 3, 9, 82, 10, 61, 55, 19];
export const SORTED = [3, 9, 10, 19, 27, 38, 43, 55, 61, 82];

const CODE_LOMUTO = [
  'function quickSort(a, lo, hi) {',
  '  if (lo >= hi) return;',
  '  const p = partition(a, lo, hi);',
  '  quickSort(a, lo, p - 1);',
  '  quickSort(a, p + 1, hi);',
  '}',
  '',
  'function partition(a, lo, hi) {',
  '  const pivot = a[hi];',
  '  let i = lo;',
  '  for (let j = lo; j < hi; j++) {',
  '    if (a[j] < pivot) {',
  '      swap(a, i, j);',
  '      i++;',
  '    }',
  '  }',
  '  swap(a, i, hi);',
  '  return i;',
  '}',
];
const CODE_MEDIAN = [
  ...CODE_LOMUTO.slice(0, 8),
  '  const mid = (lo + hi) >> 1;',
  '  if (a[mid] < a[lo]) swap(a, lo, mid);',
  '  if (a[hi] < a[lo]) swap(a, lo, hi);',
  '  if (a[mid] < a[hi]) swap(a, mid, hi);',
  '  const pivot = a[hi];  // median of three',
  ...CODE_LOMUTO.slice(9),
];

export default function build({ scenario, lib, pattern, pivot: rule }) {
  const median = rule ? rule === 'median3' : scenario === 'median3';
  const input = pattern ? INPUTS[pattern] : scenario === 'random' ? SHUFFLED : SORTED;
  const code = median ? CODE_MEDIAN : CODE_LOMUTO;
  const off = median ? 4 : 0; // line shift inside partition()
  const L = { guard: 2, call: 3, left: 4, right: 5, m3: 12, pivot: 9 + off, loop: 11 + off, cmp: 12 + off, swap: 13 + off, final: 17 + off, ret: 18 + off };

  const t = new lib.algo.Tracer(input, { counters: ['comparisons', 'swaps'] });
  const n = t.length, sorted = new Set();
  let maxDepth = 0;
  const base = (lo, hi) => { const m = {}; for (let k = 0; k < n; k++) { if (sorted.has(k)) m[k] = 'sorted'; else if (k < lo || k > hi) m[k] = 'dim'; } return m; };
  const seg = (lo, hi) => `a[${lo}..${hi}]`;

  function partition(lo, hi) {
    const phase = `Partition ${seg(lo, hi)}`;
    if (median) {
      const mid = (lo + hi) >> 1; const before = [t.get(lo), t.get(mid), t.get(hi)]; const s0 = t.counters.swaps;
      t.count('comparisons'); if (t.get(mid) < t.get(lo)) { t.swap(lo, mid); t.count('swaps'); }
      t.count('comparisons'); if (t.get(hi) < t.get(lo)) { t.swap(lo, hi); t.count('swaps'); }
      t.count('comparisons'); if (t.get(mid) < t.get(hi)) { t.swap(mid, hi); t.count('swaps'); }
      t.step({ line: L.m3, phase, title: `Median of three: ${before.join(', ')} → pivot ${t.get(hi)}`,
        explain: `Look at the first, middle and last elements (a[${lo}]=${before[0]}, a[${mid}]=${before[1]}, a[${hi}]=${before[2]}). Three comparisons and ${t.counters.swaps - s0 === 0 ? 'no swaps' : t.counters.swaps - s0 === 1 ? 'one swap' : `${t.counters.swaps - s0} swaps`} put their median, **${t.get(hi)}**, into a[${hi}] where the Lomuto loop expects the pivot.`,
        why: 'On sorted input the median is near the middle of the range, so the split is roughly half/half instead of everything-but-one.',
        marks: { ...base(lo, hi), [lo]: 'compare', [mid]: 'compare', [hi]: 'pivot' }, pointers: { lo, mid, hi }, ranges: [{ from: lo, to: hi, label: 'partition' }], vars: { lo, hi, mid, pivot: t.get(hi) } });
    }
    const pivot = t.get(hi);
    let i = lo;
    const unbalanced = scenario === 'sorted';
    t.step({ line: L.pivot, phase, title: `Pivot = a[${hi}] = ${pivot}`,
      explain: `Partition ${seg(lo, hi)} around the last element, **${pivot}**. Everything smaller will end up to its left, everything else to its right. \`i\` marks where the next "smaller" element goes.`,
      why: unbalanced ? `The range is sorted, so ${pivot} is its **maximum**. Every element will land on the left: a ${hi - lo} | 0 split, the worst possible.` : undefined,
      marks: { ...base(lo, hi), [hi]: 'pivot' }, pointers: { i, hi }, ranges: [{ from: lo, to: hi, label: 'partition' }], vars: { lo, hi, pivot, i } });
    for (let j = lo; j < hi; j++) {
      t.count('comparisons');
      const v = t.get(j);
      const ranges = [{ from: lo, to: hi, label: 'partition' }];
      if (v < pivot) {
        const noop = i === j; t.swap(i, j); t.count('swaps');
        const left = { from: lo, to: i, label: '< pivot' };
        i++;
        t.step({ line: L.swap, phase, title: noop ? `${v} < ${pivot}: swap a[${j}] with itself` : `${v} < ${pivot}: swap a[${i - 1}] ↔ a[${j}]`,
          explain: noop
            ? `a[${j}] = ${v} is smaller than the pivot, and it is already the first slot of the "≥ pivot" region (i = j = ${j}), so the swap does nothing. Then \`i\` advances to ${i}.`
            : `a[${j}] = ${v} is smaller than the pivot ${pivot}, so it belongs on the left. Swap it with a[${i - 1}] (the first element of the "≥ pivot" region), then advance \`i\` to ${i}.`,
          learning: { changes: [noop ? `${v} stays at index ${j}; the boundary i advances to ${i}.` : `${v} moves from index ${j} to ${i - 1}; the boundary i advances to ${i}.`] },
          marks: { ...base(lo, hi), [i - 1]: 'swap', [hi]: 'pivot', ...(noop ? {} : { [j]: 'swap' }) }, pointers: { i, j }, ranges: [ranges[0], left, ...(j >= i ? [{ from: i, to: j, label: '≥ pivot' }] : [])],
          vars: { lo, hi, pivot, i, j, 'a[j]': v } });
      } else {
        t.step({ line: L.cmp, phase, title: `${v} ≥ ${pivot}: leave it`,
          explain: `a[${j}] = ${v} is not smaller than the pivot ${pivot}, so it stays where it is and joins the "≥ pivot" region. \`i\` stays at ${i}.`,
          marks: { ...base(lo, hi), [j]: 'compare', [hi]: 'pivot' }, pointers: { i, j }, ranges: [ranges[0], ...(i > lo ? [{ from: lo, to: i - 1, label: '< pivot' }] : []), { from: i, to: j, label: '≥ pivot' }],
          vars: { lo, hi, pivot, i, j, 'a[j]': v } });
      }
    }
    t.swap(i, hi); t.count('swaps'); sorted.add(i);
    t.step({ line: L.final, phase, title: `Pivot ${pivot} lands at index ${i} — final position`,
      explain: `Swap the pivot from a[${hi}] into a[${i}], the boundary. Everything left of it is smaller, everything right is ≥ ${pivot}. **Index ${i} is now sorted for good**; it is never touched again.`,
      why: `Split: ${i - lo} element(s) left, ${hi - i} right.${i - lo === 0 || hi - i === 0 ? ' One side is empty — this partition did ' + (hi - lo) + ' comparisons to fix only one element.' : ''}`,
      learning: { changes: [`Pivot ${pivot} reaches its final index ${i}, leaving ${i - lo} smaller items on the left and ${hi - i} items on the right.`] },
      marks: { ...base(lo, hi), [i]: 'sorted', [hi]: i === hi ? 'sorted' : 'swap' }, pointers: { i }, ranges: [...(i > lo ? [{ from: lo, to: i - 1, label: '< pivot' }] : []), ...(i < hi ? [{ from: i + 1, to: hi, label: '≥ pivot' }] : [])],
      vars: { lo, hi, pivot, i, return: i } });
    return i;
  }

  function quickSort(lo, hi, depth) {
    maxDepth = Math.max(maxDepth, depth);
    t.push(`quickSort(lo=${lo}, hi=${hi})`);
    if (lo >= hi) {
      if (lo === hi) sorted.add(lo);
      t.step({ line: L.guard, phase: 'Recursion', title: lo === hi ? `Base case: ${seg(lo, hi)} has one element` : `Base case: empty range (lo=${lo}, hi=${hi})`,
        explain: lo === hi ? `A single element is already sorted: index ${lo} is final. Return to the caller.` : 'Nothing to sort; return immediately.',
        marks: base(lo, hi), pointers: lo === hi ? { lo } : {}, vars: { lo, hi, depth } });
      t.pop(); return;
    }
    t.step({ line: L.call, phase: 'Recursion', title: `quickSort(${lo}, ${hi}): partition ${hi - lo + 1} elements`,
      explain: `Call depth ${depth}. The range ${seg(lo, hi)} has ${hi - lo + 1} elements, so partition it around a pivot, then sort each side recursively.`,
      why: depth === 1 ? 'Each partition places exactly one element (the pivot) in its final position and splits the rest into two independent subproblems.' : undefined,
      marks: base(lo, hi), pointers: { lo, hi }, ranges: [{ from: lo, to: hi, label: `depth ${depth}` }], vars: { lo, hi, depth } });
    const p = partition(lo, hi);
    t.step({ line: L.left, phase: 'Recursion', title: `Recurse left: ${p - 1 >= lo ? seg(lo, p - 1) : 'empty'}`,
      explain: `Sort the ${p - lo} element(s) left of the pivot. The right side waits on the call stack.`,
      marks: base(lo, p - 1), pointers: { p }, ranges: p - 1 >= lo ? [{ from: lo, to: p - 1, label: 'left' }] : [], vars: { lo, hi, p, depth } });
    quickSort(lo, p - 1, depth + 1);
    t.step({ line: L.right, phase: 'Recursion', title: `Recurse right: ${p + 1 <= hi ? seg(p + 1, hi) : 'empty'}`,
      explain: `Left side done. Now sort the ${hi - p} element(s) right of the pivot.`,
      marks: base(p + 1, hi), pointers: { p }, ranges: p + 1 <= hi ? [{ from: p + 1, to: hi, label: 'right' }] : [], vars: { lo, hi, p, depth } });
    quickSort(p + 1, hi, depth + 1);
    t.pop();
  }

  t.step({ line: 1, phase: 'Start', title: `Sort ${n} numbers`, explain: `Input: [${input.join(', ')}]. Call \`quickSort(a, 0, ${n - 1})\`.`,
    why: scenario === 'random' ? undefined : 'This input is already sorted — the easiest case for many algorithms, but the worst for last-element-pivot quicksort.', marks: {}, pointers: {}, vars: {} });
  quickSort(0, n - 1, 1);
  t.step({ line: 1, phase: 'Done', title: 'Sorted', explain: `Result: [${t.items.map(x => x.v).join(', ')}]. ${t.counters.comparisons} comparisons, ${t.counters.swaps} swaps, maximum recursion depth ${maxDepth}.`,
    why: `For n = ${n}, n·log₂n ≈ ${Math.round(n * Math.log2(n))} and n(n−1)/2 = ${n * (n - 1) / 2}. Compare the comparison count with these two bounds across scenarios.`,
    marks: Object.fromEntries([...Array(n).keys()].map(k => [k, 'sorted'])), pointers: {}, vars: {} });

  const c = t.counters;
  // Teaching reads the captured trace; it never executes a second sorting pass.
  const firstPivot = t.steps.find(s => s.vars.pivot !== undefined).vars.pivot;
  const teaching = {
    participants: [
      { id: 'pivot-role', name: 'Pivot', role: 'Reference value for one partition', technicalName: 'pivot', purpose: 'The [[term:pivot|pivot]] divides one range into smaller values and the rest.', binding: { kind: 'algorithm', roleId: 'pivot', mark: 'pivot' } },
      { id: 'boundary-role', name: 'Boundary pointer', role: 'Next slot for a smaller value', technicalName: 'i', purpose: '[[term:boundary|i]] separates values already known to be smaller from the remaining values.', binding: { kind: 'algorithm', roleId: 'boundary', pointer: 'i' } },
      { id: 'scan-role', name: 'Scan pointer', role: 'Item currently being tested', technicalName: 'j', purpose: '[[term:scan|j]] visits each candidate in the current range.', binding: { kind: 'algorithm', roleId: 'scan', pointer: 'j' } },
      { id: 'range-role', name: 'Active range', role: 'The subproblem being sorted', technicalName: 'lo, hi', purpose: 'The [[term:active-range|active range]] includes both endpoints lo and hi. Other ranges wait.', binding: { kind: 'algorithm', roleId: 'active-range', pointer: 'lo' } },
      { id: 'sorted-role', name: 'Sorted region', role: 'Items already in their final positions', purpose: '[[term:sorted-region|Green items]] will never move again, even when they are not adjacent.', binding: { kind: 'algorithm', roleId: 'sorted-region', mark: 'sorted' } },
    ],
    terms: [
      { id: 'pivot', name: 'Pivot', definition: 'The value used to partition a range. This Lomuto loop puts smaller values to its left and values greater than or equal to it to its right.', category: 'Quicksort roles', aliases: ['pivot'], related: ['boundary', 'active-range'] },
      { id: 'boundary', name: 'Boundary pointer', definition: 'i is the next slot for a smaller value. After a successful comparison and swap, i advances by one.', category: 'Quicksort roles', aliases: ['i'] },
      { id: 'scan', name: 'Scan pointer', definition: 'j identifies the candidate tested against the pivot. It scans from lo through hi − 1; hi holds the pivot.', category: 'Quicksort roles', aliases: ['j'], related: ['pivot'] },
      { id: 'active-range', name: 'Active range', definition: 'The inclusive subarray from lo to hi handled by one recursive call. A call with lo greater than hi is empty.', category: 'Quicksort roles', aliases: ['lo', 'hi'] },
      { id: 'sorted-region', name: 'Sorted region', definition: 'Indices whose items have reached their final sorted positions. They need not form a single contiguous range.', category: 'Quicksort roles' },
      { id: 'comparison', name: 'Comparison', definition: 'A test of two element values. This trace counts candidate-versus-pivot tests and median-of-three tests, while excluding loop-bound checks.', category: 'Trace quantities', related: ['pivot'] },
      { id: 'swap', name: 'Swap', definition: 'An exchange of two array slots. This trace counts an executed swap even when both indices are equal and no item moves.', category: 'Trace quantities' },
      { id: 'recursion', name: 'Recursive call', definition: 'A call that sorts a smaller subproblem using the same function. The call stack remembers waiting work; empty and single-item ranges return immediately.', category: 'Quicksort roles', related: ['active-range'] },
      ...(median ? [{ id: 'median-three', name: 'Median of three', definition: 'Choose the middle-valued item among the first, middle and last positions as pivot. This improves this sorted-input example but does not guarantee balanced partitions for every input.', category: 'Pivot choice', related: ['pivot', 'comparison'] }] : []),
    ],
  };
  teaching.terms.forEach(term => { term.sourceRefs = [0, 1]; });
  const steps = t.steps.map((s, index) => {
    const v = s.vars, terms = [];
    if (v.pivot !== undefined) terms.push({ termId: 'pivot', purpose: 'Compare candidates with this partition’s reference value.', example: `pivot = ${v.pivot}; lo = ${v.lo}, hi = ${v.hi}.` });
    if (v.i !== undefined) terms.push({ termId: 'boundary', purpose: 'Locate the next slot for a smaller item.', example: `i = ${v.i}${v.pivot !== undefined ? `; pivot = ${v.pivot}` : ''}.` });
    if (v.j !== undefined) terms.push({ termId: 'scan', purpose: 'Identify the candidate tested in this recorded step.', example: `j = ${v.j}; tested value = ${v['a[j]']}; pivot = ${v.pivot}.` });
    if (v.lo !== undefined) terms.push({ termId: 'active-range', example: `lo = ${v.lo}, hi = ${v.hi}; ${Math.max(0, v.hi - v.lo + 1)} items in this call.` });
    const finalIndices = Object.entries(s.marks).filter(([, mark]) => mark === 'sorted').map(([i]) => Number(i));
    terms.push({ termId: 'sorted-region', purpose: 'Final positions need not be adjacent.', example: finalIndices.length ? `Final indices: ${finalIndices.join(', ')}.` : 'No positions are final yet.' },
      { termId: 'comparison', example: `${s.counters.comparisons} element comparisons so far.` },
      { termId: 'swap', example: `${s.counters.swaps} executed swaps so far, including swaps with the same index.` },
      { termId: 'recursion', example: `${s.stack.length} waiting/active call frames in this snapshot.` });
    if (median && s.line === L.m3) terms.push({ termId: 'median-three', example: `Positions ${v.lo}, ${v.mid}, ${v.hi}; chosen pivot ${v.pivot}.` });
    const summary = index === 0
      ? `A [[term:pivot|pivot]] is a reference value: smaller items go left. The first partition will use ${firstPivot} in the [[term:active-range|range]] 0…${n - 1}. [[term:boundary|i]] marks the next smaller slot; [[term:scan|j]] scans candidates. [[term:sorted-region|Green items]] are final.`
      : v.pivot !== undefined && s.line === L.pivot
        ? `Use [[term:pivot|pivot]] ${v.pivot} for [[term:active-range|lo…hi]] = ${v.lo}…${v.hi}. [[term:boundary|i]] starts at ${v.i}; [[term:scan|j]] will test the remaining items.` : undefined;
    const previous = t.steps[index - 1];
    const delta = previous ? [`${s.counters.comparisons - previous.counters.comparisons} new element comparisons; ${s.counters.swaps - previous.counters.swaps} executed swaps since the preceding trace step.`] : [`The input contains ${n} items; no comparison or swap has run.`];
    const moment = summary ?? (median && s.line === L.m3
      ? `[[term:median-three|Median of three]] picks the middle-valued candidate, ${v.pivot}, as this partition’s pivot. It improves this input; it cannot guarantee balanced splits on every array.`
      : s.line === L.cmp || s.line === L.swap
        ? `A [[term:comparison|comparison]] tests ${v['a[j]']} against pivot ${v.pivot}. ${s.line === L.swap ? `A [[term:swap|swap]] places the smaller item before the boundary; swaps with the same index still count.` : 'It stays in the greater-or-equal region; no swap follows this test.'}`
        : s.phase === 'Done' ? `All ${n} items have final positions. The recorded run used ${s.counters.comparisons} [[term:comparison|comparisons]] and ${s.counters.swaps} [[term:swap|swaps]].`
          : s.line === L.guard ? 'A [[term:recursion|recursive call]] stops on an empty or single-item range. It returns to the waiting caller without another partition.' : undefined);
    return { ...s, learning: { ...s.learning, ...(moment ? { summary: moment } : {}), changes: [...(s.learning?.changes ?? []), ...delta], terms } };
  });
  return {
    teaching,
    code: { language: 'javascript', lines: code },
    valueLabel: 'value',
    counters: [{ id: 'comparisons', label: 'Comparisons' }, { id: 'swaps', label: 'Swaps' }],
    steps,
    stats: [
      { label: 'Comparisons', value: c.comparisons, note: `n log₂n ≈ ${Math.round(n * Math.log2(n))} · n²/2 = ${n * (n - 1) / 2}`, tone: c.comparisons >= n * (n - 1) / 2 ? 'red' : undefined },
      { label: 'Swaps', value: c.swaps },
      { label: 'Max recursion depth', value: maxDepth, note: `log₂n ≈ ${Math.log2(n).toFixed(1)}`, tone: maxDepth >= n ? 'red' : undefined },
      { label: 'Steps', value: t.steps.length },
    ],
  };
}

export const INPUTS = Object.freeze({shuffled:Object.freeze([...SHUFFLED]),ascending:Object.freeze([...SORTED]),descending:Object.freeze([...SORTED].reverse())});
/** Run sorting once at build time; journeys read captured identities, never values. */
export function journeys(steps){
 if(!steps.length)return {};
 return Object.fromEntries(steps[0].ids.map((id,initial)=>{
 const positions=steps.map(s=>s.ids.indexOf(id));
 return [id,{id,value:steps[0].values[initial],initial,final:positions.at(-1),positions,moves:positions.flatMap((p,i)=>i&&p!==positions[i-1]?[i]:[]),comparisons:steps.filter((s,i)=>s.marks[positions[i]]==='compare').length}];
 }));
}
export function buildRun({pattern='shuffled',pivot='last',lib}){
 if(!Object.hasOwn(INPUTS,pattern))throw new RangeError('Unknown input pattern');
 if(!['last','median3'].includes(pivot))throw new RangeError('Unknown pivot rule');
 const scenario=pattern==='ascending'?(pivot==='median3'?'median3':'sorted'):'random';
 const raw=build({scenario,lib,pattern,pivot});
 const steps=raw.steps.map((s,ordinal)=>({...s,id:String(ordinal+1),ordinal}));
 return {...raw,pattern,pivot,steps,journeys:journeys(steps),checkpoints:{start:0,partition:steps.findIndex(s=>s.title.startsWith('Pivot ')&&s.title.includes('lands at index')),done:steps.length-1}};
}
