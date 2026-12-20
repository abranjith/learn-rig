import {lib as library} from '../../lib/index.mjs';
import build,{meta as source,buildRun} from './model.mjs';
import {metadata,prose} from '../network-support.mjs';
export const meta=metadata(source,'Lomuto partition: values move, item identities persist',build({scenario:'random',lib:library}).teaching.terms);
meta.scenarios[2].label="Median of three";meta.scenarios[2].question="This sorted input improves; median of three cannot guarantee balanced splits on every array.";meta.title='Quicksort: partitions, pointers and recursive calls';meta.subtitle='Compare actual runs with fixed input patterns and pivot rules.';
meta.hint='Select a bar for its identity journey, or a pointer or bracket for exact current bounds.';
meta.layouts={wide:{view:[0,0,1000,560]},narrow:{view:[0,0,400,880],below:880}};
export function picture(lib,stage,run,s){
 const prefix=run.pattern+'-'+run.pivot;
 const detail=stage.card({title:s.title,rows:[['Trace ordinal',String(s.ordinal)],['Phase',s.phase]],blocks:[{type:'p',text:prose(s.explain)},...(s.why?[{type:'p',text:prose(s.why)}]:[]),...(s.ordinal===0?[{type:'code',title:'Run contract',text:JSON.stringify({code:run.code,counters:run.counters,stats:run.stats.map(x=>({...x,value:String(x.value)}))})}]:[]),{type:'code',title:'Trace snapshot',text:JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k])=>!['ordinal','title','explain','why','learning'].includes(k))))}]});
 const bars=lib.pictures.bars({prefix,items:s.ids.map((id,i)=>({id,value:s.values[i],tone:({compare:'amber',swap:'violet',pivot:'red',sorted:'green',dim:'grey'})[s.marks[i]]??'blue',on:itemCard(stage,run,s,id),label:id+' value '+s.values[i]})),maxValue:82,layouts:{wide:{width:1000,pad:50,gap:20,barWidth:70,chartHeight:180,rowGap:140,fontSize:16},narrow:{width:400,pad:30,gap:24,barWidth:44,chartHeight:150,rowGap:230,fontSize:14}}});
 return Object.fromEntries(['wide','narrow'].map(L=>{
 const narrow=L==='narrow',shapes=bars.frame[L],positions=bars.positions[L].items;
 for(let i=0;i<s.ids.length;i++){const p=positions[s.ids[i]].box;shapes.push({type:'text',id:'slot-'+i,x:p.x+p.w/2,y:narrow?250+Math.floor(i/5)*380:310,text:'['+i+']',size:12,anchor:'middle',tone:'muted'});}
 Object.entries(s.pointers??{}).forEach(([label,index],k)=>{const clamped=Math.max(0,Math.min(s.ids.length-1,index)),p=positions[s.ids[clamped]].box,x=index<0?0:index>=s.ids.length?(narrow?400:1000):p.x+p.w/2,y=narrow?278+Math.floor(clamped/5)*380+k*17:335+k*19;shapes.push({type:'text',id:prefix+'-pointer-'+label,x,y,text:label+'='+index,size:14,tone:'ink',anchor:index<0?'start':index>=s.ids.length?'end':'middle',on:stage.card({title:'Pointer '+label,rows:[['Index',String(index)]],blocks:[{type:'p',text:pointerRoles[label]??'Exact index in this captured trace.'}]}),tab:true,label:'Inspect pointer '+label});});
 (s.ranges??[]).forEach((r,k)=>{for(let row=Math.floor(r.from/(narrow?5:10));row<=Math.floor(r.to/(narrow?5:10));row++){const cols=narrow?5:10,a=positions[s.ids[Math.max(r.from,row*cols)]].box,b=positions[s.ids[Math.min(r.to,row*cols+cols-1)]].box,y=(narrow?350+row*380:410)+k*19;shapes.push({type:'line',id:prefix+'-range-'+k+'-'+row,x1:a.x,y1:y,x2:b.x+b.w,y2:y,w:3,tone:'teal',on:stage.card({title:r.label,rows:[['Inclusive from',String(r.from)],['Inclusive to',String(r.to)]],blocks:[{type:'p',text:'This bracket includes both endpoints. Empty ranges are omitted.'}]}),tab:true,label:'Inspect '+r.label+' '+r.from+' through '+r.to});shapes.push({type:'text',id:prefix+'-range-label-'+k+'-'+row,x:a.x,y:y+15,text:r.label.replace(/\u2265/g,'>='),size:12,tone:'teal',on:shapes.at(-1).on,tab:true,label:'Inspect '+r.label});}});
 shapes.push({type:'chip',id:prefix+'-trace',x:20,y:narrow?805:510,w:narrow?360:960,h:38,text:'Trace '+s.ordinal+' | '+s.phase,value:'Inspect recorded step and explanation',size:13,vsize:11,on:detail,tab:true,label:'Inspect current trace'});return [L,shapes];
 }));
}
export default function scene({scenario,lib,stage}){
 if(scenario==='explore'){
 const states={};for(const pattern of ['shuffled','ascending','descending'])for(const pivot of ['last','median3']){const run=buildRun({lib,pattern,pivot});for(const checkpoint of ['start','partition','done']){const s=run.steps[run.checkpoints[checkpoint]],st=step(lib,stage,run,s);states[[pattern,pivot,checkpoint].join('|')]={...st,id:[pattern,pivot,checkpoint].join('|'),caption:pattern+' input | '+pivot+' pivot | '+checkpoint+': '+s.title,why:'Compare actual partition splits and totals. Median of three does not guarantee balance for all inputs.'};}}
 return {explore:{controls,initial,states}};
 }
 const run=buildRun({lib,pattern:scenario==='random'?'shuffled':'ascending',pivot:scenario==='median3'?'median3':'last'});return {steps:run.steps.map(s=>step(lib,stage,run,s))};
}

