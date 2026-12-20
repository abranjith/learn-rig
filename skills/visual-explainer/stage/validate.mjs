import {createNumericResolver} from './values.mjs';
const resolveNumeric=createNumericResolver();
import {validatePlot,validateTrace} from './widgets.mjs';
import {numeric,binding} from './channels.mjs';
import {validPath} from './path.mjs';
import {stateEntries} from './explore.mjs';
import {validateCards} from './cards.mjs';
/** Shared exact-path contract diagnostics. */
export const FORMAT = 'anime-gen/3';
export const GEOM = {rect:['x','y','w','h'],chip:['x','y','w','h'],text:['x','y'],circle:['cx','cy','r'],arc:['cx','cy','r','a0','a1'],line:['x1','y1','x2','y2'],path:['x','y','rotate']};
export const TONES=['blue','violet','green','amber','red','teal','grey','ink','muted'];
export const STYLES=['solid','soft','outline','dashed','ghost','hollow','track','plain','hit'];
export class BuildError extends Error {
  constructor(errors,warnings=[]) {super(errors.join('\n'));this.name='BuildError';this.errors=errors;this.warnings=warnings;}
}
export class Diagnostics {
  errors=[]; warnings=[];
  error(p,msg) {this.errors.push(`${p}: ${msg}`);}
  text(p,v,optional=false,budget) {
    if(optional && v===undefined)return;
    if(typeof v!=='string'||!v.trim())this.error(p,'nonempty text required');
    else if(budget && v.length>budget)this.warnings.push(`${p}: ${v.length} characters exceeds ${budget} character budget`);
  }
  array(p,v,min=0) {if(!Array.isArray(v)||v.length<min){this.error(p,`array with at least ${min} item(s) required`);return false;}return true;}
  finish(){if(this.errors.length)throw new BuildError(this.errors,this.warnings);}
}
/** Snapshot finite plain JSON, rejecting coercion, cycles, buffers and functions. */
export function snapshot(v,p='scene',active=new Set()) {
  if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return v;
  if(!v||typeof v!=='object'||(!Array.isArray(v)&&![Object.prototype,null].includes(Object.getPrototypeOf(v))))throw new BuildError([`${p}: finite JSON value required`]);
  if(active.has(v))throw new BuildError([`${p}: cyclic JSON value`]);active.add(v);
  const out=Array.isArray(v)?v.map((x,i)=>snapshot(x,`${p}[${i}]`,active)):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,snapshot(x,`${p}.${k}`,active)]));
  active.delete(v);return out;
}
export function view(ck,p,v){if(!Array.isArray(v)||v.length!==4||!v.every(Number.isFinite)||v[2]<=0||v[3]<=0)ck.error(p,'expected [finite x, finite y, positive width, positive height]');}
export function validateMeta(ck,m){
  if(!m||m.format!==FORMAT){ck.error('meta.format',m?.format==='anime-gen/2'||m?.kit?'anime-gen/2 is unsupported. See visual-explainer/references/migrating.md.':`expected ${FORMAT}`);return;}
  ck.text('meta.id',m.id);ck.text('meta.title',m.title);
  for(const k of ['subtitle','stageLabel','hint'])ck.text(`meta.${k}`,m[k],true);
  if(m.aside!==undefined&&!['right','under'].includes(m.aside))ck.error('meta.aside','expected right or under');
  if(!m.layouts?.wide)ck.error('meta.layouts.wide','required');
  for(const [k,l] of Object.entries(m.layouts??{})){
    if(!['wide','narrow'].includes(k))ck.error(`meta.layouts.${k}`,'undeclared layout');
    view(ck,`meta.layouts.${k}.view`,l?.view);
    if(l?.below!==undefined&&(k!=='narrow'||!Number.isFinite(l.below)||l.below<=0))ck.error(`meta.layouts.${k}.below`,'positive narrow breakpoint required');
  }
  if(ck.array('meta.scenarios',m.scenarios,1)){
    const ids=new Set();m.scenarios.forEach((s,i)=>{
      const p=`meta.scenarios[${i}]`;for(const k of ['id','label','question'])ck.text(`${p}.${k}`,s?.[k]);
      if(ids.has(s?.id))ck.error(`${p}.id`,'duplicate scenario ID');ids.add(s?.id);
      if(s?.nav!==undefined&&!['dots','list'].includes(s.nav))ck.error(`${p}.nav`,'expected dots or list');
      if(s?.explore!==undefined&&typeof s.explore!=='boolean')ck.error(`${p}.explore`,'boolean required');
    });
  }
}
export function validateFrames(ck,data){
  data.scenarios.forEach((s,si)=>{
    const p=`scenarios[${si}]`;
    for(const [k,v]of Object.entries(s.views??{})){if(!data.layouts[k])ck.error(`${p}.views.${k}`,'undeclared layout');view(ck,`${p}.views.${k}`,v);}
    if(!s.explore&&!ck.array(`${p}.steps`,s.steps,1))return;
    const stepIds=new Set(),types=new Map();
    stateEntries(s).forEach(([suffix,st])=>{
      const sp=`${p}.${suffix}`;ck.text(`${sp}.caption`,st?.caption,false,200);ck.text(`${sp}.why`,st?.why,true,130);ck.text(`${sp}.short`,st?.short,!!s.explore||s.nav!=='list');
      if(st?.id!==undefined){ck.text(`${sp}.id`,st.id);if(stepIds.has(st.id))ck.error(`${sp}.id`,'duplicate step ID');stepIds.add(st.id);}
      for(const k of Object.keys(st?.frame??{}))if(!data.layouts[k])ck.error(`${sp}.frame.${k}`,'undeclared layout');
      for(const k of Object.keys(data.layouts)){
        if(!ck.array(`${sp}.frame.${k}`,st?.frame?.[k]))continue;
        const seen=new Set();[...data.layouts[k].base,...st.frame[k]].forEach((a,j)=>{
          const ap=`${sp}.frame.${k}[${j}]`;ck.text(`${ap}.id`,a?.id);
          if(seen.has(a?.id))ck.error(`${ap}.id`,'duplicate visible ID');seen.add(a?.id);
          if(!GEOM[a?.type]){ck.error(`${ap}.type`,'unknown primitive');return;}
          if(types.has(a.id)&&types.get(a.id)!==a.type)ck.error(`${ap}.type`,'stable ID changed primitive type');types.set(a.id,a.type);
          for(const g of GEOM[a.type])numeric(ck,`${ap}.${g}`,a[g],st.channels??{});
        });
      }
    });
  });
}

