/** Pure selection algebra. Serialized as one closure into the offline runtime. */
export function createExplore(){
 function values(controls,input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==controls.length||Object.keys(input).some(k=>!controls.some(c=>c.id===k)))return null;
  const entries=[];
  for(const c of controls){
   if(!Object.hasOwn(input,c.id))return null;
   const v=input[c.id],allowed=c.options.map(o=>o.value);
   if(c.kind==='multi'){
    if(!Array.isArray(v)||new Set(v).size!==v.length||v.length<(c.min??0)||v.some(x=>!allowed.includes(x)))return null;
    entries.push([c.id,allowed.filter(x=>v.includes(x))]);
   }else{if(typeof v!=='string'||!allowed.includes(v))return null;entries.push([c.id,v]);}
  }
  return Object.fromEntries(entries);
 }
 const key=(controls,input)=>{const v=values(controls,input);return v?controls.map(c=>c.kind==='multi'?v[c.id].join(','):v[c.id]).join('|'):null;};
 function decode(controls,k){
  if(typeof k!=='string')return null;
  const parts=k.split('|');if(parts.length!==controls.length)return null;
  const v=values(controls,Object.fromEntries(controls.map((c,i)=>[c.id,c.kind==='multi'?(parts[i]===''?[]:parts[i].split(',')):parts[i]])));
  return v&&key(controls,v)===k?v:null;
 }
 function select(explore,input){const v=values(explore.controls,input),k=v&&key(explore.controls,v);return v&&Object.hasOwn(explore.states,k)?{values:v,key:k}:null;}
 function transition(explore,current,id,value){
  const c=explore.controls.find(c=>c.id===id);if(!c||!c.options.some(o=>o.value===value))return {reason:'Unknown option.'};
  const old=current.values[id],next=c.kind==='multi'?(old.includes(value)?old.filter(v=>v!==value):[...old,value]):value;
  const candidate=values(explore.controls,{...current.values,[id]:next});
  if(!candidate)return {reason:`Select at least ${c.min??0} option(s).`};
  const k=key(explore.controls,candidate);
  if(Object.hasOwn(explore.disabledStates??{},k))return {reason:explore.disabledStates[k]};
  const result=select(explore,candidate);return result?{...result,changed:k!==current.key}:{reason:'Unavailable state.'};
 }
 function seek(explore,current,id,index,direction){
  const c=explore.controls.find(c=>c.id===id);if(!c||c.kind!=='steps'||!Number.isInteger(index)||![-1,0,1].includes(direction))return null;
  for(let i=index;i>=0&&i<c.options.length;i+=direction){const t=transition(explore,current,id,c.options[i].value);if(!t.reason)return {...t,index:i};if(direction===0)break;}
  return null;
 }
 return {values,key,decode,select,transition,seek};
}
export const explore=createExplore();

/** All consumers share state paths, so diagnostics retain authored keys. */
export function stateEntries(s){return s.explore?Object.entries(s.explore.states).map(([k,st])=>[`explore.states[${JSON.stringify(k)}]`,st]):(s.steps??[]).map((st,i)=>[`steps[${i}]`,st]);}

/** Stop counting as soon as the legal domain cannot be represented safely. */
export function cardinality(controls){
 const limit=BigInt(Number.MAX_SAFE_INTEGER);let total=1n;
 for(const c of controls){
  let count=BigInt(c.options.length);
  if(c.kind==='multi'){
   const n=c.options.length;count=1n;let choose=1n;
   for(let k=1;k<=n-(c.min??0);k++){choose=choose*BigInt(n-k+1)/BigInt(k);count+=choose;if(count>limit)return null;}
  }
  total*=count;if(total>limit)return null;
 }
 return Number(total);
}

// Iterative odometer and subset combinations avoid recursion and materialization.
function* components(c){
 if(c.kind!=='multi'){for(const o of c.options)yield o.value;return;}
 const n=c.options.length;
 for(let size=c.min??0;size<=n;size++){
  const indices=Array.from({length:size},(_,i)=>i);
  while(true){yield indices.map(i=>c.options[i].value).join(',');let j=size-1;while(j>=0&&indices[j]===n-size+j)j--;if(j<0)break;indices[j]++;for(let k=j+1;k<size;k++)indices[k]=indices[k-1]+1;}
 }
}
function missingExample(controls,known){
 const iter=controls.map(components),parts=iter.map(i=>i.next().value);
 for(let attempts=0;attempts<10000;attempts++){
  const k=parts.join('|');if(!known.has(k))return k;
  let i=iter.length-1;
  for(;i>=0;i--){const next=iter[i].next();if(!next.done){parts[i]=next.value;break;}iter[i]=components(controls[i]);parts[i]=iter[i].next().value;}
  if(i<0)break;
 }
 return null;
}

