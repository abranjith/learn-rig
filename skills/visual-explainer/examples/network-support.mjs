import {clean,viewBlocks} from './scene-support.mjs';
export const tone=t=>({slate:'grey',orange:'amber'}[t]??t??'blue');
export const prose=s=>(s??'').replace(/\[\[term:[^|\]]+\|([^\]]+)\]\]/g,'$1').replace(/\[\[term:([^\]]+)\]\]/g,'$1');
/** Execute reducers only at build time. Each returned JSON snapshot owns its data. */
export function replay(raw,{arrival=false,cut=Infinity}={}){
 const state=raw.state.init(),initialPanel=clean(raw.state.panel(state));
 const ordered=arrival?[...raw.events].sort((a,b)=>(a.arrive??a.t)-(b.arrive??b.t)||a.t-b.t):raw.events;
 const events=[];
 for(const e of ordered){if((arrival?(e.arrive??e.t):e.t)>cut)continue;e.apply?.(state);events.push(clean({...e,panel:raw.state.panel(state),snapshot:state}));}
 return clean({events,initialPanel,stats:raw.stats,actors:raw.actors,terms:raw.teaching?.terms??[],snapshot:state,panel:raw.state.panel(state)});
}
export function metadata(source,stageLabel,terms){return clean({format:'anime-gen/3',id:source.id,title:source.title,subtitle:stageLabel,stageLabel,aside:'under',hint:'Select an object to inspect exact messages, bytes and computed state.',about:{audience:source.audience,misconception:source.misconception,assumptions:source.assumptions,sources:source.sources},terms:terms.map(t=>({id:t.id,name:t.name,def:prose(t.definition)})),layouts:{wide:{view:[0,0,1000,600]},narrow:{view:[0,0,400,750],below:880}},scenarios:[...source.scenarios.map(s=>({id:s.id,label:s.label,question:s.description,nav:'list'})),{id:'explore',label:'Explore',question:'Change the inputs and inspect the computed result.',explore:true}]});}
export const chip=(id,x,y,w,h,text,value,on,t='blue')=>clean({type:'chip',id,x,y,w,h,text,value:String(value),size:15,vsize:12,on,tone:t,label:`Inspect ${text}`,tab:true});
/** The visible card owns every source view/table, prose and technical snapshot. */
export function eventCard(stage,e,model){
 const blocks=[{type:'p',text:prose(e.explain)},...(e.why?[{type:'p',text:prose(e.why)}]:[]),...(e.fateNote?[{type:'p',text:prose(e.fateNote)}]:[]),...viewBlocks(e.views),...(e.tables??[]).map(t=>({type:'table',...t})),...(e.layers?.length?[{type:'table',title:'Encapsulation',columns:['Layer','Detail'],rows:e.layers.map(l=>[l.label,l.detail??''])}]:[]),
 {type:'list',title:'Technical terms',items:model.terms.map(t=>`${t.name}: ${prose(t.definition)}`)},
 {type:'code',title:'Replay snapshot',text:JSON.stringify(clean({panel:e.panel,snapshot:e.snapshot,stats:model.stats,initialPanel:model.initialPanel}),null,2)},
 {type:'code',title:'Event identity and timing',text:JSON.stringify(clean(Object.fromEntries(Object.entries(e).filter(([k])=>!['views','tables','panel','snapshot'].includes(k)))),null,2)}];
 return stage.card(clean({title:e.title,tone:tone(e.tone),sub:`${e.id} · ${e.t} ms${e.arrive===undefined?'':` → ${e.arrive} ms`}`,rows:[['Event',e.id],['Transport outcome',e.fate??'delivered'],['Source',e.from],['Destination',e.to??'local']],blocks}));
}
export function aliases(shapes,event,model,on){
 const target=shapes.find(s=>s.id==='event');if(!target)return shapes;
 const names=viewBlocks(event.views).flatMap(b=>Object.keys(b.fieldAliases));
 target.aliases=[...new Set([...names,...model.terms.map(t=>t.id)])];return shapes;
}
export function currentEvent(layout,e,on){return chip('event',16,layout==='wide'?510:650,layout==='wide'?968:368,78,e.label,`${e.t} ms${e.arrive===undefined?'':` → ${e.arrive} ms`} · inspect bytes`,on,tone(e.tone));}
export const control=(id,label,values,kind='single')=>({id,label,kind,options:values.map(value=>({value:String(value),label:String(value)}))});
export function checked(input,domains){for(const [key,values] of Object.entries(domains))if(!values.includes(input[key]))throw new RangeError(`${key}: outside declared domain`);return input;}
