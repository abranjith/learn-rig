import {lib as library} from '../../lib/index.mjs';
import build,{meta as source,model,controls,initial,exploreModel} from './model.mjs';
import {metadata,chip,eventCard,currentEvent,aliases} from '../network-support.mjs';
export const meta=metadata(source,'Datagram arrival versus each application playback deadline',build({lib:library,scenario:'smooth'}).teaching.terms.filter(t=>!['length','ssrc','pcmu'].includes(t.id)));
function picture(lib,stage,m,e){
 const on=eventCard(stage,e,m),at=e.t,packetCard=p=>stage.card({title:`Audio ${p.i} · UDP transport and application deadline`,rows:[['Sent',`${p.send} ms`],['Arrival',p.lost?'lost':`${p.arrival} ms`],['Deadline',`${p.deadline} ms`],['Transport',p.lost?'lost':'delivered'],['Application',p.lost?'silence':p.arrival>p.deadline?'late discard · silence':'play original audio']],blocks:[...m.events.filter(x=>x.id===p.id).flatMap(x=>[{type:'p',text:x.explain}]),...p.views.map((v,i)=>({type:'bytes',id:`packet-view-${i}`,view:v})),{type:'p',text:'The IPv4 pseudo-header is checksum input only. Transmitted size is 8 UDP + 12 RTP + 160 PCMU = 180 bytes. Arrival exactly at the deadline is usable.'}]});
 const cards=new Map(m.packets.map(p=>[p.id,packetCard(p)]));
 const timeline=lib.pictures.timeline({prefix:'audio',senders:[{id:'maya',text:'Maya',on:stage.card({title:'Maya · sender',rows:[['Sent',String(m.snapshot.sent)],['UDP bytes',String(m.snapshot.bytes)]]})}],receiver:{id:'noah',text:'Noah',on:stage.card({title:'Noah · receiver buffer',rows:[['Received',String(m.snapshot.received)],['Buffered RTP sequences',m.snapshot.buffer.join(', ')||'Empty'],['Arrival order',m.snapshot.order.join(' → ')||'None']],blocks:[{type:'code',text:JSON.stringify(m.snapshot,null,2)}]})},domain:[0,210],deadline:m.packets[1].deadline,datagrams:m.packets.map(p=>({id:p.id,sender:'maya',sent:p.send,...(!p.lost?{arrived:p.arrival}:{}),on:cards.get(p.id),tone:p.lost?'red':p.arrival>p.deadline?'amber':'blue',title:`Audio ${p.i}`})),layouts:{wide:{width:1000,rowGap:100},narrow:{width:400,labelWidth:65,rowGap:160,fontSize:14}}});
 return Object.fromEntries(['wide','narrow'].map(L=>{
  const narrow=L==='narrow',shapes=timeline.frame[L].map(s=>{
   if(s.type==='line')s={...s,w:4};
   // Delivery lines and arrival markers remain independently inspectable.
   const p=m.packets.find(p=>s.id.endsWith('-'+Array.from(p.id).map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')));
   return p?{...s,on:cards.get(p.id),label:`Inspect audio ${p.i}`,tab:true}:s;
  }),positions=timeline.positions[L],y=narrow?300:285;
  const sx=positions.senders.maya.start.x,ex=positions.senders.maya.end.x;
  for(const ms of [0,50,100,150,200])shapes.push({type:'text',id:`time-${ms}`,x:sx+ms/210*(ex-sx),y:27,text:String(ms),size:11,tone:'muted',anchor:'middle'});
  shapes.push({type:'text',id:'time-label',x:16,y:27,text:'ms →',size:12,tone:'ink'});
  shapes.push(chip('receiver-buffer',16,narrow?245:210,narrow?368:968,44,'Receiver buffer',m.snapshot.buffer.join(', ')||'Empty · arrivals and playback are separate',stage.card({title:'Receiver buffer',rows:[['RTP arrival order',m.snapshot.order.join(' → ')||'None'],['Buffered sequences',m.snapshot.buffer.join(', ')||'Empty'],['Audio elapsed',`${m.snapshot.elapsed} ms`],['Received',String(m.snapshot.received)],['Late discarded',String(m.snapshot.late)]]}),'violet'));
  for(const p of m.packets){
   const x=positions.receiver.start.x+(p.deadline/210)*(positions.receiver.end.x-positions.receiver.start.x);
   shapes.push({type:'line',id:`deadline-${p.i}`,x1:x,y1:positions.senders.maya.start.y+16,x2:x,y2:positions.receiver.start.y+16,w:2,tone:'amber',style:'dashed',on:cards.get(p.id),label:`Inspect audio ${p.i} deadline`,tab:true});
   shapes.push({type:'text',id:`packet-number-${p.i}`,x:sx+p.send/210*(ex-sx),y:positions.senders.maya.start.y-12,text:String(p.i),size:11,tone:'ink',anchor:'middle'});
   shapes.push({type:'text',id:`deadline-number-${p.i}`,x,y:positions.receiver.start.y+29,text:`D${p.i}`,size:10,tone:'amber',anchor:'middle'});
   const played=m.events.some(x=>x.id===`play-${p.i}`),outcome=played?(p.lost||p.arrival>p.deadline?'20 ms silence':'20 ms audio'):'Upcoming slot';
   shapes.push(chip(`slot-${p.i}`,narrow?16:16+(p.i-1)*196,narrow?y+(p.i-1)*62:y,narrow?368:184,54,`Audio slot ${p.i}`,outcome,cards.get(p.id),!played?'grey':outcome.includes('silence')?'red':'green'));
  }
  shapes.push(currentEvent(L,e,on));return [L,aliases(shapes,e,m,on)];
 }));
}
export default function scene({scenario,lib,stage}){
 if(scenario==='explore'){
  const states={};for(const packet2Delay of ['25','60','90'])for(const playout of ['40','60','100']){const m=exploreModel(lib,{packet2Delay,playout});states[`${packet2Delay}|${playout}`]={caption:`Packet 2 delay ${packet2Delay} ms, buffer ${playout} ms: ${m.snapshot.played}/5 original slots; ${m.snapshot.concealed*20} ms silence, ${m.snapshot.late} late discard.`,why:'A larger application buffer adds latency; it can absorb delay but cannot guarantee delivery.',frame:picture(lib,stage,m,m.events.at(-1))};}return {explore:{controls,initial,states}};
 }
 const m=model(lib,scenario);return {steps:m.events.map(e=>({id:e.id,short:e.label,caption:e.title,frame:picture(lib,stage,model(lib,scenario,{cut:e.t}),e)}))};
}