export function validateSpace(ck,p,e){
 const count=cardinality(e.controls),disabled=e.disabledStates===undefined?{}:e.disabledStates,known=new Set(Object.keys(e.states));
 if(!disabled||typeof disabled!=='object'||Array.isArray(disabled)){ck.error(`${p}.disabledStates`,'reason record required');return;}
 for(const [k,reason]of Object.entries(disabled)){
  const q=`${p}.disabledStates[${JSON.stringify(k)}]`;
  if(!explore.decode(e.controls,k))ck.error(q,'canonical reachable key required');
  if(known.has(k))ck.error(q,'enabled and disabled states overlap');known.add(k);ck.text(q,reason);
 }
 if(count===null)ck.error(`${p}.controls`,'control space exceeds safe representable cardinality');
 else if(count!==known.size){
  const missing=missingExample(e.controls,known);
  if(missing!==null)ck.error(`${p}.states[${JSON.stringify(missing)}]`,`missing legal state (${known.size} of ${count} combinations declared)`);
  else ck.error(`${p}.states`,`${known.size} of ${count} combinations declared; incomplete control space`);
 }
 const budget=e.maxStates===undefined?64:e.maxStates;
 if(!Number.isSafeInteger(budget)||budget<=0)ck.error(`${p}.maxStates`,'positive safe integer required');
 else if(Object.keys(e.states).length>budget)ck.warnings.push(`${p}.states: ${Object.keys(e.states).length} enabled states exceeds ${budget} state budget`);
}

export function normalizeExplore(ck,p,raw){
 const start=ck.errors.length,object=v=>v&&typeof v==='object'&&!Array.isArray(v);
 if(!object(raw)){ck.error(p,'Explore object required');return null;}
 if(!ck.array(`${p}.controls`,raw.controls,1))return null;
 const ids=new Set();
 raw.controls.forEach((c,i)=>{
  const q=`${p}.controls[${i}]`;ck.text(`${q}.id`,c?.id);ck.text(`${q}.label`,c?.label);
  if(ids.has(c?.id))ck.error(`${q}.id`,'duplicate control ID');ids.add(c?.id);
  if(!['multi','single','steps'].includes(c?.kind))ck.error(`${q}.kind`,'expected multi, single or steps');
  if(!ck.array(`${q}.options`,c?.options,1))return;
  const seen=new Set();c.options.forEach((o,j)=>{const r=`${q}.options[${j}]`;ck.text(`${r}.value`,o?.value);ck.text(`${r}.label`,o?.label);if(typeof o?.value==='string'&&/[,|]/.test(o.value))ck.error(`${r}.value`,'commas and pipes are prohibited');if(seen.has(o?.value))ck.error(`${r}.value`,'duplicate option value');seen.add(o?.value);});
  if(c.min!==undefined&&(c.kind!=='multi'||!Number.isInteger(c.min)||c.min<0||c.min>c.options.length))ck.error(`${q}.min`,'multi minimum must be an integer in option range');
 });
 if(!object(raw.states))ck.error(`${p}.states`,'state record required');
 if(ck.errors.length!==start)return null;
 const initial=explore.values(raw.controls,raw.initial);
 if(!initial)ck.error(`${p}.initial`,'exact declared control values required');
 const states=Object.fromEntries(Object.entries(raw.states).map(([k,st])=>{if(!explore.decode(raw.controls,k))ck.error(`${p}.states[${JSON.stringify(k)}]`,'canonical reachable key required');return [k,st];}));
 if(initial&&!Object.hasOwn(states,explore.key(raw.controls,initial)))ck.error(`${p}.initial`,'enabled initial state required');
 const result={...raw,initial,states:Object.fromEntries(Object.entries(states).sort(([a],[b])=>a<b?-1:a>b?1:0))};
 validateSpace(ck,p,result);
 return result;
}
