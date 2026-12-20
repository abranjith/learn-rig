// Generic DOM-created SVG stage.
(async () => {
'use strict';
try {
const dataEl=document.getElementById('sg-data');let rawText=dataEl.textContent;
if(dataEl.dataset.enc==='gzip-base64'){
 if(typeof DecompressionStream!=='function')throw Error('This browser cannot decompress this picture. Use a current browser; all guided text is available in Guided steps.');
 const bytes=Uint8Array.from(atob(rawText.trim()),c=>c.charCodeAt(0));
 rawText=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
const D=window.StageUnpool(window.StageExpand(JSON.parse(rawText)));
const NS = 'http://www.w3.org/2000/svg';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const termName = id => (D.terms.find(t => t.id === id) || {}).name;
const fmt = s => window.StageText.render(s,D.terms,true);
const GEOM = { rect: ['x', 'y', 'w', 'h'], chip: ['x', 'y', 'w', 'h'], text: ['x', 'y'], circle: ['cx', 'cy', 'r'], arc: ['cx', 'cy', 'r', 'a0', 'a1'], line: ['x1', 'y1', 'x2', 'y2'], path: ['x','y','rotate'] };
const ease = q => q < .5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;

// ---------- geometry helpers (angles: degrees clockwise from 12 o'clock)
const polar=window.StageMotion.polar,arcD=window.StageMotion.arcPath;
const mk = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); if (attrs) set(e, attrs); if (parent) parent.appendChild(e); return e; };
const set = (e, attrs) => { for (const k in attrs) e.setAttribute(k, attrs[k]); };

// ---------- shape elements
function create(s) {
  let el;
  if (s.type === 'rect') el = mk('rect');
  else if(s.type==='path')el=mk('path');
  else if (s.type === 'text') { el = mk('g'); el._hit = mk('rect', { class:'sg-text-hit', fill:'transparent', stroke:'none', 'pointer-events':'all' }, el); el._text = mk('text', null, el); }
  else {
    el = mk('g');
    if (s.type === 'chip') { el._r = mk('rect', null, el); el._lab = mk('text', { class: 'lab' }, el); el._val = mk('text', { class: 'val' }, el); el._tag = mk('text', { class: 'tag' }, el); }
    if (s.type === 'circle') { el._halo = mk('circle', { class: 'halo' }, el); el._c = mk('circle', { class: 'body' }, el); }
    if (s.type === 'arc') { el._p = mk('path', { class: 'stroke' }, el); el._h = mk('path', { class: 'head' }, el); }
    if (s.type === 'line') { el._l = mk('line', { class: 'stroke' }, el); el._h = mk('path', { class: 'head' }, el); }
  }
  return el;
}
function paint(el, s) {
  const cls = ['sg-s', `sg-${s.type}`, `t-${s.tone || (s.type === 'text' ? 'ink' : 'grey')}`, `st-${s.style || 'solid'}`];
  if (s.on) cls.push('clickable');
  if (s.halo) cls.push('has-halo');
  if (s.type === 'text') { if (s.mono) cls.push('mono'); if (s.outline) cls.push('halo-text'); }
  el.setAttribute('class', cls.join(' '));
  el.dataset.sid = s.id;
  if (s.halo) el.style.setProperty('--h', `var(--${s.halo})`); else el.style.removeProperty('--h');
  if (s.tab !== false && (s.tab || s.on)) { set(el, { tabindex: '0', role: 'button', 'aria-label': s.label || s.title || s.text || s.id }); }
  else { el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-label'); }
  if (s.type === 'text') {
    el._text.textContent = s.text;
    set(el._text, { 'font-size': s.size || 14, 'font-weight': s.weight || 400, 'text-anchor': s.anchor || 'start' });
  } else {
    if (s.title) { if (!el._title) { el._title = mk('title'); el.insertBefore(el._title, el.firstChild); } el._title.textContent = s.title; }
    else if (el._title) { el._title.remove(); el._title = null; }
  }
  if (s.type === 'chip') {
    el._lab.textContent = s.text; el._val.textContent = s.value || ''; el._tag.textContent = s.tag || '';
    set(el._lab, { 'font-size': s.size || 15 }); set(el._val, { 'font-size': s.vsize || Math.round((s.size || 15) * .78) }); set(el._tag, { 'font-size': s.tsize || 10 });
  }
  if (s.type === 'rect') el.setAttribute('rx', s.rx ?? 10);
  if(s.type==='path')el.setAttribute('d',s.d);
  if (s.type === 'arc' || s.type === 'line') {
    const st = s.type === 'arc' ? el._p : el._l;
    st.setAttribute('stroke-width', s.w || 3); el.style.setProperty('--hlw', `${(s.w || 3) + 6}px`);
    if (s.type === 'arc') st.setAttribute('stroke-linecap', s.cap || 'butt'); else st.setAttribute('stroke-linecap', 'round');
    el._h.style.display = s.head ? '' : 'none';
  }
}
function geom(el, s, p) {
  switch (s.type) {
    case 'path': set(el,{transform:`translate(${p.x} ${p.y}) rotate(${p.rotate})`}); break;
    case 'rect': set(el, { x: p.x, y: p.y, width: Math.max(0, p.w), height: Math.max(0, p.h) }); break;
    case 'text': {
      set(el._text, { x:p.x, y:p.y });
      const box=el._text.getBBox();set(el._hit,{x:box.x-3,y:box.y-3,width:box.width+6,height:box.height+6});
      el._hit.style.display=s.on?'':'none';break;
    }
    case 'chip': {
      const pad = s.pad || 10, size = s.size || 15;
      set(el._r, { x: p.x, y: p.y, width: Math.max(0, p.w), height: Math.max(0, p.h), rx: s.rx ?? 9 });
      set(el._lab, { x: p.x + pad, y: s.value ? p.y + p.h * .44 : p.y + p.h / 2 + size * .36 });
      set(el._val, { x: p.x + pad, y: p.y + p.h * .8 });
      set(el._tag, { x: p.x + p.w - pad, y: p.y + p.h * .44 }); break;
    }
    case 'circle': set(el._c, { cx: p.cx, cy: p.cy, r: Math.max(0, p.r) }); set(el._halo, { cx: p.cx, cy: p.cy, r: Math.max(0, p.r) + 4 }); break;
    case 'arc': {
      el._p.setAttribute('d', arcD(p.cx, p.cy, p.r, p.a0, p.a1));
      el._h.style.display=s.head&&p.a1>p.a0&&p.r>0?'':'none';
      if (s.head) {
        const [x, y] = polar(p.cx, p.cy, p.r, p.a1), t = p.a1 * Math.PI / 180, ux = Math.cos(t), uy = Math.sin(t);
        if (s.head === 'arrow') { const L = s.headL || 10, W = L * .55, bx = x - L * ux, by = y - L * uy; el._h.setAttribute('d', `M${x} ${y}L${bx - W * uy} ${by + W * ux}L${bx + W * uy} ${by - W * ux}Z`); }
        else { const r = s.headR || 5; el._h.setAttribute('d', `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`); }
      }
      break;
    }
    case 'line': {
      set(el._l, { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2 });
      if (s.head) {
        const a = Math.atan2(p.y2 - p.y1, p.x2 - p.x1), L = s.headL || 12, W = (s.headL || 12) * .55;
        const bx = p.x2 - L * Math.cos(a), by = p.y2 - L * Math.sin(a);
        el._h.setAttribute('d', `M${p.x2} ${p.y2}L${bx - W * Math.sin(a)} ${by + W * Math.cos(a)}L${bx + W * Math.sin(a)} ${by - W * Math.cos(a)}Z`);
      }
      break;
    }
  }
}
const svg=$('#sg-stage'), main=$('#sg-main');
let scenario=D.scenarios[0],cursor=0,selection=null,origin=null;
let layout=window.StageLayoutAt(D.layouts,innerWidth),live=new Map();
const flow=matchMedia(`(max-width: ${(D.layouts.narrow?.below??880)-0.001}px)`);
document.querySelector('.sg-app').classList.toggle('sg-narrow',flow.matches);
const motion=window.StageMotion;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let hover=null,exits=[];
const animator=motion.controller({now:()=>performance.now(),requestAnimationFrame:fn=>requestAnimationFrame(fn),cancelAnimationFrame:id=>cancelAnimationFrame(id)},(t,p,q)=>{
 t.record.p=p;geom(t.record.el,t.record.s,p);
 t.record.el.style.opacity=t.exiting?1-q:t.fresh?q:'';
 if(t.draw){t.draw.style.strokeDashoffset=t.length*(1-q);}
});
function finishMotion(){animator.finish();for(const r of exits)r.el.remove();exits=[];document.documentElement.dataset.sgAnimating='false';}
function decorate(){const position=selection?.widget?.split('/').map(Number),widget=position?current().aside?.[position[0]]?.items?.[position[1]]:null;const strong=hover||widget?.link||live.get(selection?.sid)?.s.link;for(const r of live.values()){const opacity=motion.dim(r.s,strong,current().link);r.el.classList.toggle('dim',opacity===0.28);r.el.classList.toggle('dim-soft',opacity===0.55);r.el.classList.toggle('sel',r.s.id===selection?.sid);if(r.s.on)r.el.setAttribute('aria-pressed',String(r.s.id===selection?.sid));}}
function show(all,animate){
 finishMotion();animate=animate&&!reduced.matches;
 const next=new Map(),transitions=[],draws=[];
 for(const s of all){
  let r=live.get(s.id),fresh=!r;if(r&&r.s.type!==s.type){r.el.remove();r=null;fresh=true;}
  if(!r)r={el:create(s),p:motion.geometry(resolvedShape(s))};
  const to=motion.geometry(resolvedShape(s)),from=fresh?{...to,...s.enter}:{...r.p};r.s=s;paint(r.el,s);main.append(r.el);next.set(s.id,r);
  if(animate){const t={record:r,from,to,fresh};geom(r.el,s,from);if(fresh)r.el.style.opacity=0;
   if(s.draw){const path=s.type==='arc'?r.el._p:r.el._l;geom(r.el,s,to);const length=path.getTotalLength();geom(r.el,s,from);if(length>0){path.style.strokeDasharray=length;path.style.strokeDashoffset=length;t.draw=path;t.length=length;draws.push(path);}}
   transitions.push(t);
  }else{r.p=to;r.el.style.opacity='';geom(r.el,s,to);}
 }
 for(const [id,r]of live)if(!next.has(id)){if(animate){exits.push(r);transitions.push({record:r,from:{...r.p},to:{...motion.geometry(r.s),...r.s.exit},exiting:true});}else r.el.remove();}
 live=next;
 if(animate){document.documentElement.dataset.sgAnimating='true';animator.start(transitions,()=>{document.documentElement.dataset.sgAnimating='false';for(const r of live.values())r.el.style.opacity='';for(const r of exits)r.el.remove();exits=[];for(const path of draws){path.style.strokeDasharray='';path.style.strokeDashoffset='';}});}
 decorate();
}
let lastAnnouncement='';
const routes=window.StageRoutes,E=window.StageExplore;let applyingRoute=false;
function writeRoute(){if(applyingRoute)return;const hash=routes.hash(scenario.id,scenario.explore?player.selection().key:cursor,selection);if(location.hash!==hash)try{history.pushState(null,'',hash);}catch{location.hash=hash;}}
function readRoute(){
 const target=routes.parse(location.hash,D,layout);if(!target)return false;
 applyingRoute=true;
 try{player.scenario(target.scenario);scenario=D.scenarios.find(s=>s.id===target.scenario);
  if(scenario.explore)player.choose(E.decode(scenario.explore.controls,target.key));else player.go(target.cursor);
  cursor=target.cursor;selection=target.selection;hover=null;origin=null;finishMotion();previousFrame=null;channelMotion.enter(current(),null,motionShapes());channelMotion.setPlaying(false);render(false);
 }finally{applyingRoute=false;}return true;
}
const announcement=document.createElement('p');announcement.className='sg-live';announcement.setAttribute('aria-live','polite');announcement.setAttribute('aria-atomic','true');document.body.append(announcement);
const player=window.StagePlayer(D.scenarios,window,(state,reason)=>{
 if(applyingRoute)return;
 const next=D.scenarios.find(s=>s.id===state.scenario),changed=next!==scenario,previous=reason==='advance'&&next===scenario?scenario.steps[cursor]:null;
 if(changed){finishMotion();selection=null;origin=null;hover=null;}scenario=next;cursor=state.cursor;
 if(reason==='play'||reason==='pause'){channelMotion.setPlaying(state.playing);controls();return;}
 const contiguous=reason==='advance'&&!changed;
 previousFrame=contiguous?new Map([...D.layouts[layout].base,...previous.frame[layout]].map(s=>[s.id,s])):null;
 channelMotion.enter(current(),contiguous?previous:null,motionShapes(),contiguous);channelMotion.setPlaying(state.playing);
 render(!changed&&!hasMotion());writeRoute();
},E);
cursor=player.state().cursor;
const current=()=>scenario.explore?scenario.explore.states[player.selection().key]:scenario.steps[cursor];
const shapes=()=>[...D.layouts[layout].base,...current().frame[layout]];
const motionShapes=()=>{const all=[];const visit=s=>{all.push(s);for(const r of s.reveal??[])visit(r);};for(const s of shapes())visit(s);return all;};
const hasMotion=()=>Object.keys(current().channels??{}).length>0||motionShapes().some(s=>s.spin!==undefined);
let presentation={channels:{},spins:{},progress:1},previousFrame=null;
let plotSerial=0;
const widgetMounts=new Map(),WV=window.StageWidgetValues;
const channelMotion=motion.playback({now:()=>performance.now(),requestAnimationFrame:fn=>requestAnimationFrame(fn),cancelAnimationFrame:id=>cancelAnimationFrame(id)},sample=>{presentation=sample;paintChannels();});
function resolvedShape(s){const value=motion.resolveShape(s,presentation.channels),old=previousFrame?.get(s.id);if(old)for(const k of GEOM[s.type])if(typeof s[k]==='number'&&typeof old[k]==='number')value[k]=old[k]+(s[k]-old[k])*presentation.progress;if(s.type==='path')value.rotate+=presentation.spins[s.id]??0;return value;}
function updateWidgetValues(){for(const record of widgetMounts.values())record.update?.();}
function updateCardValues(){for(const dd of document.querySelectorAll('[data-card-row]')){const row=D.cards[selection?.on]?.rows[Number(dd.dataset.cardRow)];if(row)dd.textContent=WV.display(row,presentation.channels)+(row.unit?' '+row.unit:'');}}
function paintChannels(){for(const r of live.values()){if(!hasMotion())continue;const value=resolvedShape(r.s);r.p=motion.geometry(value);geom(r.el,value,r.p);}updateWidgetValues();updateCardValues();}

const button=(label,attrs={})=>{const b=document.createElement('button');b.type='button';b.className='sg-btn';b.textContent=label;for(const [k,v]of Object.entries(attrs))b.setAttribute(k,v);return b;};
const para=text=>{const p=document.createElement('p');p.innerHTML=fmt(text);return p;};
const widgets={
 plot:renderPlot,code:renderCode,facts:renderFacts,stack:renderStack,
 note(w){return para(w.text);},
 bar(w){const box=document.createElement('div');box.append(para(w.label));const bar=document.createElement('div');bar.className='sg-bar';for(const it of w.items){const span=document.createElement('span');span.className=`t-${it.tone??'blue'}`;span.textContent=`${it.label}: ${it.value}`;span.style.flexGrow=it.value;bar.append(span);}box.append(bar);return box;},
 chips(w,index){const box=document.createElement('div');box.append(para(w.label));const items=document.createElement('div');items.className='sg-chips';for(const [i,it]of w.items.entries())items.append(button(it.label,{'data-sid':it.sid,'data-widget':`${index}/${i}`,class:`sg-chipb t-${it.tone??'grey'}`}));box.append(items);return box;}
};
const element=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const scroller=(name,child)=>{const e=element('div');e.className='sg-local';e.setAttribute('role','region');e.setAttribute('aria-label',name);e.tabIndex=0;e.append(child);return e;};
// Stable widget roots preserve focused local scrollers across compatible steps.
function renderAside(){
 const host=$('#sg-aside'),seen=new Set();
 const aside=[...(current().aside??[]),...(current().motionNote?[{kind:'note',text:current().motionNote}]:[])];
 aside.forEach((w,i)=>{
  const id=w.id!==undefined?`authored:${w.id}`:`legacy:${i}`,key=JSON.stringify(w.kind==='code'?{...w,current:null}:w.kind==='facts'?{...w,items:w.items.map(({value,...it})=>it)}:w);seen.add(id);let record=widgetMounts.get(id);
  if(!record||record.key!==key){const root=widgets[w.kind](w,i);root.dataset.widgetId=w.id??`legacy-${i}`;record={root,key,update:()=>root._update?.(record.widget),widget:w};widgetMounts.get(id)?.root.remove();widgetMounts.set(id,record);}
  record.widget=w;const at=host.children[i];if(at!==record.root)host.insertBefore(record.root,at??null);record.update?.();
 });
 for(const [id,record]of widgetMounts)if(!seen.has(id)){record.root.remove();widgetMounts.delete(id);}
}
function widgetSection(w,kind){const box=element('section');box.className=`sg-trace sg-${kind}`;if(w.title)box.append(element('h4',w.title));return box;}
function renderCode(w){
 const box=widgetSection(w,'code');if(w.language)box.append(element('span',w.language));const lines=element('ol');
 for(const [i,line]of w.lines.entries()){const li=element('li');li.dataset.line=String(i+1);li.append(element('code',line));lines.append(li);}box.append(scroller(w.title??'Code trace',lines));const unknown=element('p','No current line.');box.append(unknown);
 box._update=next=>{unknown.hidden=next.current!==null;for(const [i,li]of [...lines.children].entries()){const current=next.current===i+1;li.classList.toggle('current',current);if(current)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');li.setAttribute('aria-label',`Line ${i+1}${current?', current':''}`);}};return box;
}
function renderFacts(w){
 const box=widgetSection(w,'facts'),dl=element('dl'),rows=new Map();box.append(dl);if(!w.items.length)box.append(element('p','No facts.'));
 for(const it of w.items){const dt=element('dt',it.label),dd=element('dd'),value=element('span'),mark=element('span',' - changed');dd.dataset.fact=it.id;mark.className='sg-changed';dd.append(value,mark);dl.append(dt,dd);rows.set(it.id,{value,mark});}
 box._update=next=>{
  const predecessor=!scenario.explore&&cursor>0?scenario.steps[cursor-1]:null;
  const previous=predecessor?(predecessor.aside?.find(a=>a.kind==='facts'&&a.id===next.id)??{items:[]}):null;
  const changed=WV.changed(next,previous,current().channels??{},predecessor?.channels??{});
  for(const it of next.items){const row=rows.get(it.id);row.value.textContent=WV.display(it,presentation.channels)+(it.unit?` ${it.unit}`:'');row.mark.hidden=!changed.has(it.id);}
 };return box;
}
function renderStack(w){
 const box=widgetSection(w,'stack');if(!w.frames.length){box.append(element('p','Stack is empty.'));return box;}const list=element('ol');list.setAttribute('aria-label','Call stack, bottom to top');
 for(const [i,f]of w.frames.entries()){const li=element('li');li.dataset.frame=f.id;li.append(element('b',f.label));if(f.location)li.append(element('code',f.location));if(i===w.frames.length-1){li.className='top';li.append(element('span',' - top (current)'));}list.append(li);}box.append(scroller(w.title??'Call stack',list));return box;
}
function renderPlot(w,index){
 const PT=window.StagePlots,box=element('section');box.className='sg-plot';box.dataset.plot=w.id;
 if(w.title)box.append(element('h4',w.title));if(w.description){const p=element('p',w.description);p.className='sg-plot-description';box.append(p);}
 const multiple=w.layout==='small-multiples',data=w.series.filter(s=>s.role!=='reference'),refs=w.series.filter(s=>s.role==='reference');
 const groups=multiple?data.map(own=>({own,series:[own,...refs]})):[{own:null,series:w.series}],grid=element('div');grid.className=multiple?'sg-plot-grid':'sg-plot-single';box.append(grid);
 const markers=[];
 for(const group of groups){
  const panel=element('section');panel.className='sg-plot-panel';if(group.own){panel.dataset.panel=group.own.id;panel.dataset.active=String(w.highlight===group.own.id);const heading=element('h5',group.own.label);panel.append(heading);if(w.highlight===group.own.id){const tag=element('span',w.highlightLabel??'Selected');tag.className='sg-plot-current';heading.append(tag);}}
  grid.append(panel);const chart=mk('svg',{viewBox:PT.view.join(' '),role:'img','aria-label':group.own?`${group.own.label}: ${w.title??'Chart'}`:w.title??'Chart'});panel.append(chart);
  const desc=mk('desc',null,chart);desc.textContent=w.description??`${w.xLabel??'x'} against ${w.yLabel??'y'}. Values use linear scales; exact samples are available in View chart data.`;
  const bounds=PT.bounds,px=x=>PT.position(w,[x,w.yDomain[0]])[0],py=y=>PT.position(w,[w.xDomain[0],y])[1];
  const defs=mk('defs',null,chart),clipId=`sg-plot-clip-${plotSerial++}`,clip=mk('clipPath',{id:clipId},defs);mk('rect',{x:bounds.left,y:bounds.top,width:bounds.right-bounds.left,height:bounds.bottom-bounds.top},clip);
  const label=(text,x,y,anchor='middle',parent=chart)=>{const e=mk('text',{x,y,'font-size':14,'text-anchor':anchor,fill:'var(--ink)'},parent);e.textContent=text;return e;};
  for(const tick of PT.ticks(w.yDomain,w.yTicks))if(tick!==w.yDomain[0])mk('line',{x1:bounds.left,x2:bounds.right,y1:py(tick),y2:py(tick),stroke:'var(--plot-grid)','stroke-width':.7},chart);
  for(const axis of ['x','y']){
   const g=mk('g',{'data-axis':axis},chart);mk('line',{x1:bounds.left,y1:bounds.bottom,x2:axis==='x'?bounds.right:bounds.left,y2:axis==='x'?bounds.bottom:bounds.top,stroke:'var(--muted)','stroke-width':1},g);
   for(const tick of PT.ticks(w[`${axis}Domain`],w[`${axis}Ticks`])){label(PT.tickLabel(tick),axis==='x'?px(tick):bounds.left-7,axis==='x'?bounds.bottom+21:py(tick)+5,axis==='x'?'middle':'end',g);mk('line',axis==='x'?{x1:px(tick),x2:px(tick),y1:bounds.bottom,y2:bounds.bottom+4,stroke:'var(--muted)'}:{x1:bounds.left-4,x2:bounds.left,y1:py(tick),y2:py(tick),stroke:'var(--muted)'},g);}
   if(w[`${axis}Label`])label(w[`${axis}Label`],axis==='x'?(bounds.left+bounds.right)/2:bounds.left,axis==='x'?258:17,axis==='x'?'middle':'start',g);
  }
  const area=mk('g',{'clip-path':`url(#${clipId})`},chart),items=[];
  for(const series of group.series){
   const style=PT.style(series,w.series.indexOf(series));
   mk('path',{d:series.points.map(([x,y],i)=>`${i?'L':'M'}${px(x)} ${py(y)}`).join(' '),fill:'none',stroke:style.color,'stroke-width':series.role==='reference'?1.6:2.8,'stroke-dasharray':style.dash,'vector-effect':'non-scaling-stroke','data-series':series.id},area);
   const point=PT.anchor(series);if(WV.inside(w,point)){const [x,y]=PT.position(w,point);items.push({id:series.id,label:series.label,x,y,style});}
  }
  for(const it of PT.labels(items)){
   const g=mk('g',{'data-series-label':it.id},chart);mk('line',{x1:it.x,y1:it.y,x2:it.labelX,y2:it.labelY-4,stroke:it.style.color,'stroke-width':1},g);
   mk('rect',{x:it.labelX-3,y:it.labelY-14,width:it.label.length*7.8+8,height:19,rx:2,fill:'var(--panel)',opacity:.96},g);const text=label(it.label,it.labelX,it.labelY,'start',g);text.setAttribute('font-weight','600');
  }
  for(const m of w.markers){
   if(m.panel!==undefined&&m.panel!==(group.own?.id??null))continue;
   const dot=mk('circle',{r:m.symbol==='ring'?6:4.5,fill:m.symbol==='ring'?'var(--panel)':'var(--plot-marker)',stroke:m.symbol==='ring'?'var(--plot-reference)':'var(--panel)','stroke-width':m.symbol==='ring'?2.2:1.8,'data-marker':m.id},area);markers.push({m,dot});
  }
 }
 const readings=element('ul');readings.className='sg-readings';box.append(readings);const texts=w.markers.map(m=>{const li=element('li'),text=element('span');li.dataset.reading=m.id;const key=mk('svg',{viewBox:'0 0 14 14','aria-hidden':'true',class:'sg-marker-key'},li);mk('circle',{cx:7,cy:7,r:4,fill:m.symbol==='ring'?'var(--panel)':'var(--plot-marker)',stroke:m.symbol==='ring'?'var(--plot-reference)':'var(--panel)','stroke-width':2},key);li.append(text);readings.append(li);return {m,text};});
 const details=element('details');details.className='sg-plot-data';details.append(element('summary','View chart data'));const table=element('table');table.className='sg-tbl';const caption=element('caption','Exact build-time samples: '+(w.title??'Chart'));table.append(caption);
 const head=element('thead'),tr=element('tr');for(const name of ['Series',w.xLabel??'x',w.yLabel??'y']){const th=element('th',name);th.scope='col';tr.append(th);}head.append(tr);table.append(head);const body=element('tbody');
 for(const series of w.series)for(const [x,y]of series.points){const row=element('tr');row.append(element('td',series.label),element('td',String(x)),element('td',String(y)));body.append(row);}table.append(body);details.append(scroller((w.title??'Chart')+' data',table));box.append(details);
 if(w.source){const p=element('p','Source: '+w.source);p.className='sg-plot-source';box.append(p);}
 if(w.sources?.length){const p=element('p','Model references: ');p.className='sg-plot-source';w.sources.forEach((source,i)=>{if(i)p.append(document.createTextNode('; '));const a=element('a',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';p.append(a);});box.append(p);}
 box._update=()=>{for(const {m,dot}of markers){const point=WV.marker(w,m,presentation.channels);set(dot,{cx:PT.position(w,point)[0],cy:PT.position(w,point)[1]});dot.style.display=WV.inside(w,point)?'':'none';}for(const {m,text}of texts){const point=WV.marker(w,m,presentation.channels);text.textContent=`${m.label}: ${w.xLabel??'x'} = ${PT.format(point[0],w.decimals?.x)}, ${w.yLabel??'y'} = ${PT.format(point[1],w.decimals?.y)}`;}};
 return box;
}
const blocks={
 p:b=>para(b.text),
 hex(b){const box=element('div'),dump=element('div');dump.className='sg-hex';for(const [i,value]of (b.hex.match(/../g)??[]).entries()){const cell=element('span',value);if(b.hi?.includes(i))cell.className='hi';dump.append(cell);}if(!b.hex)dump.textContent='(empty)';box.append(dump);if(b.note)box.append(para(b.note));return box;},
 fields(b){const box=element('div');box.className='sg-fields';for(const [name,value,desc]of b.rows){const row=element('div');row.append(element('b',name),element('code',value));if(desc!==undefined)row.append(para(desc));box.append(row);}return box;},
 table(b){const table=element('table');table.className='sg-tbl';const head=element('thead'),tr=element('tr');for(const name of b.columns){const th=element('th',name);th.scope='col';tr.append(th);}head.append(tr);table.append(head);const body=element('tbody');for(const row of b.rows){const tr=element('tr');for(const cell of row)tr.append(element('td',cell));body.append(tr);}table.append(body);return scroller(b.title??'Card table',table);},
 code(b){const box=element('div'),pre=element('pre');if(b.language!==undefined)box.append(element('span',b.language));pre.append(element('code',b.text));box.append(scroller(b.title??'Code',pre));return box;},
 chips(b){const box=element('div');box.className='sg-chips';for(const it of b.items){const e=it.sid!==undefined||it.on!==undefined?button(it.text,{'data-card-chip':''}):element('span',it.text);e.className='sg-chipb t-'+(it.tone??'grey')+' st-'+(it.style??'solid');if(it.sid!==undefined)e.dataset.sid=it.sid;if(it.on!==undefined)e.dataset.on=it.on;box.append(e);}return box;},
 list(b){const ul=element('ul');ul.className='sg-list';for(const text of b.items){const li=element('li');li.innerHTML=fmt(text);ul.append(li);}return ul;}
};
// Selection and previews share immutable indexes, but only activation updates history.
const fields=window.StageCardFields;
let fieldPreview=null;
function localReveal(node){if(!node)return;for(let parent=node.parentElement;parent;parent=parent.parentElement){if(parent.classList.contains('sg-local')||parent.id==='sg-insp'){const r=node.getBoundingClientRect(),p=parent.getBoundingClientRect();if(r.top<p.top)parent.scrollTop-=p.top-r.top;else if(r.bottom>p.bottom)parent.scrollTop+=r.bottom-p.bottom;if(r.left<p.left)parent.scrollLeft-=p.left-r.left;else if(r.right>p.right)parent.scrollLeft+=r.right-p.right;}if(parent.id==='sg-insp')break;}}
function depthBlock(b){
 const box=element('div');box.dataset.block=b.id;box.className='sg-depth';
 const rows=fields.index(b),list=element('ul');list.className='sg-tree';
 const row=(path,f)=>{const li=element('li'),btn=button(f.name+' = '+(f.value??''),{'data-field':path,'aria-pressed':'false'});btn.className='sg-field';li.append(btn,element('small',' ['+f.start+', '+(f.start+f.len)+')'));if(f.desc!==undefined)li.append(para(f.desc));return li;};
 if(b.type==='bytes'){
  const build=(children,prefix,ul)=>children.forEach((f,i)=>{const path=prefix?prefix+'.'+i:String(i),li=row(path,f);if(f.children.length){const sub=element('ul');build(f.children,path,sub);li.append(sub);}ul.append(li);});build(b.view.root.children,'',list);
 }else for(const [path,f]of rows)list.append(row(path,f));
 box.append(scroller(b.type==='bytes'?'Byte fields':'Message fields',list));
 if(b.type==='bytes'){
  box.append(element('p',b.view.title));if(b.view.note)box.append(para(b.view.note));
  box.append(element('p','Byte navigation: arrow keys, Home and End; Enter or Space selects.'));
  const dump=element('div');dump.className='sg-dump';
  for(let start=0;start<b.view.bytes.length;start+=16){const line=element('div');line.className='sg-dump-line';line.append(element('code',start.toString(16).padStart(6,'0')));
   for(const column of ['hex','ascii']){const cells=element('div');cells.className='sg-byte-column';
    b.view.bytes.slice(start,start+16).forEach((value,j)=>{const i=start+j,text=column==='hex'?value.toString(16).padStart(2,'0'):value>=32&&value<=126?String.fromCharCode(value):'.';const btn=button(text,{'data-byte':String(i),'data-column':column,tabindex:i===0&&column==='hex'?'0':'-1','aria-label':'Offset '+i+', hex '+value.toString(16).padStart(2,'0')+', decimal '+value,'aria-pressed':'false'});btn.className='sg-byte';cells.append(btn);});line.append(cells);
   }dump.append(line);
  }if(!b.view.bytes.length)dump.textContent='(empty)';box.append(scroller('Byte dump',dump));
 }else{
  const pre=element('pre');pre.className='sg-message';let end=0;
  b.fields.forEach((f,i)=>{if(f.start>end)pre.append(document.createTextNode(b.text.slice(end,f.start)));const span=element('span',b.text.slice(f.start,f.start+f.len));span.dataset.field=String(i);pre.append(span);end=Math.max(end,f.start+f.len);});pre.append(document.createTextNode(b.text.slice(end)));box.append(scroller('Exact message',pre));
 }
 const detail=element('p');detail.className='sg-field-detail';detail.setAttribute('role','status');box.append(detail);return box;
}
blocks.bytes=depthBlock;blocks.msg=depthBlock;
function highlightFields(){
 const active=fieldPreview??selection;
 for(const box of $('#sg-insp').querySelectorAll('[data-block]')){
  const b=D.cards[selection?.on]?.blocks.find(b=>b.id===box.dataset.block);if(!b)continue;
  const path=active?.blockId===b.id?active.fieldPath:undefined,f=path!==undefined?fields.index(b).get(path):null;
  for(const e of box.querySelectorAll('[data-field]')){const on=e.dataset.field===path;e.classList.toggle('sg-active',on);if(e.tagName==='BUTTON')e.setAttribute('aria-pressed',String(selection?.blockId===b.id&&selection.fieldPath===e.dataset.field));}
  for(const e of box.querySelectorAll('[data-byte]')){const i=Number(e.dataset.byte),on=f?i>=f.start&&i<f.start+f.len:active?.blockId===b.id&&active.byte===i;e.classList.toggle('sg-active',!!on);e.setAttribute('aria-pressed',String(!!on&&!fieldPreview));}
  const detail=box.querySelector('.sg-field-detail');detail.replaceChildren();
  if(f){detail.append(element('b',f.name+' = '+(f.value??'')),document.createTextNode(' ['+f.start+', '+(f.start+f.len)+')'));if(f.desc)detail.append(para(f.desc));}
  else if(active?.blockId===b.id&&active.byte!==undefined)detail.textContent='Offset '+active.byte+': 0x'+b.view.bytes[active.byte].toString(16).padStart(2,'0')+' ('+b.view.bytes[active.byte]+')';
 }
}
function fieldTarget(target){
 const box=target.closest('[data-block]');if(!box||!selection?.on)return null;
 const b=D.cards[selection.on].blocks.find(b=>b.id===box.dataset.block);if(!b)return null;
 if(target.dataset.byte!==undefined){const byte=Number(target.dataset.byte);return {blockId:b.id,fieldPath:fields.deepest(b,byte),byte};}
 return {blockId:b.id,fieldPath:target.dataset.field};
}
function activateField(target){const next=fieldTarget(target);if(!next)return;const block=D.cards[selection.on].blocks.find(b=>b.id===next.blockId),owner=shapes().find(s=>s.id===selection.sid),alias=Object.entries(block.fieldAliases??{}).find(([name,path])=>path===next.fieldPath&&owner?.aliases?.includes(name))?.[0];selection={...selection,...next,alias};fieldPreview=null;highlightFields();const box=target.closest('[data-block]');localReveal([...box.querySelectorAll('button[data-field]')].find(e=>e.dataset.field===next.fieldPath));writeRoute();}
const inspectorRoot=$('#sg-insp');
inspectorRoot.addEventListener('click',e=>{const target=e.target.closest('[data-field],[data-byte]');if(target)activateField(target);});
inspectorRoot.addEventListener('pointerover',e=>{const target=e.target.closest('[data-field],[data-byte]');if(target){fieldPreview=fieldTarget(target);highlightFields();}});
inspectorRoot.addEventListener('pointerout',e=>{const target=e.target.closest('[data-field],[data-byte]');if(target&&!target.contains(e.relatedTarget)){fieldPreview=null;highlightFields();}});
inspectorRoot.addEventListener('focusin',e=>{const target=e.target.closest('[data-field],[data-byte]');if(target){fieldPreview=fieldTarget(target);highlightFields();}});
inspectorRoot.addEventListener('focusout',()=>{fieldPreview=null;highlightFields();});
inspectorRoot.addEventListener('keydown',e=>{
 const target=e.target.closest('[data-byte]');if(!target)return;
 const b=D.cards[selection.on].blocks.find(b=>b.id===target.closest('[data-block]').dataset.block),i=Number(target.dataset.byte),last=b.view.bytes.length-1;
 const next={ArrowRight:i+1,ArrowLeft:i-1,ArrowDown:i+16,ArrowUp:i-16,Home:0,End:last}[e.key];if(next===undefined)return;e.preventDefault();e.stopPropagation();
 const index=Math.min(last,Math.max(0,next)),box=target.closest('[data-block]'),cell=[...box.querySelectorAll('[data-byte]')].find(n=>Number(n.dataset.byte)===index&&n.dataset.column===target.dataset.column);
 for(const n of box.querySelectorAll('[data-byte]'))n.tabIndex=n===cell?0:-1;cell.focus({preventScroll:true});localReveal(cell);
});
function revealSelection(){if(!selection?.blockId)return;const box=[...$('#sg-insp').querySelectorAll('[data-block]')].find(e=>e.dataset.block===selection.blockId);localReveal(box?[...box.querySelectorAll('button[data-field]')].find(e=>e.dataset.field===selection.fieldPath):null);}
function inspector(){
 const out=$('#sg-insp'),key=selection?.term?'term:'+selection.term:selection?.on?'card:'+selection.on:'';
 if(key&&out.dataset.cardKey===key){highlightFields();revealSelection();return;}
 out.dataset.cardKey=key;out.replaceChildren();out.scrollTop=0;out.classList.toggle('open',!!selection);
 if(selection){
  const card=selection.term?{title:D.terms.find(t=>t.id===selection.term).name,blocks:[{type:'p',text:D.terms.find(t=>t.id===selection.term).def}]}:D.cards[selection.on];out.append(button('\u00d7',{'data-close':'','aria-label':'Close inspector'}));
  out.querySelector('[data-close]').className='sg-x';const h=document.createElement('h3');if(card.tone){const swatch=document.createElement('span');swatch.className=`sg-sw t-${card.tone}`;h.append(swatch);}h.append(document.createTextNode(card.title));out.append(h);
  if(card.sub){const sub=para(card.sub);sub.className='sg-sub';out.append(sub);}if(card.badge){const badge=element('span',card.badge.text);badge.className=`sg-badge t-${card.badge.tone??card.tone??'grey'}`;out.append(badge);}
  if(card.rows){const dl=document.createElement('dl');for(const [i,row]of card.rows.entries()){const [label,value]=Array.isArray(row)?row:[row.label,''];const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;if(Array.isArray(row))dd.innerHTML=fmt(value);else{dd.dataset.cardRow=String(i);dd.textContent=WV.display(row,presentation.channels)+(row.unit?' '+row.unit:'');}dl.append(dt,dd);}out.append(dl);}
  for(const b of card.blocks??[]){const section=element('section');section.className='sg-blk';if(b.title!==undefined)section.append(element('h4',b.title));section.append(blocks[b.type](b));out.append(section);}highlightFields();revealSelection();
 }else{out.append(para(D.meta.hint??'Click an object to inspect its actual values.'));const legend=document.createElement('div');legend.className='sg-legend';for(const s of shapes())if(s.legend&&s.on)legend.append(button(s.legend,{'data-sid':s.id,class:'sg-lg'}));out.append(legend);const terms=document.createElement('div');terms.className='sg-termlist';for(const t of D.terms)terms.append(button(t.name,{'data-term':t.id,class:'sg-term'}));out.append(terms);}
}
function render(animate=false){
 svg.setAttribute('viewBox',window.StageViewFor(D.layouts,scenario,layout).join(' '));
 const all=shapes();const pos=selection?.widget?.split('/').map(Number),widget=pos?current().aside?.[pos[0]]?.items?.[pos[1]]:null;
 const owners=widget&&widget.sid===selection?.sid&&widget.on?all.map(s=>s.id===selection.sid?{...s,on:widget.on}:s):all;
 selection=fields.reconcile(selection,owners,D.cards);fieldPreview=null;
 const chosen=all.find(s=>s.id===selection?.sid);all.push(...(chosen?.reveal??[]));
 show(all,animate&&!hasMotion());
 $('#sg-q').textContent=scenario.question;$('#sg-caption').replaceChildren(para(current().caption),...(current().why?[para(current().why)]:[]));
 renderAside();inspector();controls();
 const key=`${scenario.id}/${cursor}`;if(key!==lastAnnouncement){announcement.textContent=scenario.explore?current().caption:`${scenario.label}, step ${cursor+1} of ${player.state().count}: ${current().caption}`;lastAnnouncement=key;}
}
// Compact controls keep complete names outside the icon/number-only presentation.
function transportButton(action,nav){
 const b=button('',{'data-nav':nav,'aria-label':action,'data-tooltip':action});b.classList.add('sg-icon-button');
 const icon=mk('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false',class:'sg-control-icon'},b);
 const paths={Previous:'M15 5L8 12L15 19M5 5V19',Next:'M9 5L16 12L9 19M19 5V19',Play:'M8 5L19 12L8 19Z',Pause:'M8 5V19M16 5V19',Replay:'M5 8A8 8 0 1 1 4 15M5 3V8H10'};
 mk('path',{d:paths[action],fill:action==='Play'?'currentColor':'none',stroke:'currentColor','stroke-width':action==='Pause'?4:2,'stroke-linecap':'round','stroke-linejoin':'round'},icon);
 return b;
}
// The visual tooltip repeats the accessible name; hide it from AT to avoid duplicate speech.
const controlTip=element('div');controlTip.id='sg-control-tooltip';controlTip.className='sg-control-tooltip';controlTip.hidden=true;controlTip.setAttribute('role','tooltip');controlTip.setAttribute('aria-hidden','true');document.body.append(controlTip);
const stepHelp=element('p','Use Left or Right Arrow, Home, or End to select a step. Enter or Space also selects the focused step.');stepHelp.id='sg-step-help';stepHelp.className='sg-live';document.body.append(stepHelp);
let tipOwner=null,tipTimer=null,touchControl=false;
function hideControlTip(){clearTimeout(tipTimer);tipTimer=null;tipOwner=null;controlTip.hidden=true;}
function showControlTip(owner){
 clearTimeout(tipTimer);tipTimer=null;if(!owner?.isConnected)return hideControlTip();
 tipOwner=owner;controlTip.textContent=owner.dataset.tooltip;controlTip.hidden=false;
 const r=owner.getBoundingClientRect(),w=controlTip.offsetWidth,h=controlTip.offsetHeight;
 controlTip.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left+(r.width-w)/2))+'px';
 controlTip.style.top=(r.top>=h+16?r.top-h-8:Math.min(innerHeight-h-8,r.bottom+8))+'px';
}
function deferControlTip(){clearTimeout(tipTimer);tipTimer=setTimeout(()=>{if(!tipOwner?.matches(':focus-visible'))hideControlTip();},160);}
document.addEventListener('pointerover',e=>{if(e.pointerType==='touch'){touchControl=true;return;}touchControl=false;if(controlTip.contains(e.target)){clearTimeout(tipTimer);return;}const owner=e.target.closest('[data-tooltip]');if(owner)showControlTip(owner);});
document.addEventListener('pointerout',e=>{const owner=e.target.closest('[data-tooltip]');if(owner&&!owner.contains(e.relatedTarget)&&!controlTip.contains(e.relatedTarget))deferControlTip();});
controlTip.addEventListener('pointerleave',deferControlTip);
document.addEventListener('focusin',e=>{const owner=e.target.closest('[data-tooltip]');if(owner&&!touchControl)showControlTip(owner);else hideControlTip();});
document.addEventListener('focusout',e=>{if(e.target.closest('[data-tooltip]'))hideControlTip();});
document.addEventListener('pointerdown',e=>{touchControl=e.pointerType==='touch';if(touchControl||!e.target.closest('[data-tooltip]'))hideControlTip();});
document.addEventListener('keydown',e=>{
 touchControl=false;if(e.key==='Escape'&&!controlTip.hidden&&!selection){e.preventDefault();e.stopImmediatePropagation();hideControlTip();return;}
 const b=e.target.closest('.sg-step');if(!b||e.altKey||e.ctrlKey||e.metaKey)return;
 const n=Number(b.dataset.nav),target={ArrowLeft:n-1,ArrowRight:n+1,Home:0,End:player.state().count-1}[e.key];if(target===undefined)return;
 e.preventDefault();if(player.go(Math.max(0,Math.min(player.state().count-1,target))))$('#sg-ctl .sg-step[aria-current="step"]').focus({preventScroll:true});
},true);
addEventListener('scroll',()=>{if(tipOwner===document.activeElement)showControlTip(tipOwner);else hideControlTip();},true);
addEventListener('resize',hideControlTip);addEventListener('pagehide',hideControlTip,{once:true});
function controls(){
 const focused=document.activeElement,nav=focused?.dataset?.nav,tab=focused?.dataset?.scn,control=focused?.dataset?.control,option=focused?.value;
 hideControlTip();const ctl=$('#sg-ctl'),state=player.state();
 const host=$(scenario.explore?'#sg-inputs':'#sg-flow');if(ctl.parentElement!==host)host.append(ctl);
 if(scenario.explore){if(ctl.dataset.scenario!==scenario.id){ctl.replaceChildren();exploreControls(ctl);}refreshExplore(ctl);}else{ctl.replaceChildren();
 const row=document.createElement('div');row.className='sg-transport';row.setAttribute('role','group');row.setAttribute('aria-label','Playback');row.append(transportButton('Previous','prev'),transportButton(state.playing?'Pause':cursor===state.count-1?'Replay':'Play','play'),transportButton('Next','next'));ctl.append(row);row.querySelector('[data-nav=play]').classList.add('primary');
 ctl.querySelector('[data-nav=prev]').disabled=cursor===0;ctl.querySelector('[data-nav=next]').disabled=cursor===state.count-1;
 const list=document.createElement('ol');list.className='sg-step-numbers';list.setAttribute('aria-label','Steps');list.dataset.playing=String(state.playing);
 scenario.steps.forEach((st,i)=>{
  const status=i<cursor?'Completed':i===cursor?(state.playing?'Current, playing':'Current, paused'):'Pending';
  const label=`Step ${i+1}: ${st.short??st.caption} - ${status}`;
  const b=button(String(i+1),{'data-nav':String(i),'aria-label':label,'data-tooltip':label,'aria-describedby':'sg-step-help',tabindex:i===cursor?'0':'-1','data-state':i<cursor?'done':i===cursor?'current':'pending'});b.className='sg-step';
  if(i===cursor)b.setAttribute('aria-current','step');
  if(i<cursor){const check=mk('svg',{viewBox:'0 0 12 12','aria-hidden':'true',focusable:'false',class:'sg-step-check'},b);mk('path',{d:'M2 6L5 9L10 3',fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'},check);}
  const li=document.createElement('li');li.append(b);list.append(li);
 });ctl.append(list);
 const count=para(`${cursor+1} / ${state.count}`);count.className='sg-count';count.setAttribute('aria-label',`Step ${cursor+1} of ${state.count}`);ctl.append(count);
 const active=list.querySelector('[aria-current="step"]'),anchor=nav!==undefined&&/^\d+$/.test(nav)?list.querySelector(`[data-nav="${nav}"]`):active;
 if(anchor){const item=anchor.closest('li');list.scrollLeft=Math.max(0,item.offsetLeft-list.offsetLeft-(list.clientWidth-item.offsetWidth)/2);}
 }
 ctl.dataset.scenario=scenario.id;
 const tabs=$('#sg-tabs');tabs.replaceChildren(...D.scenarios.map(s=>button(s.label,{'data-scn':s.id,role:'tab','aria-selected':String(s.id===scenario.id)})));
 if(control!==undefined)[...ctl.querySelectorAll('[data-control]')].find(e=>e.dataset.control===control&&e.value===option&&!e.disabled)?.focus({preventScroll:true});
 if(nav!==undefined){const back=[...ctl.querySelectorAll('[data-nav]')].find(b=>b.dataset.nav===nav);if(back&&!back.disabled)back.focus({preventScroll:true});}
 if(tab!==undefined)[...tabs.children].find(b=>b.dataset.scn===tab)?.focus({preventScroll:true});
}
// Keep native inputs mounted during pointer capture, key repeats and rapid input.
function refreshExplore(ctl){
 const e=scenario.explore,current=player.selection();
 for(const input of ctl.querySelectorAll('[data-control]')){
  const c=e.controls.find(c=>c.id===input.dataset.control),description=document.getElementById(input.getAttribute('aria-describedby'));
  if(c.kind==='steps'){
   const index=c.options.findIndex(o=>o.value===current.values[c.id]);input.value=String(index);input.setAttribute('aria-valuetext',c.options[index].label);input.nextElementSibling.textContent=c.options[index].label;if(description)description.textContent='';
  }else{
   input.checked=c.kind==='multi'?current.values[c.id].includes(input.value):current.values[c.id]===input.value;
   const reason=E.transition(e,current,c.id,input.value).reason;input.disabled=!!reason;if(description)description.textContent=reason??'';
  }
 }
}
// Candidates are validated before the player commits; one render updates all surfaces.
function exploreControls(ctl){
 const e=scenario.explore,current=player.selection();
 for(const [i,c]of e.controls.entries()){
  const group=element('fieldset');group.className='sg-explore';group.append(element('legend',c.label));
  if(c.kind==='steps'){
   const input=element('input'),index=c.options.findIndex(o=>o.value===current.values[c.id]),label=element('span',c.options[index].label),reason=element('small');
   input.type='range';input.min='0';input.max=String(c.options.length-1);input.step='1';input.value=String(index);input.dataset.control=c.id;
   input.setAttribute('aria-label',c.label);input.setAttribute('aria-valuetext',c.options[index].label);reason.id='explore-reason-'+i;reason.setAttribute('role','status');input.setAttribute('aria-describedby',reason.id);
   function commit(target,direction){
    const now=player.selection(),next=E.seek(e,now,c.id,target,direction);
    if(next?.changed)player.choose(next.values);
    else{input.value=String(c.options.findIndex(o=>o.value===now.values[c.id]));reason.textContent=next?'':(c.options[target]?E.transition(e,now,c.id,c.options[target].value).reason:'Unavailable option.');}
   }
   input.addEventListener('input',()=>commit(Number(input.value),0));
   input.addEventListener('keydown',event=>{
    const directions={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,Home:1,End:-1};
    if(!Object.hasOwn(directions,event.key))return;event.preventDefault();
    const direction=directions[event.key],at=c.options.findIndex(o=>o.value===player.selection().values[c.id]);
    const target=event.key==='Home'?0:event.key==='End'?c.options.length-1:at+direction;commit(target,direction);
   });
   group.append(input,label,reason);ctl.append(group);continue;
  }
  for(const [j,o]of c.options.entries()){
   const label=element('label'),input=element('input'),reason=E.transition(e,current,c.id,o.value).reason;
   input.setAttribute('aria-label',o.label);input.type=c.kind==='multi'?'checkbox':'radio';input.name='explore-'+i;input.value=o.value;input.dataset.control=c.id;
   input.checked=c.kind==='multi'?current.values[c.id].includes(o.value):current.values[c.id]===o.value;
   input.disabled=!!reason;label.append(input,document.createTextNode(o.label));
   {const description=element('small',reason??'');description.id='explore-reason-'+i+'-'+j;input.setAttribute('aria-describedby',description.id);label.append(description);}
   input.addEventListener('change',()=>{const t=E.transition(e,player.selection(),c.id,o.value);if(!t.reason&&t.changed)player.choose(t.values);});
   input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();input.click();}});
   group.append(label);
  }
  ctl.append(group);
 }
 const reset=button('Reset',{'data-reset':''});reset.addEventListener('click',()=>{selection=null;origin=null;hover=null;player.reset();writeRoute();$('#sg-ctl [data-reset]').focus({preventScroll:true});});ctl.append(reset);
}
function close(){const previous=selection;selection=null;render(true);writeRoute();const back=origin?.isConnected?origin:previous?.sid?live.get(previous.sid)?.el:[...document.querySelectorAll('[data-term]')].find(e=>e.dataset.term===previous?.term);if(back?.isConnected)back.focus({preventScroll:true});else $(scenario.explore?'#sg-ctl [data-reset]':'#sg-ctl [data-nav=play]').focus({preventScroll:true});}
function select(id,target){const s=[...live.values()].map(r=>r.s).find(s=>s.id===id);const position=target.dataset.widget?.split('/').map(Number),widget=position?current().aside?.[position[0]]?.items?.[position[1]]:null;const on=widget?.on??s?.on;if(!s||!on)return;origin=target;selection={sid:id,on,...(position?{widget:target.dataset.widget}:{})};render(true);writeRoute();$('#sg-insp button').focus({preventScroll:true});}
svg.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('[data-sid]')){e.preventDefault();select(e.target.closest('[data-sid]').dataset.sid,e.target);}});
document.addEventListener('click',e=>{const t=e.target.closest('[data-card-chip],[data-sid],[data-close],[data-term],[data-nav],[data-scn]');if(!t)return;
 if(t.hasAttribute('data-card-chip')&&!t.dataset.sid){if(Object.hasOwn(D.cards,t.dataset.on)){origin=t;selection={on:t.dataset.on};render();writeRoute();$('#sg-insp button').focus({preventScroll:true});}return;}
 if(t.dataset.scn)return void player.scenario(t.dataset.scn);
 if(t.dataset.nav!==undefined){const n=t.dataset.nav;if(n==='play')player.toggle();else player.go(n==='prev'?cursor-1:n==='next'?cursor+1:Number(n));return;}
 if(t.dataset.term){origin=t;selection={term:t.dataset.term};render();writeRoute();return;}if(t.hasAttribute('data-close'))close();else select(t.dataset.sid,t);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&selection){e.preventDefault();close();return;}if(e.target.closest('#sg-insp,.sg-local,button,a,summary,input,select,textarea,[role=slider],[role=button],[contenteditable]')||e.altKey||e.ctrlKey||e.metaKey)return;if(e.key==='ArrowRight'){e.preventDefault();player.go(cursor+1);}else if(e.key==='ArrowLeft'){e.preventDefault();player.go(cursor-1);}else if(e.key===' '){e.preventDefault();player.toggle();}});
svg.addEventListener('pointerover',e=>{const t=e.target.closest('[data-sid]');hover=live.get(t?.dataset.sid)?.s.link??null;decorate();});
svg.addEventListener('pointerout',e=>{const t=e.target.closest('[data-sid]');if(t&&e.relatedTarget&&t.contains(e.relatedTarget))return;hover=null;decorate();});
$('#sg-aside').addEventListener('pointerover',e=>{const t=e.target.closest('[data-widget]');if(!t)return;const [i,j]=t.dataset.widget.split('/').map(Number);hover=current().aside?.[i]?.items?.[j]?.link??live.get(t.dataset.sid)?.s.link;decorate();});
$('#sg-aside').addEventListener('pointerout',e=>{const t=e.target.closest('[data-widget]');if(t&&e.relatedTarget&&t.contains(e.relatedTarget))return;hover=null;decorate();});
reduced.addEventListener('change',()=>{finishMotion();previousFrame=null;channelMotion.preference(reduced.matches);render(false);});
document.addEventListener('visibilitychange',()=>{player.visibility(document.hidden);channelMotion.visibility(document.hidden);});
flow.addEventListener('change',()=>{const next=window.StageLayoutAt(D.layouts,innerWidth);document.querySelector('.sg-app').classList.toggle('sg-narrow',flow.matches);if(next!==layout){finishMotion();layout=next;previousFrame=null;channelMotion.enter(current(),null,motionShapes());render(false);}});
addEventListener('pagehide',()=>{player.dispose();channelMotion.dispose();finishMotion();},{once:true});
addEventListener('hashchange',readRoute);addEventListener('popstate',readRoute);
channelMotion.preference(reduced.matches);channelMotion.enter(current(),null,motionShapes());if(!readRoute())render();window.animeGen=Object.freeze({go:player.go,scenario:player.scenario,get state(){return player.state();}});
document.documentElement.dataset.sgReady='true';
} catch(error) {
 const message=document.createElement('p');message.setAttribute('role','alert');message.id='sg-error';message.textContent=`The interactive picture could not load: ${error.message} The full guided text remains available in Guided steps.`;document.querySelector('main').prepend(message);document.documentElement.dataset.sgReady='error';
}
})();
