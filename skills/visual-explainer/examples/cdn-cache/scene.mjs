import {lib as library} from '../../lib/index.mjs';
import build,{meta as source,model,controls,initial,exploreModel,ages} from './model.mjs';
import {metadata,chip,eventCard,currentEvent,aliases} from '../network-support.mjs';
import {viewBlocks} from '../scene-support.mjs';
export const meta=metadata(source,'One object · separate browser and edge freshness clocks',build({lib:library,scenario:'miss'}).teaching.terms);
function picture(stage,m,e){
 const on=eventCard(stage,e,m),cache=m.cache,after=m.events.some(x=>x.id==='deliver');
 const cacheCard=(title,extra=[])=>stage.card({title,rows:[['Cache key',cache.key],['ETag',cache.etag],['Starting age',String(cache.startAge)],['Current age',String(cache.age)],...extra],blocks:[{type:'code',title:'Cache replay',text:JSON.stringify({cache,panel:m.panel,stats:m.stats},null,2)},{type:'p',text:'The browser uses max-age=600. The shared edge uses s-maxage=86400. A 304 refreshes metadata while retaining the stored body; the browser receives a 200 with that body.'},...viewBlocks(m.events.flatMap(event=>event.views??[]))]});
 return Object.fromEntries(['wide','narrow'].map(L=>{
  const narrow=L==='narrow',shapes=[];
  for(const [i,id] of ['browser','edge','origin'].entries()){
   const x=narrow?16:16+i*328,y=narrow?16+i*198:32,w=narrow?368:312;
   shapes.push({type:'rect',id:`shelf-${id}`,x,y,w,h:174,rx:12,tone:id==='edge'?'violet':'blue',style:'outline',on:cacheCard(`${id} shelf`),label:`Inspect ${id} shelf`,tab:true});
   shapes.push({type:'text',id:`label-${id}`,x:x+14,y:y+26,text:id==='origin'?'Origin · representation':`${id==='edge'?'CDN edge':'Browser'} · cache`,size:17,tone:'ink'});
   const holds=id==='origin'||id==='edge'&&m.snapshot.entry!=='none'||id==='browser'&&after;
   shapes.push(chip(`object-${id}`,x+12,y+42,w-24,60,holds?'logo.svg · same body':'Empty shelf',holds?`${cache.bodyBytes} B · ${cache.etag}`:'No stored response',cacheCard(`${id}: logo.svg`,[['Body stored',String(holds)],['Body bytes',String(holds?cache.bodyBytes:0)]]),holds?'green':'grey'));
   if(id!=='origin')shapes.push(chip(`clock-${id}`,x+12,y+112,w-24,50,id==='edge'?'s-maxage · 86,400 s':'max-age · 600 s',id==='browser'&&!after?'No browser entry':`Age ${cache.age??'—'} · TTL ${id==='edge'?cache.edgeTTL:cache.browserTTL} s`,cacheCard(`${id} freshness clock`),'amber'));
  }
  if(e.to){
   const order={browser:0,edge:1,origin:2},a=order[e.from],b=order[e.to];
   shapes.push({type:'line',id:'object-transfer',x1:narrow?387:172+a*328,y1:narrow?105+a*198:245,x2:narrow?387:172+b*328,y2:narrow?105+b*198:245,w:3,head:'arrow',tone:'teal',draw:true,on,label:`Inspect ${e.from} to ${e.to}: ${e.label}`,tab:true});
  }
  shapes.push(chip('origin-traffic',16,narrow?594:310,narrow?368:968,narrow?44:70,'Origin traffic',`${m.snapshot.originReqs} requests · ${m.snapshot.originBytes} B · TTFB ${m.stats[0].value}`,cacheCard('Origin traffic and TTFB'),'teal'));
  shapes.push(currentEvent(L,e,on));return [L,aliases(shapes,e,m,on)];
 }));
}
export default function scene({scenario,lib,stage}){
 if(scenario==='explore'){
  const states={};for(const age of ages)for(const moment of ['lookup','delivery']){const m=exploreModel(lib,{age,moment});states[`${age}|${moment}`]={caption:`${moment}: ${m.cache.route}; age ${m.cache.age??'absent'}, browser TTL ${m.cache.browserTTL} s, edge TTL ${m.cache.edgeTTL} s.`,why:m.cache.route==='revalidate'?'An unchanged ETag permits metadata refresh without downloading the body again.':'Browser and shared freshness use different lifetimes.',frame:picture(stage,m,m.events.at(-1))};}return {explore:{controls,initial,states}};
 }
 const m=model(lib,scenario);return {steps:m.events.map(e=>({id:e.id,short:e.label,caption:e.title,frame:picture(stage,model(lib,scenario,{cut:e.t}),e)}))};
}
