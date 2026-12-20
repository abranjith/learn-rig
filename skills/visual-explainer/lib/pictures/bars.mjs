import {context} from './shared.mjs';
/** Identity-based bars. layouts: width,pad,gap,barWidth,chartHeight,rowGap,fontSize.
 * options: {prefix,items:[{id,value,text?,...presentation}],maxValue?,
 * pointers?:[{id,item,text,...presentation}],ranges?:[{id,first,last,text?,...presentation}],layouts?}.
 * Narrow rows wrap at available width; wide grows to fit. A fixed maxValue keeps
 * heights comparable across snapshots. Range lookups span inclusive item anchors.
 */
export function bars(options){
 const c=context('bars',options),items=c.collection(options.items,'items'),pointers=c.collection(options.pointers??[],'pointers'),ranges=c.collection(options.ranges??[],'ranges');
 items.forEach((it,i)=>c.number(it.value,`items[${i}].value`,0));
 const max=options.maxValue===undefined?Math.max(0,...items.map(it=>it.value)):c.number(options.maxValue,'maxValue',0);
 if(items.some(it=>it.value>max))c.fail('maxValue','must cover all item values');
 pointers.forEach((p,i)=>{c.reference(items,p.item,`pointers[${i}].item`);c.text(p.text,`pointers[${i}].text`);});
 ranges.forEach((r,i)=>{c.reference(items,r.first,`ranges[${i}].first`);c.reference(items,r.last,`ranges[${i}].last`);if(items.findIndex(it=>it.id===r.first)>items.findIndex(it=>it.id===r.last))c.fail(`ranges[${i}].last`,'reversed inclusive range');});
 return c.result(name=>{
  const l=c.layout(name,{width:name==='wide'?960:360,pad:24,gap:12,barWidth:44,chartHeight:180,rowGap:100,fontSize:16});
  const available=Math.floor((l.width-2*l.pad+l.gap)/(l.barWidth+l.gap));if(available<1)c.fail(`layouts.${name}.width`,'too small for one bar');
  const columns=name==='wide'?Math.max(1,items.length):available,rows=Math.max(1,Math.ceil(items.length/columns));
  const shapes=[],positions={items:c.dictionary(),pointers:c.dictionary(),ranges:c.dictionary()},rowOf=i=>Math.floor(i/columns);
  const baseline=row=>l.pad+l.fontSize*2+l.chartHeight+row*(l.chartHeight+l.rowGap);
  items.forEach((it,i)=>{
   const h=max===0?0:it.value/max*l.chartHeight,box={x:l.pad+(i%columns)*(l.barWidth+l.gap),y:baseline(rowOf(i))-h,w:l.barWidth,h};
   const center={x:box.x+box.w/2,y:box.y+box.h/2};positions.items[it.id]={box,center};
   shapes.push(c.shape('rect','item',it.id,box,it),c.shape('text','value',it.id,{x:center.x,y:baseline(rowOf(i))+l.fontSize+4,text:it.text??String(it.value),size:l.fontSize,anchor:'middle'},{tone:it.tone}));
  });
  pointers.forEach(p=>{
   const box=positions.items[p.item].box,point={x:box.x+box.w/2,y:box.y-l.fontSize};positions.pointers[p.id]=point;
   shapes.push(c.shape('text','pointer',p.id,{...point,text:p.text,size:l.fontSize,anchor:'middle'},p));
  });
  ranges.forEach(r=>{
   const first=items.findIndex(it=>it.id===r.first),last=items.findIndex(it=>it.id===r.last);
   const start={x:positions.items[r.first].box.x,y:baseline(rowOf(first))+l.fontSize*2},end={x:positions.items[r.last].box.x+l.barWidth,y:baseline(rowOf(last))+l.fontSize*2};positions.ranges[r.id]={start,end};
   for(let row=rowOf(first);row<=rowOf(last);row++){
    const x1=row===rowOf(first)?start.x:l.pad,x2=row===rowOf(last)?end.x:l.pad+(columns-1)*(l.barWidth+l.gap)+l.barWidth,y=baseline(row)+l.fontSize*2;
    shapes.push(c.shape('line','range-'+row,r.id,{x1,y1:y,x2,y2:y,w:2},r),c.shape('line','range-start-'+row,r.id,{x1,y1:y-6,x2:x1,y2:y,w:2},{tone:r.tone}),c.shape('line','range-end-'+row,r.id,{x1:x2,y1:y-6,x2,y2:y,w:2},{tone:r.tone}));
   }
   if(r.text!==undefined)shapes.push(c.shape('text','range-label',r.id,{x:start.x,y:start.y+l.fontSize+4,text:r.text,size:l.fontSize},{tone:r.tone}));
  });
  return {shapes,positions,view:[0,0,Math.max(l.width,2*l.pad+columns*(l.barWidth+l.gap)-l.gap),baseline(rows-1)+l.rowGap]};
 });
}
