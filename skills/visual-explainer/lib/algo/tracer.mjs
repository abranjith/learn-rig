// Tracer for the algorithm kit: run the real algorithm on a tracked array and call step()
// at each meaningful moment. Each step snapshots values, item identities, counters and context.

export const MARKS = ['compare', 'swap', 'pivot', 'sorted', 'active', 'found', 'dim'];

export class Tracer {
  /**
   * @param {number[]} values initial array
   * @param {{counters?: string[]}} opts counter ids, e.g. ['comparisons', 'swaps']
   */
  constructor(values, { counters = [] } = {}) {
    this.items = values.map((v, i) => ({ id: `i${i}`, v }));
    this.counters = Object.fromEntries(counters.map(c => [c, 0]));
    this.steps = [];
    this.stack = [];
  }
  get length() { return this.items.length; }
  get(i) { return this.items[i].v; }
  set(i, v) { this.items[i] = { ...this.items[i], v }; }
  swap(i, j) { [this.items[i], this.items[j]] = [this.items[j], this.items[i]]; }
  count(name, by = 1) { if (!(name in this.counters)) throw new Error(`Tracer: unknown counter "${name}"`); this.counters[name] += by; }
  push(frame) { this.stack.push(frame); }
  pop() { this.stack.pop(); }
  /**
   * Record a step.
   * s: { line, title, explain, why?, phase?, marks?: {index: mark}, pointers?: {label: index},
   *      ranges?: [{from, to, label}], vars?: {name: value}, sorted?: number[] }
   */
  step(s) {
    this.steps.push({
      ...s,
      ids: this.items.map(x => x.id),
      values: this.items.map(x => x.v),
      counters: { ...this.counters },
      stack: this.stack.map(f => (typeof f === 'string' ? f : f.label)),
    });
  }
}
