import {context} from './shared.mjs';
/** Holder columns (wide) and rows (narrow). layouts: width,pad,gap,itemHeight,fontSize.
 * options: {prefix, holders:[{id,text,...presentation}],
 * items:[{id,holder,text,value?,...presentation}], layouts?, previous?, next?}.
 * previous/next are explicit pockets inputs without nested transition snapshots.
 * Positions use original IDs; holder.origin is the arrival/departure anchor.
 */
export function pockets(options) {
  const c = context('pockets', options);
  const holders = c.collection(options.holders, 'holders'), items = c.collection(options.items, 'items');
  holders.forEach((h,i) => c.text(h.text, `holders[${i}].text`));
  items.forEach((item,i) => { c.reference(holders,item.holder,`items[${i}].holder`); c.text(item.text,`items[${i}].text`); });
  for (const key of ['previous','next']) if (options[key] && (options[key].previous || options[key].next)) c.fail(key, 'nested transition snapshots unsupported');
  const previous = options.previous ? pockets({...options.previous, prefix:options.prefix, layouts:options.previous.layouts??options.layouts}) : null;
  const next = options.next ? pockets({...options.next, prefix:options.prefix, layouts:options.next.layouts??options.layouts}) : null;
  return c.result(name => {
    const l = c.layout(name, {width:name === 'wide' ? Math.max(960,holders.length*200) : 360,pad:16,gap:12,itemHeight:52,fontSize:16});
    const shapes = [], positions = {holders:c.dictionary(),items:c.dictionary()};
    const cols = name === 'wide' ? Math.max(holders.length,1) : 1;
    const w = (l.width - 2*l.pad - l.gap*(cols-1))/cols;
    if (w <= 2*l.pad) c.fail(`layouts.${name}.width`, 'too small for holder columns');
    const counts = holders.map(h => items.filter(item => item.holder === h.id).length);
    const commonHeight = l.itemHeight + l.pad*2 + Math.max(1,...counts)*(l.itemHeight+l.gap);
    let bottom = l.pad;
    holders.forEach((holder,i) => {
      const h = name === 'wide' ? commonHeight : l.itemHeight+l.pad*2+Math.max(1,counts[i])*(l.itemHeight+l.gap);
      const box = {x:name === 'wide' ? l.pad+i*(w+l.gap) : l.pad,y:name === 'wide' ? l.pad : bottom,w,h};
      const origin = {x:box.x+w/2,y:box.y+l.itemHeight/2};
      positions.holders[holder.id] = {box,origin};
      shapes.push(c.shape('rect','holder',holder.id,box,{style:'outline',...holder}));
      shapes.push(c.shape('text','holder-label',holder.id,{x:box.x+l.pad,y:box.y+l.pad+l.fontSize,text:holder.text,size:l.fontSize},{tone:holder.tone}));
      items.filter(item => item.holder === holder.id).forEach((item,j) => {
        const b = {x:box.x+l.pad,y:box.y+l.itemHeight+l.pad+j*(l.itemHeight+l.gap),w:w-2*l.pad,h:l.itemHeight};
        positions.items[item.id] = b;
        const old = previous?.positions[name].items[item.id];
        const enter = old ? {...old} : {x:origin.x-b.w/2,y:origin.y-b.h/2};
        const exit = next && !Object.hasOwn(next.positions[name].items,item.id) ? {x:origin.x-b.w/2,y:origin.y-b.h/2} : undefined;
        shapes.push(c.shape('chip','item',item.id,{...b,text:item.text,...(item.value === undefined ? {} : {value:String(item.value)}),size:l.fontSize}, {...item,...(item.enter === undefined ? {enter} : {}),...(exit && item.exit === undefined ? {exit} : {})}));
      });
      bottom = Math.max(bottom,box.y+h+l.gap);
    });
    return {shapes,positions,view:[0,0,l.width,bottom+l.pad]};
  });
}
