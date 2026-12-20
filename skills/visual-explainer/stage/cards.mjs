import {numeric} from './channels.mjs';
import {stateEntries} from './explore.mjs';
/** Card JSON stays author-owned. Only the legacy core's kind/subtitle names are normalized. */
export function normalizeCard(card){
 const out={...card};
 if(out.sub===undefined&&out.subtitle!==undefined)out.sub=out.subtitle;
 delete out.subtitle;
 if(typeof out.badge==='string')out.badge={text:out.badge};
 if(Array.isArray(out.blocks))out.blocks=out.blocks.map(b=>{if(!b||typeof b!=='object')return b;const next={...b,type:b.type??b.kind};delete next.kind;return next;});
 return out;
}

/** Pure indexes shared by tests and the offline inspector; never annotate author data. */
export function createCardFields(){
 function index(block){
  const rows=new Map();
  const visit=(children,prefix='')=>children.forEach((field,i)=>{const path=prefix?`${prefix}.${i}`:String(i);rows.set(path,field);if(field.children)visit(field.children,path);});
  visit(block.type==='bytes'?block.view.root.children:block.fields);return rows;
 }
 function deepest(block,offset){let best=null,depth=-1;for(const [path,f]of index(block)){const d=path.split('.').length;if(f.len>0&&offset>=f.start&&offset<f.start+f.len&&d>depth){best=path;depth=d;}}return best;}
 function alias(card,name){for(const b of card?.blocks??[])if(b.fieldAliases&&Object.hasOwn(b.fieldAliases,name))return {blockId:b.id,fieldPath:b.fieldAliases[name]};return null;}
 function reconcile(selection,shapes,cards){
  if(!selection||selection.term)return selection;
  let on=selection.on;if(selection.sid){const owner=shapes.find(s=>s.id===selection.sid&&s.on);if(!owner)return null;on=owner.on;}
  if(!Object.hasOwn(cards,on))return null;
  if(on!==selection.on){const {blockId,fieldPath,alias,byte,...rest}=selection;return {...rest,on};}
  if(selection.blockId!==undefined){const b=cards[on].blocks?.find(b=>b.id===selection.blockId),uncovered=b?.type==='bytes'&&Number.isInteger(selection.byte)&&selection.byte>=0&&selection.byte<b.view.bytes.length&&selection.fieldPath===null;if(!b||!['bytes','msg'].includes(b.type)||(!uncovered&&!index(b).has(selection.fieldPath))){const {blockId,fieldPath,alias,byte,...rest}=selection;return rest;}}
  return {...selection};
 }
 return {index,deepest,alias,reconcile};
}
export const cardFields=createCardFields();

function validateDepth(ck,q,b,string){
 const bytes=b.type==='bytes',length=bytes?b.view?.bytes?.length:b.text?.length;
 ck.text(`${q}.id`,b.id);
 if(bytes){
  string(`${q}.view.title`,b.view?.title);string(`${q}.view.note`,b.view?.note,true);
  if(ck.array(`${q}.view.bytes`,b.view?.bytes))b.view.bytes.forEach((v,i)=>{if(!Number.isInteger(v)||v<0||v>255)ck.error(`${q}.view.bytes[${i}]`,'integer byte in [0,255] required');});
  if(b.view?.root?.name!=='root')ck.error(`${q}.view.root.name`,'synthetic root required');
 }else string(`${q}.text`,b.text);
 function fields(rows,p,parent){
  if(!ck.array(p,rows))return;
  let lastStart=-1;const ranges=[];
  rows.forEach((f,i)=>{
   const fp=`${p}[${i}]`;if(!f||typeof f!=='object'){ck.error(fp,'field object required');return;}
   string(`${fp}.name`,f.name);string(`${fp}.value`,f.value,!bytes);string(`${fp}.desc`,f.desc,true);
   const valid=Number.isInteger(f.start)&&Number.isInteger(f.len)&&f.start>=0&&f.len>=0&&f.start+f.len<=length;
   if(!valid)ck.error(fp,'nonnegative integer span inside data required');
   if(valid&&parent&&(f.start<parent.start||f.start+f.len>parent.start+parent.len))ck.error(fp,'child outside parent range');
   if(!bytes&&f.start<lastStart)ck.error(`${fp}.start`,'message fields must be sorted');lastStart=f.start;
   if(valid&&f.len>0){if(ranges.some(r=>f.start<r.start+r.len&&r.start<f.start+f.len))ck.error(fp,'overlapping sibling fields');ranges.push(f);}
   if(bytes)fields(f.children,`${fp}.children`,valid?f:null);
  });
 }
 fields(bytes?b.view?.root?.children:b.fields,bytes?`${q}.view.root.children`:`${q}.fields`,null);
}

