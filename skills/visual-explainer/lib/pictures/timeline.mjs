import {context} from './shared.mjs';
/** Left-to-right authored time, separately spaced endpoint rows.
 * options: {prefix,senders:[{id,text,...presentation}],receiver:{id,text,...presentation},
 * domain:[min,max],deadline,datagrams?:[{id,sender,sent,arrived?,...presentation}],layouts?}.
 * layouts: width,pad,labelWidth,rowGap,fontSize,markerRadius. Missing arrived is
 * represented only by sent; the helper makes no delivery or loss decisions.
 */
export function timeline(options){
 const c=context('timeline',options),senders=c.collection(options.senders,'senders');
 const [receiver]=c.collection([options.receiver],'receiver'),datagrams=c.collection(options.datagrams??[],'datagrams');
 senders.forEach((s,i)=>{c.text(s.text,`senders[${i}].text`);if(s.id===receiver.id)c.fail('receiver.id','must differ from sender IDs');});c.text(receiver.text,'receiver.text');
 if(!Array.isArray(options.domain)||options.domain.length!==2)c.fail('domain','[min,max] required');
 const [min,max]=options.domain;c.number(min,'domain[0]');c.number(max,'domain[1]');if(max<=min||!Number.isFinite(max-min))c.fail('domain','finite increasing bounds required');
 c.number(options.deadline,'deadline',min,max);
 datagrams.forEach((d,i)=>{c.reference(senders,d.sender,`datagrams[${i}].sender`);c.number(d.sent,`datagrams[${i}].sent`,min,max);if(d.arrived!==undefined)c.number(d.arrived,`datagrams[${i}].arrived`,d.sent,max);});
 return c.result(name=>{
  const l=c.layout(name,{width:name==='wide'?960:360,pad:24,labelWidth:name==='wide'?140:80,rowGap:name==='wide'?72:106,fontSize:16,markerRadius:6});
  const x0=l.pad+l.labelWidth,length=l.width-l.pad-x0;if(length<=0)c.fail(`layouts.${name}.width`,'too small for time axis');
  const x=t=>x0+(t-min)/(max-min)*length,y=i=>l.pad+l.fontSize*2+i*l.rowGap;
  const shapes=[],positions={senders:c.dictionary(),receiver:null,datagrams:c.dictionary(),deadline:null};
  [...senders,receiver].forEach((endpoint,i)=>{
   const line={start:{x:x0,y:y(i)},end:{x:x0+length,y:y(i)}};if(i===senders.length)positions.receiver=line;else positions.senders[endpoint.id]=line;
   shapes.push(c.shape('line','endpoint',endpoint.id,{x1:x0,y1:y(i),x2:x0+length,y2:y(i),w:2},{style:'track',...endpoint}),c.shape('text','endpoint-label',endpoint.id,{x:l.pad,y:y(i)+l.fontSize/3,text:endpoint.text,size:l.fontSize},{tone:endpoint.tone}));
  });
  const deadline={start:{x:x(options.deadline),y:l.pad},end:{x:x(options.deadline),y:y(senders.length)+l.pad}};positions.deadline=deadline;
  shapes.push(c.shape('line','deadline','deadline',{x1:deadline.start.x,y1:deadline.start.y,x2:deadline.end.x,y2:deadline.end.y,w:2},{tone:'amber',style:'dashed',title:'Deadline'}));
  datagrams.forEach(d=>{
   const sent={x:x(d.sent),y:positions.senders[d.sender].start.y},arrival=d.arrived===undefined?null:{x:x(d.arrived),y:positions.receiver.start.y};positions.datagrams[d.id]={sent,...(arrival?{arrived:arrival}:{})};
   if(arrival)shapes.push(c.shape('line','delivery',d.id,{x1:sent.x,y1:sent.y,x2:arrival.x,y2:arrival.y,w:2},{tone:d.tone,style:d.style,link:d.link,draw:true}));
   shapes.push(c.shape('circle','sent',d.id,{cx:sent.x,cy:sent.y,r:l.markerRadius},d));
   if(arrival)shapes.push(c.shape('circle','arrived',d.id,{cx:arrival.x,cy:arrival.y,r:l.markerRadius},{tone:d.tone,style:d.style,link:d.link,title:d.title}));
  });
  return {shapes,positions,view:[0,0,l.width,y(senders.length)+2*l.pad]};
 });
}