/** Shape/card/widget dispatch is deliberately closed until owning features extend it. */
export function validateObjects(ck,data){
  const choice=(p,v,values)=>{if(v!==undefined&&!values.includes(v))ck.error(p,`expected one of ${values.join(', ')}`);};
  validateCards(ck,data,TONES,STYLES);
  const on=(p,v)=>{if(v!==undefined&&(typeof v!=='string'||!Object.hasOwn(data.cards,v)))ck.error(p,'unknown registered card');};
  const common=['id','type','tone','style','link','on','reveal','enter','exit','draw','tab','label','legend','title','nodim','aliases'];
  const extra={rect:['rx'],chip:['text','value','tag','size','vsize','tsize','pad','rx'],text:['text','size','weight','anchor','mono','outline'],circle:['halo'],arc:['w','cap','head','headL','headR'],line:['w','head','headL'],path:['d','spin']};
  function shape(s,p,channels={}){
    if(!GEOM[s?.type])return;
    const allowed=new Set([...common,...GEOM[s.type],...extra[s.type]]);
    for(const k of Object.keys(s))if(!allowed.has(k))ck.error(`${p}.${k}`,'unsupported shape property');
    if(s.type==='path'&&!validPath(s.d))ck.error(`${p}.d`,'valid finite SVG path required');
    if(s.type==='path'&&s.spin!==undefined){numeric(ck,`${p}.spin`,s.spin,channels);if(binding(s.spin)&&s.spin.samples!==undefined)ck.error(`${p}.spin.samples`,'sampled spin is unsupported; bind an affine numeric speed channel');}
    ck.text(`${p}.id`,s.id);choice(`${p}.tone`,s.tone,TONES);choice(`${p}.style`,s.style,STYLES);on(`${p}.on`,s.on);
    for(const k of ['w','h','r','rx','pad'])if(s[k]!==undefined){if(binding(s[k])&&ck.errors.some(e=>e.startsWith(`${p}.${k}:`)||e.startsWith(`${p}.${k}.`)))continue;const v=binding(s[k])&&GEOM[s.type].includes(k)?resolveNumeric(s[k],channels):s[k];if(!Number.isFinite(v)||v<0||(s[k]?.samples??[]).some(a=>a[1]*(s[k].scale??1)+(s[k].offset??0)<0))ck.error(`${p}.${k}`,'nonnegative finite size required');}
    for(const k of ['size','vsize','tsize','headL','headR','weight'])if(s[k]!==undefined&&(!Number.isFinite(s[k])||s[k]<=0))ck.error(`${p}.${k}`,'positive finite size required');
    if(['line','arc'].includes(s.type)&&s.w!==undefined&&s.w<=0)ck.error(`${p}.w`,'positive stroke size required');
    if(s.type==='arc'&&s.a1<s.a0)ck.error(`${p}.a1`,'arc span cannot be negative');
    choice(`${p}.anchor`,s.anchor,['start','middle','end']);choice(`${p}.halo`,s.halo,TONES);choice(`${p}.cap`,s.cap,['butt','round']);choice(`${p}.head`,s.head,s.type==='arc'?['arrow','dot']:['arrow']);
    for(const k of ['draw','tab','nodim','mono','outline'])if(s[k]!==undefined&&typeof s[k]!=='boolean')ck.error(`${p}.${k}`,'boolean required');
    if(s.draw&&!['line','arc'].includes(s.type))ck.error(`${p}.draw`,'draw requires line or arc');
    for(const k of ['text','value','tag','link','label','legend','title'])if(s[k]!==undefined&&typeof s[k]!=='string')ck.error(`${p}.${k}`,'text required');
    if(['text','chip'].includes(s.type)&&typeof s.text!=='string')ck.error(`${p}.text`,'text required');
    if(s.aliases!==undefined&&ck.array(`${p}.aliases`,s.aliases))s.aliases.forEach((a,i)=>ck.text(`${p}.aliases[${i}]`,a));
    for(const k of ['enter','exit'])if(s[k]!==undefined){
      if(!s[k]||typeof s[k]!=='object'||Array.isArray(s[k]))ck.error(`${p}.${k}`,'partial geometry required');
      else{for(const [g,v]of Object.entries(s[k]))if(!GEOM[s.type].includes(g)||!Number.isFinite(v)||binding(s[g]))ck.error(`${p}.${k}.${g}`,'literal unbound primitive geometry key required');
        const overlay={...s,...s[k]};for(const g of ['w','h','r'])if(overlay[g]<0)ck.error(`${p}.${k}.${g}`,'negative geometry');
        if(s.type==='arc'&&overlay.a1<overlay.a0)ck.error(`${p}.${k}.a1`,'negative span');}
    }
    if(s.reveal!==undefined&&ck.array(`${p}.reveal`,s.reveal))s.reveal.forEach((r,i)=>{if(!GEOM[r?.type])ck.error(`${p}.reveal[${i}].type`,'unknown primitive');else{for(const g of GEOM[r.type])numeric(ck,`${p}.reveal[${i}].${g}`,r[g],channels);shape(r,`${p}.reveal[${i}]`,channels);}});
  }
  data.scenarios.forEach((s,si)=>stateEntries(s).forEach(([suffix,st])=>{
    const p=`scenarios[${si}].${suffix}`;
    for(const [layout,l]of Object.entries(data.layouts))l.base.forEach((a,i)=>shape(a,`base.${layout}[${i}]`,st.channels??{}));
    let moving=Object.values(st.rates??{}).some(v=>v!==0);
    const checkSpin=(a,q)=>{if(!a||typeof a!=='object')return;if(a.type==='path'&&a.spin!==undefined){const v=binding(a.spin)?(st.channels?.[a.spin.channel]??0)*(a.spin.scale??1)+(a.spin.offset??0):a.spin;
      if(v!==0||binding(a.spin)){moving=true;if(s.explore)ck.error(`${q}.spin`,'Explore cannot play spin');}}
      for(const [i,r]of (Array.isArray(a.reveal)?a.reveal:[]).entries())checkSpin(r,`${q}.reveal[${i}]`);};
    for(const [layout,l]of Object.entries(data.layouts))for(const [i,a]of [...l.base,...(st.frame?.[layout]??[])].entries())checkSpin(a,`${p}.frame.${layout}[${i}]`);
    if(moving&&!st.motionNote?.trim())ck.error(`${p}.motionNote`,'visible motion explanation required for spin or rates');
    for(const [layout,frame]of Object.entries(st.frame??{}))if(Array.isArray(frame)){
      frame.forEach((a,j)=>shape(a,`${p}.frame.${layout}[${j}]`,st.channels??{}));
      const visible=[...(data.layouts[layout]?.base??[]),...frame];
      function reveals(a,seen){for(const r of Array.isArray(a.reveal)?a.reveal:[]){if(!r||!GEOM[r.type])continue;if(seen.has(r.id))ck.error(`${p}.frame.${layout}.${a.id}.reveal`,'duplicate visible reveal ID');const next=new Set(seen);next.add(r.id);reveals(r,next);seen.add(r.id);}}
      for(const a of visible)reveals(a,new Set(visible.map(x=>x.id)));
    }
    const widgetIds=new Set();
    if(st.aside!==undefined&&ck.array(`${p}.aside`,st.aside))st.aside.forEach((w,j)=>{
      const q=`${p}.aside[${j}]`;
      if(w?.id!==undefined){ck.text(`${q}.id`,w.id);if(widgetIds.has(w.id))ck.error(`${q}.id`,'duplicate widget ID');widgetIds.add(w.id);}
      ck.text(`${q}.title`,w?.title,true);
      if(['code','facts','stack'].includes(w?.kind)){ck.text(`${q}.id`,w.id);validateTrace(ck,q,w,st.channels??{});return;}
      if(w?.kind==='plot'){ck.text(`${q}.id`,w.id);ck.text(`${q}.title`,w.title,true);validatePlot(ck,q,w,st.channels??{},TONES);return;}
      if(w?.kind==='note'){ck.text(`${q}.text`,w.text);return;}
      if(!['bar','chips'].includes(w?.kind)){ck.error(`${q}.kind`,'unsupported widget; FEAT-013');return;}
      ck.text(`${q}.label`,w.label,true);
      if(ck.array(`${q}.items`,w.items))w.items.forEach((it,k)=>{
        const ip=`${q}.items[${k}]`;ck.text(`${ip}.label`,it?.label);choice(`${ip}.tone`,it?.tone,TONES);
        if(w.kind==='bar'){if(!Number.isFinite(it?.value)||it.value<0)ck.error(`${ip}.value`,'nonnegative finite number required');}
        else{ck.text(`${ip}.sid`,it?.sid);ck.text(`${ip}.link`,it?.link,true);on(`${ip}.on`,it?.on);for(const [layout,l]of Object.entries(data.layouts))if(![...l.base,...(st.frame?.[layout]??[])].some(a=>a.id===it?.sid))ck.error(`${ip}.sid`,'unknown current object');}
      });
    });
  }));
}
