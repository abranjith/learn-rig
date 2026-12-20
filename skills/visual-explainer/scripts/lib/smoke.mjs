import {existsSync,readFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {unpack} from '../../stage/pack.mjs';
/** Extension enumerators can add future generic state branches. */
export function enumerateStates(data,extensions=[]){
 return data.scenarios.flatMap(s=>s.explore?Object.keys(s.explore.states).map((key,cursor)=>({scenario:s.id,cursor,key:`${encodeURIComponent(s.id)}/${encodeURIComponent(key)}`,exploreKey:key})):s.steps?s.steps.map((_,cursor)=>({scenario:s.id,cursor,key:`${s.id}/${cursor+1}`})):extensions.flatMap(extend=>extend(s)));
}
export const screenshotName=state=>`${createHash('sha256').update(JSON.stringify([state.scenario,state.key])).digest('hex')}.png`;
export function discoverBrowser({env=process.env,exists=existsSync,fallback}={}){
 const candidates=[env.CHROME_PATH,...[env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean).flatMap(base=>[join(base,'Google','Chrome','Application','chrome.exe'),join(base,'Microsoft','Edge','Application','msedge.exe')]),fallback].filter(Boolean);
 const browser=candidates.find(exists);if(!browser)throw Error('No Chrome/Edge browser found. Set CHROME_PATH or install the Playwright Chromium browser.');return browser;
}
export function readPageData(html){const match=html.match(/<script id="sg-data"([^>]*)>([\s\S]*?)<\/script>/);if(!match)throw Error('No stage payload found');return unpack(match[2],match[1].includes('gzip-base64'));}
export function parseSmokeArgs(args){
 if(!args[0]||args[0].startsWith('-'))return null;
 if(args.length===1)return {file:args[0]};
 if(args.length===3&&args[1]==='--screenshots'&&args[2]&&!args[2].startsWith('-'))return {file:args[0],screenshots:args[2]};return null;
}
/** Measure painted geometry, excluding invisible hit areas and zero-opacity halos. */
export function inspectStage(root=document,host=window,styles=getComputedStyle){
 const nodes=[...root.querySelectorAll('#sg-main .sg-s')],numeric=new Set(['x','y','cx','cy','r','x1','y1','x2','y2','width','height','font-size','stroke-width']);let finite=true,nonempty=false;
 const color=c=>!!c&&c!=='none'&&c!=='transparent'&&!/rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(c)&&! /\/\s*0(?:\.0+)?%?\s*\)$/.test(c);
 const visible=e=>{const s=styles(e);return s.display!=='none'&&!['hidden','collapse'].includes(s.visibility)&&Number(s.opacity)>0;};
 for(const node of nodes){
  const leaves=node.matches('rect,text,circle,line,path')?[node]:[...node.querySelectorAll('rect,text,circle,line,path')];
  for(const leaf of leaves){
   const b=leaf.getBBox(),s=styles(leaf);
   finite=finite&&[b.x,b.y,b.width,b.height].every(Number.isFinite)&&[...leaf.attributes].every(a=>numeric.has(a.name)?Number.isFinite(Number(a.value)):a.name==='d'?!/NaN|Infinity/.test(a.value):true);
   const painted=(leaf.tagName.toLowerCase()!=='line'&&color(s.fill))||(color(s.stroke)&&parseFloat(s.strokeWidth)>0);
   if(visible(node)&&visible(leaf)&&painted&&(b.width>0||b.height>0))nonempty=true;
  }
 }
 return {state:host.animeGen.state,finite,nonempty};
}
/** All state checks run after explicit readiness and completion, recording attempted traffic. */
export async function probePage(page,url,states,{screenshots,timeout=10000}={}){
 const errors=[],requests=[];const original=new URL(url);original.hash='';
 const onError=e=>errors.push(e.message??String(e));
 let bootstrap=true;
 const onRequest=request=>{const u=new URL(request.url());u.hash='';if(bootstrap&&u.href===original.href&&request.resourceType()==='document')bootstrap=false;else requests.push(request.url());};
 page.on('pageerror',onError);page.on('request',onRequest);
 try{
  await page.goto(url,{waitUntil:'load',timeout});
  await page.waitForFunction(()=>document.documentElement.dataset.sgReady==='true',{},{timeout});
  for(const state of states){
   await page.evaluate(st=>{if(st.exploreKey!==undefined){location.hash='#'+st.key;dispatchEvent(new HashChangeEvent('hashchange'));}else{window.animeGen.scenario(st.scenario);window.animeGen.go(st.cursor);}},state);
   await page.waitForFunction(()=>document.documentElement.dataset.sgAnimating!=='true',{},{timeout});
   const actual=await page.evaluate(inspectStage);
   if(actual.state.scenario!==state.scenario||actual.state.cursor!==state.cursor)throw Error(`State mismatch at ${state.key}`);
   if(!actual.finite||!actual.nonempty)throw Error(`Empty or invalid stage at ${state.key}`);
   if(errors.length||requests.length)throw Error(`Smoke failures: ${errors.join('; ')} ${requests.join('; ')}`);
   if(screenshots)await page.screenshot({path:join(screenshots,screenshotName(state)),fullPage:true});
  }
  if(errors.length||requests.length)throw Error(`Smoke failures: ${errors.join('; ')} ${requests.join('; ')}`);
  return {states:states.length};
 }finally{page.off('pageerror',onError);page.off('request',onRequest);}
}
export async function runSmoke(options,{chromium,discover=discoverBrowser,read=readFileSync}={}){
 const data=readPageData(read(resolve(options.file),'utf8')),states=enumerateStates(data);
 if(!states.length)throw Error('No guided states to probe');
 if(!chromium)({chromium}=await import('@playwright/test'));
 const executablePath=discover({fallback:chromium.executablePath()});
 const browser=await chromium.launch({executablePath,headless:true});
 try{
  if(options.screenshots)mkdirSync(options.screenshots,{recursive:true});
  const context=await browser.newContext({offline:true,reducedMotion:'reduce'});
  const page=await context.newPage();return await probePage(page,pathToFileURL(resolve(options.file)).href,states,options);
 }finally{await browser.close();}
}
