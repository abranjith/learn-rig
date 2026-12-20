// Byte-building helpers for scene authors. Every field written records its byte range,
// so the inspector can cross-highlight tree rows and hex bytes.

export const fmt = n => Number(n).toLocaleString('en-US');
export const hex = (v, width = 2) => '0x' + Number(v).toString(16).padStart(width, '0');
export const ascii = s => Array.from(new TextEncoder().encode(s));

/** Deterministic pseudo-random bytes (xorshift32). Same seed → same bytes. */
export function prng(n, seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  const out = new Array(n);
  for (let i = 0; i < n; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; out[i] = s & 255; }
  return out;
}

/**
 * Writer builds a byte array plus a field tree.
 * Node shape: { name, value, desc, start, len, children, info? }
 * - group(name, value, fn, desc): children written by fn are nested.
 * - u8/u16/u24/u32(name, number, display?, desc?)
 * - raw(name, byteArray, display?, desc?)
 * - len(name, size, innerName|null, fn, desc?): big-endian length prefix covering fn's bytes.
 * - note(name, value, desc?): a zero-length informational row.
 */
export function Writer() {
  const bytes = [];
  const root = { name: 'root', children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const w = {
    bytes, root,
    get pos() { return bytes.length; },
    group(name, value, fn, desc) {
      const node = { name, value: value ?? '', desc, start: bytes.length, children: [] };
      top().children.push(node); stack.push(node);
      try { if (fn) fn(w); } finally { stack.pop(); }
      node.len = bytes.length - node.start;
      return node;
    },
    leaf(name, value, arr, desc) { return w.group(name, value, () => { for (const b of arr) bytes.push(b & 255); }, desc); },
    u8: (name, v, display, desc) => w.leaf(name, display ?? String(v), [v], desc),
    u16: (name, v, display, desc) => w.leaf(name, display ?? String(v), [v >>> 8, v], desc),
    u24: (name, v, display, desc) => w.leaf(name, display ?? String(v), [v >>> 16, v >>> 8, v], desc),
    u32: (name, v, display, desc) => w.leaf(name, display ?? fmt(v >>> 0), [v >>> 24, v >>> 16, v >>> 8, v], desc),
    raw: (name, arr, display, desc) => w.leaf(name, display ?? `${fmt(arr.length)} bytes`, arr, desc),
    note(name, value, desc) { const node = { name, value, desc, start: bytes.length, len: 0, children: [] }; top().children.push(node); return node; },
    len(name, size, innerName, fn, desc) {
      const ln = w.leaf(name, '', new Array(size).fill(0), desc ?? `Length in bytes of the ${innerName ? innerName.toLowerCase() : 'data'} that follows.`);
      const start = bytes.length;
      const inner = innerName ? w.group(innerName, '', fn) : (fn(w), null);
      const L = bytes.length - start;
      if (L >= 2 ** (8 * size)) throw new Error(`Writer.len: ${name} value ${L} does not fit in ${size} bytes`);
      for (let i = 0; i < size; i++) bytes[ln.start + i] = (L >>> (8 * (size - 1 - i))) & 255;
      ln.value = fmt(L);
      return inner ?? ln;
    },
    /** Package as an inspector view. */
    view(title, note) { return { title, note, root, bytes }; },
  };
  return w;
}

/** Convenience: build a view in one call. */
export function view(title, fn, note) { const w = Writer(); fn(w); return w.view(title, note); }