/** Aggregate exact-path diagnostics, including references after the registry is complete. */
export function validateCards(ck,data,tones,styles){
 const string=(p,v,optional=false)=>{if(v===undefined&&optional)return;if(typeof v!=='string')ck.error(p,'string required');};
 const choice=(p,v,values)=>{if(v!==undefined&&!values.includes(v))ck.error(p,`expected one of ${values.join(', ')}`);};
 const cardRef=(p,v)=>{if(typeof v!=='string'||!Object.hasOwn(data.cards,v))ck.error(p,'unknown registered card');};
 const contexts=new Map();
 for(const sc of data.scenarios)for(const [,st]of stateEntries(sc))for(const [layout,l]of Object.entries(data.layouts)){
  const shapes=[...l.base,...st.frame[layout]],reachable=new Set(shapes.map(s=>s.on));
  for(const w of Array.isArray(st.aside)?st.aside:[])if(w?.kind==='chips')for(const it of Array.isArray(w.items)?w.items:[])if(it?.on)reachable.add(it.on);
  for(const id of reachable){
   if(!Object.hasOwn(data.cards,id))continue;
   if(!contexts.has(id))contexts.set(id,[]);contexts.get(id).push(shapes);
   for(const [ri,row]of (Array.isArray(data.cards[id].rows)?data.cards[id].rows:[]).entries())if(row&&!Array.isArray(row)&&typeof row==='object')numeric(ck,`cards.${id}.rows[${ri}].value`,row.value,st.channels??{});
   for(const b of Array.isArray(data.cards[id].blocks)?data.cards[id].blocks:[])if(b?.type==='chips')for(const it of Array.isArray(b.items)?b.items:[]){
    const target=it?.sid!==undefined?shapes.find(s=>s.id===it.sid)?.on:it?.on;
    if(target)reachable.add(target);
   }
  }
 }
 for(const [id,c]of Object.entries(data.cards)){
  const p=`cards.${id}`;ck.text(`${p}.title`,c?.title);choice(`${p}.tone`,c?.tone,tones);string(`${p}.sub`,c?.sub,true);
  if(c?.badge!==undefined){string(`${p}.badge.text`,c.badge?.text);choice(`${p}.badge.tone`,c.badge?.tone,tones);}
  if(c?.rows!==undefined&&ck.array(`${p}.rows`,c.rows))c.rows.forEach((r,i)=>{if(r&&!Array.isArray(r)&&typeof r==='object'){ck.text(`${p}.rows[${i}].label`,r.label);if(!Number.isFinite(r.value)&&(!r.value||typeof r.value!=='object'||Array.isArray(r.value)))ck.error(`${p}.rows[${i}].value`,'numeric binding required');string(`${p}.rows[${i}].unit`,r.unit,true);if(Object.keys(r).some(k=>!['label','value','unit','decimals'].includes(k)))ck.error(`${p}.rows[${i}]`,'unsupported live row property');if(r.decimals!==undefined&&(!Number.isInteger(r.decimals)||r.decimals<0||r.decimals>6))ck.error(`${p}.rows[${i}].decimals`,'integer decimals 0..6 required');}else if(!Array.isArray(r)||r.length!==2||!r.every(x=>typeof x==='string'))ck.error(`${p}.rows[${i}]`,'expected [label,value] string pair');});
  if(c?.blocks!==undefined&&ck.array(`${p}.blocks`,c.blocks))c.blocks.forEach((b,i)=>{
   const q=`${p}.blocks[${i}]`;string(`${q}.title`,b?.title,true);
   switch(b?.type){
    case 'bytes':case 'msg':validateDepth(ck,q,b,string);break;
    case 'p':case 'code':string(`${q}.text`,b.text);if(b.type==='code')string(`${q}.language`,b.language,true);break;
    case 'hex':
     if(typeof b.hex!=='string'||!/^(?:[\da-f]{2})*$/i.test(b.hex))ck.error(`${q}.hex`,'even hexadecimal digits required');
     string(`${q}.note`,b.note,true);
     if(b.hi!==undefined&&ck.array(`${q}.hi`,b.hi))b.hi.forEach((n,j)=>{if(!Number.isInteger(n)||n<0||n>=b.hex?.length/2)ck.error(`${q}.hi[${j}]`,'byte index out of range');});break;
    case 'fields':
     if(ck.array(`${q}.rows`,b.rows))b.rows.forEach((r,j)=>{if(!Array.isArray(r)||![2,3].includes(r.length)||!r.every(x=>typeof x==='string'))ck.error(`${q}.rows[${j}]`,'expected [name,value,description?] strings');});break;
    case 'table':
     if(ck.array(`${q}.columns`,b.columns))b.columns.forEach((s,j)=>string(`${q}.columns[${j}]`,s));
     if(ck.array(`${q}.rows`,b.rows))b.rows.forEach((r,j)=>{if(!Array.isArray(r)||r.length!==b.columns?.length||!r.every(x=>typeof x==='string'))ck.error(`${q}.rows[${j}]`,'row must match column count with string cells');});break;
    case 'list':if(ck.array(`${q}.items`,b.items))b.items.forEach((s,j)=>string(`${q}.items[${j}]`,s));break;
    case 'chips':
     if(ck.array(`${q}.items`,b.items))b.items.forEach((it,j)=>{
      const ip=`${q}.items[${j}]`;string(`${ip}.text`,it?.text);choice(`${ip}.tone`,it?.tone,tones);choice(`${ip}.style`,it?.style,styles);
      if(it?.on!==undefined)cardRef(`${ip}.on`,it.on);
      if(it?.sid!==undefined){ck.text(`${ip}.sid`,it.sid);
       // A shared card's chips must work everywhere that card is visible.
       let found=false;for(const shapes of contexts.get(id)??[]){found=true;
        const target=shapes.find(s=>s.id===it.sid&&s.on);
        if(!target)ck.error(`${ip}.sid`,'unknown card-bearing active object');
        else if(it.on!==undefined&&it.on!==target.on)ck.error(`${ip}.on`,'card disagrees with target object');
       }
       if(!found)ck.error(`${ip}.sid`,'card has no active object context');
      }
     });break;
    default:ck.error(`${q}.type`,'unknown card block');
   }
  });
  const blockIds=new Set(),aliases=new Set();
  for(const [i,b]of (Array.isArray(c?.blocks)?c.blocks:[]).entries())if(['bytes','msg'].includes(b?.type)){
   const q=`${p}.blocks[${i}]`;if(blockIds.has(b.id))ck.error(`${q}.id`,'duplicate depth block ID');blockIds.add(b.id);
   if(b.fieldAliases!==undefined){
    if(!b.fieldAliases||typeof b.fieldAliases!=='object'||Array.isArray(b.fieldAliases)){ck.error(`${q}.fieldAliases`,'alias map required');continue;}
    // Only index fields after their structural validation has succeeded.
    if(ck.errors.some(e=>e.startsWith(q+':')||e.startsWith(q+'.')))continue;
    const paths=cardFields.index(b);
    for(const [name,path]of Object.entries(b.fieldAliases)){
     const ap=`${q}.fieldAliases.${name}`;
     if(!name||aliases.has(name))ck.error(ap,'duplicate or empty field alias');aliases.add(name);
     if(typeof path!=='string'||!paths.has(path))ck.error(ap,'unknown field path');
    }
   }
  }
 }
 // Resolve alias ownership across both layouts for each mounted state.
 for(const [si,sc]of data.scenarios.entries())for(const [suffix,st]of stateEntries(sc)){
  const entries=Object.entries(data.layouts).flatMap(([layout,l])=>[...l.base.map((s,i)=>({s,path:`base.${layout}[${i}]`})),...st.frame[layout].map((s,i)=>({s,path:`scenarios[${si}].${suffix}.frame.${layout}[${i}]`}))]),all=entries.map(e=>e.s),ids=new Set(all.map(s=>s.id)),owners=new Map();
  for(const {s,path}of entries)for(const [i,a]of (Array.isArray(s.aliases)?s.aliases:[]).entries()){
   const p=`${path}.aliases[${i}]`;
   if(owners.has(a)&&owners.get(a)!==s.id)ck.error(p,'alias resolves to multiple different shapes');owners.set(a,s.id);
   if(ids.has(a))ck.error(p,'alias collides with active shape ID');
  }
  for(const s of all)for(const [i,b]of (data.cards[s.on]?.blocks??[]).entries())for(const a of Object.keys(b?.fieldAliases??{}))if(ids.has(a))ck.error(`cards.${s.on}.blocks[${i}].fieldAliases.${a}`,'alias collides with active shape ID');
 }
}
