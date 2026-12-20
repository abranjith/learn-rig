/** Pure shared validation and shape construction; paths identify authored inputs. */
export function context(name, options) {
  const root = `pictures.${name}`;
  const fail = (path, message) => { throw new TypeError(`${root}.${path}: ${message}`); };
  const text = (value, path) => { if (typeof value !== 'string' || !value.trim()) fail(path, 'nonempty string required'); return value; };
  const number = (value, path, min = -Infinity, max = Infinity) => {
    if (!Number.isFinite(value) || value < min || value > max) fail(path, `finite number in [${min}, ${max}] required`);
    return value;
  };
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail('options', 'object required');
  text(options.prefix, 'prefix');
  const collection = (value, path) => {
    if (!Array.isArray(value)) fail(path, 'array required');
    const seen = new Set();
    value.forEach((item, i) => { text(item?.id, `${path}[${i}].id`); if (seen.has(item.id)) fail(`${path}[${i}].id`, 'duplicate ID'); seen.add(item.id); });
    return value;
  };
  const reference = (list, id, path) => { if (!list.some(item => item.id === id)) fail(path, 'unknown reference'); };
  // Fixed-width UTF-16 encoding is injective even for lone surrogates and delimiters.
  const encode = value => Array.from({length:value.length}, (_, i) => value.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  const id = (role, key) => `${encode(options.prefix)}-${role}-${encode(key)}`;
  const dictionary = () => Object.create(null);
  const shape = (type, role, key, geometry, item = {}) => {
    const result = {};
    for (const field of ['tone','style','link','on','tab','label','legend','title','reveal','enter','exit','draw']) {
      if (item[field] !== undefined) result[field] = structuredClone(item[field]);
    }
    if (item.on !== undefined) { result.tab = true; result.label = item.label ?? item.text ?? item.id; }
    return {...result, type, id:id(role, key), ...geometry};
  };
  /** Per-layout options are positive dimensions unless a helper explicitly accepts signed coordinates. */
  const layout = (name, defaults, signed = []) => {
    const overrides = options.layouts?.[name] ?? {};
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) fail(`layouts.${name}`, 'object required');
    for (const key of Object.keys(overrides)) if (!Object.hasOwn(defaults, key)) fail(`layouts.${name}.${key}`, 'unknown layout option');
    const result = {...defaults, ...overrides};
    for (const [key, value] of Object.entries(result)) { number(value, `layouts.${name}.${key}`); if (!signed.includes(key) && value <= 0) fail(`layouts.${name}.${key}`, 'positive dimension required'); }
    return result;
  };
  const result = generate => {
    const out = {frame:{}, views:{}, positions:{}};
    for (const name of ['wide','narrow']) {
      const value = generate(name);
      // Reserve conservative, font-independent room for literal SVG labels.
      // Geometry stays in its authored coordinate system; only the view grows.
      let [left,top,width,height]=value.view,right=left+width,bottom=top+height;
      for(const s of value.shapes) if(s.type==='text') {
        const size=s.size??16,advance=Array.from(s.text).length*size;
        const x=s.x-(s.anchor==='middle'?advance/2:s.anchor==='end'?advance:0);
        left=Math.min(left,x-size/4);right=Math.max(right,x+advance+size/4);
        top=Math.min(top,s.y-size*1.25);bottom=Math.max(bottom,s.y+size/2);
      }
      value.view=[left,top,right-left,bottom-top];
      // Catch arithmetic overflow as well as invalid authored dimensions.
      const check = (v, path) => { if (typeof v === 'number') number(v, path); else if (v && typeof v === 'object') for (const [k,x] of Object.entries(v)) check(x, `${path}.${k}`); };
      check(value, name);
      out.frame[name] = value.shapes; out.views[name] = value.view; out.positions[name] = value.positions;
    }
    return out;
  };
  return {fail,text,number,collection,reference,id,dictionary,shape,layout,result};
}
