import {createPlotTools} from './plots.mjs';
import {createNumericResolver} from './values.mjs';
import {createWidgetValues} from './widgets.mjs';
import {normalizeChannels} from './channels.mjs';
import {createExplore,normalizeExplore} from './explore.mjs';
import {normalizeCard,createCardFields} from './cards.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {lib} from '../lib/index.mjs';
import {BuildError,Diagnostics,FORMAT,snapshot,validateMeta,validateFrames,validateObjects} from './validate.mjs';
import {readFileSync} from 'node:fs';
import {createTextFormat,aboutHtml,validateText,escape} from './text.mjs';
import {createPlayer} from './player.mjs';
import {createMotion} from './motion.mjs';
import {layoutAt,viewFor} from './layout.mjs';
import {createRoutes} from './route.mjs';
import {pack,expand,unpool,sizeDiagnostics} from './pack.mjs';
export {BuildError,FORMAT} from './validate.mjs';
export async function loadScene(file){
  let mod;try{mod=await import(pathToFileURL(resolve(file)).href);}catch(e){throw new BuildError([`${file}: import failed: ${e.message}`]);}
  const ck=new Diagnostics();validateMeta(ck,mod.meta);ck.finish();
  if(typeof mod.default!=='function')throw new BuildError(['module.default: synchronous build function required']);return mod;
}
/** Build each layout/scenario once with a fresh registry and immutable snapshots. */
export function buildData(mod){
  const ck=new Diagnostics();validateMeta(ck,mod?.meta);ck.finish();
  if(typeof mod.default!=='function')throw new BuildError(['module.default: synchronous build function required']);
  if(mod.base!==undefined&&typeof mod.base!=='function')throw new BuildError(['module.base: synchronous function required']);
  const meta=snapshot(mod.meta,'meta'),cards={},ids=new Map();
  const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?v.map(canonical):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))):v;
  const stage=Object.freeze({card(v){const copy=normalizeCard(snapshot(v,'stage.card')),key=JSON.stringify(canonical(copy));if(!ids.has(key)){const id=`k${ids.size.toString(36)}`;ids.set(key,id);cards[id]=copy;}return ids.get(key);}});
  function invoke(fn,args,path){try{const raw=fn(args);if(raw&&typeof raw.then==='function'){Promise.resolve(raw).catch(()=>{});throw Error('synchronous return required; promises unsupported');}return snapshot(raw,path);}catch(e){ck.error(path,`build failed: ${e.message}`);return null;}}
  const layouts=Object.fromEntries(Object.entries(meta.layouts).map(([layout,l])=>[layout,{...l,base:mod.base?invoke(mod.base,{layout,lib,stage},`base.${layout}`):[]}]));
  for(const [k,l]of Object.entries(layouts))if(!Array.isArray(l.base)){ck.error(`base.${k}`,'shape array required');l.base=[];}
  const scenarios=meta.scenarios.map((s,i)=>{
    const path=`scenarios[${i}] (${s.id})`,raw=invoke(mod.default,{scenario:s.id,lib,stage},path);
    if(!raw||typeof raw!=='object'||Array.isArray(raw))ck.error(path,'scenario build object required');
    else for(const key of Object.keys(raw))if(!['steps','views','explore'].includes(key))ck.error(`${path}.${key}`,'unsupported scenario build property');
    if(s.explore===true){
      if(raw?.steps!==undefined)ck.error(`${path}.steps`,'cannot mix guided steps and Explore');
      const explore=normalizeExplore(ck,`scenarios[${i}].explore`,raw?.explore);
      if(explore&&layouts.narrow)for(const st of Object.values(explore.states))if(st?.frame&&st.frame.narrow===undefined)st.frame.narrow=st.frame.wide;
      return {...s,explore,...(raw?.views?{views:raw.views}:{})};
    }
    if(raw?.explore!==undefined)ck.error(`${path}.explore`,'Explore metadata required');
    return {...s,nav:s.nav??'dots',steps:raw?.steps,...(raw?.views?{views:raw.views}:{})};
  });
  ck.finish();const data={format:FORMAT,meta,layouts,scenarios,cards,terms:meta.terms??[],warnings:[]};
  const defaults=a=>{if(!a||typeof a!=='object')return;if(a.type==='path'&&a.rotate===undefined)a.rotate=0;for(const r of Array.isArray(a.reveal)?a.reveal:[])defaults(r);};
  for(const l of Object.values(layouts))for(const a of l.base)defaults(a);
  for(const s of scenarios)for(const st of s.explore?Object.values(s.explore.states):Array.isArray(s.steps)?s.steps:[])for(const frame of Object.values(st?.frame??{}))if(Array.isArray(frame))for(const a of frame)defaults(a);
  normalizeChannels(ck,data);ck.finish();
  validateFrames(ck,data);ck.finish();validateObjects(ck,data);ck.finish();validateText(ck,data);ck.finish();data.warnings=ck.warnings;return data;
}
export function checkDeterminism(mod){if(JSON.stringify(buildData(mod))!==JSON.stringify(buildData(mod)))throw new BuildError(['scene: build is not deterministic across independent registries']);}
/** Compose an offline document and enforce final byte budgets before callers write it. */
export function renderPage(data){
  const title=data.meta.title.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const packed=pack(data),json=packed.encoded;
  const css=readFileSync(new URL('./runtime.css',import.meta.url),'utf8'),js=readFileSync(new URL('./runtime.js',import.meta.url),'utf8');
  const html=`<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${css}</style></head><body><main class="sg-app aside-${data.meta.aside??'right'}"><h1>${title}</h1>${data.meta.subtitle?`<p>${escape(data.meta.subtitle)}</p>`:' '}<nav id="sg-tabs" class="sg-tabs" role="tablist" aria-label="Scenarios"></nav><div class="sg-grid"><div class="sg-stage sg-panel"><div id="sg-flow" class="sg-flow" role="group" aria-label="Playback controls"></div><svg id="sg-stage" role="group" aria-label="${escape(data.meta.stageLabel??data.meta.title)}"><g id="sg-main"></g></svg></div><section class="sg-cap sg-panel"><p id="sg-q"></p><div id="sg-caption"></div><div id="sg-inputs"><div id="sg-ctl" class="sg-ctl"></div></div></section><section id="sg-aside" class="sg-aside sg-panel" aria-label="Details"></section><aside id="sg-insp" class="sg-insp sg-panel" aria-label="Inspector"></aside></div>${aboutHtml(data)}</main><script id="sg-data" type="application/json" data-enc="${packed.gzip?'gzip-base64':'plain'}">${json}</script><script>window.StageExplore=(${createExplore.toString()})();window.StageExpand=${expand.toString()};window.StageUnpool=${unpool.toString()};window.StageText=(${createTextFormat.toString()})();window.StagePlayer=${createPlayer.toString()};window.StageNumeric=(${createNumericResolver.toString()})();window.StageMotion=(${createMotion.toString()})(window.StageNumeric);window.StageWidgetValues=(${createWidgetValues.toString()})(window.StageNumeric);window.StagePlots=(${createPlotTools.toString()})();window.StageLayoutAt=${layoutAt.toString()};window.StageViewFor=${viewFor.toString()};window.StageCardFields=(${createCardFields.toString()})();window.StageRoutes=(${createRoutes.toString()})();</script><script>${js}</script></body></html>\n`;
  return {html,stats:{...packed,...sizeDiagnostics(html,data.warnings)}};
}
export function renderHtml(data){return renderPage(data).html;}
