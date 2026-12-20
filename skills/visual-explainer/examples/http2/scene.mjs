import {lib as library} from '../../lib/index.mjs';
import build,{meta as source,model,controls,initial,exploreModel} from './model.mjs';
import {metadata,chip,eventCard,currentEvent,aliases,tone} from '../network-support.mjs';
import {clean} from '../scene-support.mjs';
export const meta=metadata(source,'One TCP pipe · four HTTP/2 lanes',build({lib:library,scenario:'baseline'}).teaching.terms);
const lanes=[0,1,3,5],colors={0:'teal',1:'blue',3:'amber',5:'green'};
function picture(lib,stage,m,e){
 const on=eventCard(stage,e,m),transport=m.transport;
 const laneCards=Object.fromEntries(lanes.map(id=>[id,stage.card({title:id?`Stream ${id}`:'Connection control · stream 0',rows:Object.entries(m.snapshot.streams[id]??{state:id?'idle':'connection'}).map(([k,v])=>[k,String(v)]),blocks:[{type:'code',title:'TCP receipt versus application delivery',text:JSON.stringify(transport,null,2)}]})]));
 const pipe=lib.pictures.pipe({prefix:'tcp',extent:100,lanes:lanes.map(id=>({id:String(id),text:`Stream ${id}`,tone:colors[id],on:laneCards[id]})),segments:m.events.filter(x=>x.stream!==undefined&&x.from==='server'&&x.t<200).map(x=>({id:x.id,lane:String(x.stream),start:Math.max(0,(x.t-100.8)*100),end:Math.min(100,(x.t-100.8)*100+9),tone:transport.gapBytes&&x.fate==='held'?'amber':transport.gapBytes&&x.fate==='lost'?'red':colors[x.stream],on:eventCard(stage,x,m),title:`${x.id} · ${x.fate??'delivered'}`})),layouts:{wide:{width:1000,laneGap:70},narrow:{width:400,labelWidth:85,laneGap:100,fontSize:14}}});
 return Object.fromEntries(['wide','narrow'].map(L=>{
  const narrow=L==='narrow',w=narrow?368:968,y=narrow?445:350;
  const gapOn=stage.card({title:'Missing TCP byte range',rows:[['Sequence range',JSON.stringify(transport.missingRange)],['Missing length',String(transport.gapBytes)],['Receiver held bytes',String(transport.held)]],blocks:[{type:'p',text:'The first segment of data1-a is missing. This is one gap in the server-to-client TCP stream, not a retransmission on each HTTP/2 stream.'}]});
  const gap=transport.gapBytes?[{type:'rect',id:'tcp-gap',x:pipe.positions[L].lanes['1'].start.x+0.50*(pipe.positions[L].lanes['1'].end.x-pipe.positions[L].lanes['1'].start.x),y:pipe.positions[L].lanes['1'].start.y-22,w:14,h:44,tone:'red',style:'dashed',on:gapOn,label:'Inspect missing TCP byte range',tab:true}]:[];
  const progress=lanes.map(id=>{const s=m.snapshot.streams[id],p=pipe.positions[L].lanes[String(id)];return {type:'text',id:'progress-'+id,x:p.start.x,y:p.start.y+35,size:narrow?11:14,tone:'ink',text:id?(s?s.total?`${s.got} / ${s.total} B | ${s.state}`:`${s.got} B | response headers pending`:'Idle | no request yet'):`Receive window ${m.snapshot.connWin} B`};});
  const shapes=[...pipe.frame[L],...progress,...gap,chip('transport',16,y,w,74,transport.gapBytes?'TCP gap · 1,448 bytes missing':'TCP byte stream',`${transport.received} B received · ${transport.deliverable} B deliverable`,stage.card({title:'TCP byte stream',rows:Object.entries(transport).map(([k,v])=>[k,String(v)]),blocks:[{type:'p',text:'Received bytes include out-of-order data. Deliverable bytes exclude bytes held behind the gap. ACKs in the reverse direction remain independent.'}]}),transport.gapBytes?'red':'teal'),chip('held',16,y+86,w,70,'Held behind TCP gap',`${transport.held} received bytes · HTTP/2 waits`,stage.card({title:'TCP receive buffer',rows:[['Received held bytes',String(transport.held)],['Missing bytes',String(transport.gapBytes)]],blocks:[{type:'code',title:'Stream progress and connection window',text:JSON.stringify({streams:m.snapshot.streams,connWin:m.snapshot.connWin},null,2)}]}),'amber'),currentEvent(L,e,on)];
  return [L,aliases(shapes,e,m,on)];
 }));
}
export default function scene({scenario,lib,stage}){
 if(scenario==='explore'){
  const states={};for(const loss of ['none','stream1-segment1'])for(const moment of Object.keys({ 'before-gap':0,'later-arrivals':0,recovered:0})){
   const m=exploreModel(lib,{loss,moment}),e=m.events.at(-1);states[`${loss}|${moment}`]={caption:`${moment}: ${m.transport.received} bytes received, ${m.transport.deliverable} deliverable; ${m.transport.held} held.`,why:loss==='none'?'Without a TCP gap, other streams remain deliverable.':'HTTP/2 cannot pass bytes held behind a TCP gap.',frame:picture(lib,stage,m,e)};
  }return {explore:{controls,initial,states}};
 }
 const m=model(lib,scenario);return {steps:m.events.map(e=>{
  const sampled=model(lib,scenario,{cut:e.t}),snap={...sampled,events:m.events.filter(x=>x.t<=e.t)};
  return {id:e.id,short:`${e.label} · ${e.id}`,caption:`${e.label}${e.stream===undefined?'':` · stream ${e.stream}`}: ${e.fate==='held'?'TCP holds this frame behind the missing bytes.':e.fate==='lost'?'The first 1,448-byte TCP segment is lost; later bytes arrive.':e.id==='retransmit'?'The missing bytes arrive at 162 ms, releasing all held streams.':e.title}`,frame:picture(lib,stage,snap,e)};
 })};
}
