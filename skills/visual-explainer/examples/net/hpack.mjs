// HPACK (RFC 7541) encoder without Huffman coding, so header strings stay readable in hex dumps.
// Verified against RFC 7541 Appendix C.3 vectors in tests/run.mjs.
import { ascii } from '../../lib/bytes.mjs';

export const STATIC = [null, [':authority', ''], [':method', 'GET'], [':method', 'POST'], [':path', '/'], [':path', '/index.html'], [':scheme', 'http'], [':scheme', 'https'], [':status', '200'], [':status', '204'], [':status', '206'], [':status', '304'], [':status', '400'], [':status', '404'], [':status', '500'], ['accept-charset', ''], ['accept-encoding', 'gzip, deflate'], ['accept-language', ''], ['accept-ranges', ''], ['accept', ''], ['access-control-allow-origin', ''], ['age', ''], ['allow', ''], ['authorization', ''], ['cache-control', ''], ['content-disposition', ''], ['content-encoding', ''], ['content-language', ''], ['content-length', ''], ['content-location', ''], ['content-range', ''], ['content-type', ''], ['cookie', ''], ['date', ''], ['etag', ''], ['expect', ''], ['expires', ''], ['from', ''], ['host', ''], ['if-match', ''], ['if-modified-since', ''], ['if-none-match', ''], ['if-range', ''], ['if-unmodified-since', ''], ['last-modified', ''], ['link', ''], ['location', ''], ['max-forwards', ''], ['proxy-authenticate', ''], ['proxy-authorization', ''], ['range', ''], ['referer', ''], ['refresh', ''], ['retry-after', ''], ['server', ''], ['set-cookie', ''], ['strict-transport-security', ''], ['transfer-encoding', ''], ['user-agent', ''], ['vary', ''], ['via', ''], ['www-authenticate', '']];

export function integer(value, prefixBits, flags) {
  const max = (1 << prefixBits) - 1;
  if (value < max) return [flags | value];
  const out = [flags | max]; value -= max;
  while (value >= 128) { out.push((value & 127) | 128); value >>>= 7; }
  out.push(value); return out;
}
export function string(s) { const b = ascii(s); return [...integer(b.length, 7, 0), ...b]; }

/** One encoder context (one direction of one connection). */
export class Encoder {
  constructor({ maxSize = 4096 } = {}) { this.dynamic = []; this.maxSize = maxSize; }
  size() { return this.dynamic.reduce((a, [n, v]) => a + n.length + v.length + 32, 0); }
  find(name, value) {
    let exact = 0, nameIndex = 0;
    for (let i = 1; i < STATIC.length; i++) if (STATIC[i][0] === name) { if (STATIC[i][1] === value) { exact = i; break; } if (!nameIndex) nameIndex = i; }
    if (!exact) this.dynamic.forEach(([n, v], j) => { if (n === name) { if (v === value && !exact) exact = 62 + j; if (!nameIndex) nameIndex = 62 + j; } });
    return { exact, nameIndex };
  }
  insert(name, value) {
    this.dynamic.unshift([name, value]);
    while (this.size() > this.maxSize) this.dynamic.pop();
  }
  /** Encode raw bytes only (used by tests). */
  bytes(headers) { const out = []; for (const [n, v] of headers) out.push(...this.#rep(n, v).bytes); return out; }
  #rep(name, value) {
    const { exact, nameIndex } = this.find(name, value);
    if (exact) return { bytes: integer(exact, 7, 0x80), kind: 'indexed', index: exact };
    const bytes = nameIndex ? [...integer(nameIndex, 6, 0x40), ...string(value)] : [0x40, ...string(name), ...string(value)];
    this.insert(name, value);
    return { bytes, kind: 'literal', index: nameIndex };
  }
  /**
   * Write a header block into a Writer, one tree row per header, with explanations.
   * Returns stats + a table for the inspector: { plain, encoded, table, added }.
   */
  encode(w, headers) {
    const where = i => i >= 62 ? `dynamic #${i}` : `static #${i}`;
    let plain = 0; const start = w.pos; const added = [];
    for (const [name, value] of headers) {
      plain += name.length + value.length + 4; // "name: value\r\n"
      const rep = this.#rep(name, value);
      const long = value.length > 44;
      const row = `${name}: ${long ? value.slice(0, 41) + '…' : value}`;
      const full = long ? ` Full value: \`${value}\`.` : '';
      if (rep.kind === 'indexed') {
        w.raw(row, rep.bytes, `indexed ${where(rep.index)}`, `**Indexed field.** The whole pair is already in the ${rep.index >= 62 ? '**dynamic** table, learned from an earlier header block on this connection' : '**static** table of 61 common headers defined by RFC 7541'}. ${rep.bytes.length} byte instead of ${name.length + value.length + 4}.${full}`);
      } else {
        w.raw(row, rep.bytes, rep.index ? `literal, name ${where(rep.index)}` : 'literal, new name', `**Literal with incremental indexing.** ${rep.index ? `The name is referenced as ${where(rep.index)}; the value is` : 'Name and value are'} sent as length-prefixed strings (Huffman off here for readability). Both peers then insert the pair at dynamic #62, pushing older entries down.${full}`);
        added.push(name);
      }
    }
    return { plain, encoded: w.pos - start, added, table: this.dynamic.map(x => x.slice()), size: this.size() };
  }
  /** Inspector table describing the dynamic table after an encode() call. */
  static table(result, side) {
    const pct = Math.round((1 - result.encoded / result.plain) * 100);
    return {
      title: `HPACK dynamic table (${side})`,
      note: `${result.plain} B as text → ${result.encoded} B encoded (−${pct}%). Highlighted rows were added by this header block; the newest entry is always #62.`,
      columns: ['Index', 'Entry'],
      rows: result.table.map(([n, v], j) => [`#${62 + j}`, `${n}: ${v.length > 64 ? v.slice(0, 61) + '…' : v}`]),
      highlight: result.added.map((_, j) => j),
    };
  }
}