export function widgets(run,s){
 const hits=run.code.lines.map((_,i)=>run.steps.slice(0,s.ordinal+1).filter(x=>x.line===i+1).length);
 return [{kind:'code',id:'source',title:'Exact executed source',language:run.code.language,lines:run.code.lines,current:s.line,hits},
 {kind:'facts',id:'facts',title:'Current variables and counters',items:Object.entries({...snapshotFacts(s)}).map(([id,value])=>({id,label:id,value}))},
 {kind:'stack',id:'stack',title:'Captured call stack',frames:s.stack.map((label,i)=>({id:'call-'+i,label}))},
 {kind:'note',text:'Recorded line hits through this cursor: '+hits.flatMap((n,i)=>n?[(i+1)+': '+n]:[]).join(' | ')}];
}
export function step(lib,stage,run,s){return {id:s.id,short:s.title,caption:s.title,...(s.why?{why:prose(s.why).length<=130?prose(s.why):'Inspect an item for the complete explanation and numeric bounds.'}:{}),frame:picture(lib,stage,run,s),aside:widgets(run,s)};}

/** Whole-run history is explicitly separate from the current cursor readings. */
export function itemCard(stage,run,s,id){
 const j=run.journeys[id];if(!j)return null;const at=s.ids.indexOf(id);if(at<0)return null;
 return stage.card({title:'Item '+id+' | value '+j.value,rows:[['Current index',String(at)],['Current value',String(s.values[at])],['Current role',s.marks[at]??'unmarked'],['Trace ordinal',String(s.ordinal)],['Initial index',String(j.initial)],['Final index',String(j.final)],['Recorded comparison-mark participation',String(j.comparisons)]],blocks:[...(run.pivot==='median3'?[{type:'p',text:'Median of three improves this sorted example but cannot guarantee balanced partitions for every input. Selection performs three element comparisons per partition.'}]:[]),{type:'p',text:'Full-run history, including future steps: identities follow items across swaps. Self-swaps count as executed swaps but create no positional move. Comparison-mark participation is not the total algorithm comparison count.'},{type:'table',title:'Full-run positions and moves (trace ordinals)',columns:['Ordinal','Position','Moved'],rows:j.positions.map((p,i)=>[String(i),String(p),j.moves.includes(i)?'yes':'no'])},{type:'p',text:prose(s.explain)},...(s.why?[{type:'p',text:prose(s.why)}]:[]),{type:'table',title:'Full-run totals and explanatory bounds',columns:['Metric','Value','Bound / note'],rows:run.stats.map(x=>[x.label,String(x.value),x.note??''])}]});
}

export const controls=[{id:'pattern',label:'Input pattern',kind:'single',options:['shuffled','ascending','descending'].map(value=>({value,label:value}))},{id:'pivot',label:'Pivot rule',kind:'single',options:['last','median3'].map(value=>({value,label:value}))},{id:'checkpoint',label:'Checkpoint',kind:'steps',options:['start','partition','done'].map(value=>({value,label:value}))}];
export const initial={pattern:'shuffled',pivot:'last',checkpoint:'start'};

export function snapshotFacts(s){return {...s.vars,...s.counters,...Object.fromEntries(Object.entries(s.pointers??{}).filter(([k])=>!Object.hasOwn(s.vars,k)).map(([k,v])=>['pointer '+k,v])),...Object.fromEntries((s.ranges??[]).map((r,i)=>['range '+i+' '+r.label,r.from+'..'+r.to]))};}

const pointerRoles={i:'Boundary: the next slot for an item smaller than the pivot. It can sit outside the array at a trace boundary.',j:'Scan: the candidate index tested against the pivot in this snapshot.',lo:'Inclusive first index of the current recursive range.',hi:'Inclusive last index of the current recursive range; partition holds the pivot here.',mid:'Middle index used with lo and hi for the median-of-three candidates.',p:'Returned partition index: the pivot is now in its final position here.'};
