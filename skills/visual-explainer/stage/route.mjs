/** Route parser returns a resolved target or null; malformed input never throws. */
export function createRoutes(){
 function resolve(target,shapes,cards){
  const exact=shapes.find(s=>s.id===target&&s.on);
  const candidates=exact?[exact]:shapes.filter(s=>s.on&&s.aliases?.includes(target));
  if(candidates.length!==1)return null;
  const shape=candidates[0],selection={sid:shape.id,on:shape.on};
  if(!exact)for(const b of cards[shape.on]?.blocks??[])if(b.fieldAliases&&Object.hasOwn(b.fieldAliases,target))return {...selection,blockId:b.id,fieldPath:b.fieldAliases[target],alias:target};
  return selection;
 }
 function parse(hash,data,layout='wide'){
  try{
   if(typeof hash!=='string'||!hash.startsWith('#'))return null;
   const body=hash.slice(1);let id,step,selected,alias,term;
   if(body.startsWith('scenario=')){
    decodeURIComponent(body.replace(/\+/g,' '));
    const query=new URLSearchParams(body);id=query.get('scenario');step=query.get('step');alias=query.get('field');term=query.get('term');
   }else{
    const parts=body.split('/');if(parts.length<2||parts.length>3)return null;
    id=decodeURIComponent(parts[0]);step=decodeURIComponent(parts[1]);
    if(parts.length===3){if(!parts[2].startsWith('sel='))return null;selected=decodeURIComponent(parts[2].slice(4));}
   }
   const scenario=data.scenarios.find(s=>s.id===id);if(!scenario)return null;
   if(scenario.explore){
    if(!Object.hasOwn(scenario.explore.states,step))return null;
    const state=scenario.explore.states[step],shapes=[...data.layouts[layout].base,...state.frame[layout]],selection=selected!==undefined?resolve(selected,shapes,data.cards):null;
    if(selected!==undefined&&!selection)return null;
    return {scenario:id,key:step,cursor:Object.keys(scenario.explore.states).indexOf(step),selection};
   }
   let cursor=scenario.steps.findIndex(s=>s.id!==undefined&&s.id===step);
   if(cursor<0){if(!/^[1-9]\d*$/.test(step??''))return null;const ordinal=Number(step);if(!Number.isSafeInteger(ordinal)||ordinal>scenario.steps.length)return null;cursor=ordinal-1;}
   const shapes=[...data.layouts[layout].base,...scenario.steps[cursor].frame[layout]];
   let selection=null;
   if(selected)selection=resolve(selected,shapes,data.cards);
   else if(alias||term){selection=resolve(alias||term,shapes,data.cards);if(!selection&&term&&data.terms.some(t=>t.id===term))selection={term};}
   return {scenario:id,cursor,selection};
  }catch{return null;}
 }
 const hash=(scenario,cursor,selection)=>`#${encodeURIComponent(scenario)}/${typeof cursor==='string'?encodeURIComponent(cursor):cursor+1}${selection?.sid?`/sel=${encodeURIComponent(selection.alias??selection.sid)}`:''}`;
 return {parse,hash,resolve};
}
export const routes=createRoutes();
