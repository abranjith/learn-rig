import {context} from './shared.mjs';
/** Authored connection positions, no transport semantics.
 * options: {prefix,extent,lanes:[{id,text,...presentation}],
 * segments?:[{id,lane,start,end,text?,...presentation}],layouts?}.
 * layouts: width,pad,labelWidth,laneGap,segmentHeight,fontSize. Lane order and
 * segment paint order are retained. A zero-length segment has zero-width geometry.
 */
export function pipe(options){
 const c=context('pipe',options),lanes=c.collection(options.lanes,'lanes'),segments=c.collection(options.segments??[],'segments');
 const extent=c.number(options.extent,'extent',Number.MIN_VALUE);
 lanes.forEach((it,i)=>c.text(it.text,`lanes[${i}].text`));
 segments.forEach((it,i)=>{c.reference(lanes,it.lane,`segments[${i}].lane`);c.number(it.start,`segments[${i}].start`,0,extent);c.number(it.end,`segments[${i}].end`,it.start,extent);});
 return c.result(name=>{
  const l=c.layout(name,{width:name==='wide'?960:360,pad:24,labelWidth:name==='wide'?140:76,laneGap:name==='wide'?70:94,segmentHeight:30,fontSize:16});
  const x=l.pad+l.labelWidth,length=l.width-l.pad-x;if(length<=0)c.fail(`layouts.${name}.width`,'too small for connection');
  const shapes=[],positions={lanes:c.dictionary(),segments:c.dictionary()};
  lanes.forEach((lane,i)=>{
   const y=l.pad+l.fontSize+i*l.laneGap;positions.lanes[lane.id]={start:{x,y},end:{x:x+length,y}};
   shapes.push(c.shape('line','lane',lane.id,{x1:x,y1:y,x2:x+length,y2:y,w:4},{style:'track',...lane}),c.shape('text','lane-label',lane.id,{x:l.pad,y:y+l.fontSize/3,text:lane.text,size:l.fontSize},{tone:lane.tone}));
  });
  segments.forEach(it=>{
   const lane=positions.lanes[it.lane],box={x:x+it.start/extent*length,y:lane.start.y-l.segmentHeight/2,w:(it.end-it.start)/extent*length,h:l.segmentHeight};positions.segments[it.id]=box;
   shapes.push(it.text===undefined?c.shape('rect','segment',it.id,box,it):c.shape('chip','segment',it.id,{...box,text:it.text,size:l.fontSize},it));
  });
  return {shapes,positions,view:[0,0,l.width,l.pad*2+l.fontSize+Math.max(1,lanes.length)*l.laneGap]};
 });
}
