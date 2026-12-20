/** Build-time adapters shared by the maintained scenes; no browser model code. */
export const clean=value=>JSON.parse(JSON.stringify(value, (key,v)=>key==='head'&&v===true?'arrow':v));
export function moduleMeta(id,spec){return clean({...spec.meta,format:'anime-gen/3',id,terms:spec.terms,about:spec.about,layouts:Object.fromEntries(Object.entries(spec.layouts).map(([k,l])=>[k,{view:l.view,below:l.below}])),scenarios:spec.scenarios.map(s=>({id:s.id,label:s.label,question:s.question,nav:s.nav,...(s.explore?{explore:true}:{})}))});}
export function scenarioData(s){return clean(s.explore?{views:s.views,explore:s.explore}:{views:s.views,steps:s.steps.map((st,i)=>({...st,id:st.id??`step-${i+1}`,aside:st.aside?.map(w=>w.kind==='bar'?{kind:'bar',label:w.label,items:w.parts.map(p=>({label:p.text,value:p.value,tone:p.tone}))}:w.kind==='chips'?{kind:'chips',label:[w.label,w.right].filter(Boolean).join(' — '),items:w.items.map(it=>({sid:it.sid,label:it.text,tone:it.tone,on:it.on}))}:w)}))});}
/** Preserve complete recursive byte fields and expose their exact legacy names. */
export function viewBlocks(views=[]){const seen=new Set();return views.map((view,i)=>{
 const fieldAliases={};
 const walk=(fields,prefix='')=>fields.forEach((f,j)=>{const path=prefix?`${prefix}.${j}`:String(j);if(!seen.has(f.name)){fieldAliases[f.name]=path;seen.add(f.name);}walk(f.children,path);});
 walk(view.root.children);
 return {type:'bytes',id:`view-${i}`,view,fieldAliases};
});}
