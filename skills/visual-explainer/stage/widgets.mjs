import {safeSource} from './text.mjs';
import {createNumericResolver} from './values.mjs';
import {numeric,binding} from './channels.mjs';
/** Trace widgets contain literal snapshots, never executable code. */
export function validateTrace(ck,p,w,channels){
 if(w.kind==='code'){
  if(ck.array(`${p}.lines`,w.lines,1))w.lines.forEach((line,i)=>{if(typeof line!=='string')ck.error(`${p}.lines[${i}]`,'literal string required');});
  if(w.language!==undefined)ck.text(`${p}.language`,w.language);
  if(w.current!==null&&(!Number.isInteger(w.current)||w.current<1||w.current>w.lines?.length))ck.error(`${p}.current`,'null or 1-based line within lines required');return;
 }
 const key=w.kind==='facts'?'items':'frames';if(!ck.array(`${p}.${key}`,w[key]))return;const ids=new Set();
 w[key].forEach((it,i)=>{
  const q=`${p}.${key}[${i}]`;ck.text(`${q}.id`,it?.id);ck.text(`${q}.label`,it?.label);if(ids.has(it?.id))ck.error(`${q}.id`,'duplicate ID');ids.add(it?.id);
  if(w.kind==='stack'){ck.text(`${q}.location`,it?.location,true);return;}
  const value=it?.value;if(binding(value))numeric(ck,`${q}.value`,value,channels);else if(value!==null&&!['string','boolean'].includes(typeof value)&&!Number.isFinite(value))ck.error(`${q}.value`,'literal value or numeric binding required');
  ck.text(`${q}.unit`,it?.unit,true);if(it?.decimals!==undefined&&(!Number.isInteger(it.decimals)||it.decimals<0||it.decimals>6))ck.error(`${q}.decimals`,'integer decimals 0..6 required');
 });
}
/** Plot contract diagnostics retain exact authored paths. */
export function validatePlot(ck,p,w,channels,tones){
 for(const field of ['description','source','highlightLabel'])if(w[field]!==undefined)ck.text(`${p}.${field}`,w[field]);
 if(w.layout!==undefined&&!['overlay','small-multiples'].includes(w.layout))ck.error(`${p}.layout`,'overlay or small-multiples required');
 if(w.decimals!==undefined){if(!binding(w.decimals))ck.error(`${p}.decimals`,'x/y decimal precision record required');else for(const [axis,value]of Object.entries(w.decimals))if(!['x','y'].includes(axis)||!Number.isInteger(value)||value<0||value>6)ck.error(`${p}.decimals.${axis}`,'x/y integer precision 0..6 required');}
 if(w.sources!==undefined&&ck.array(`${p}.sources`,w.sources))w.sources.forEach((source,i)=>{ck.text(`${p}.sources[${i}].title`,source?.title);if(!safeSource(source?.url))ck.error(`${p}.sources[${i}].url`,'http(s) source URL required');});
 for(const axis of ['x','y']){
  const domain=w[`${axis}Domain`],q=`${p}.${axis}Domain`;
  const valid=Array.isArray(domain)&&domain.length===2&&domain.every(Number.isFinite)&&domain[0]<domain[1];if(!valid)ck.error(q,'strictly increasing finite domain required');
  if(w[`${axis}Label`]!==undefined)ck.text(`${p}.${axis}Label`,w[`${axis}Label`]);
  if(w[`${axis}Ticks`]!==undefined&&ck.array(`${p}.${axis}Ticks`,w[`${axis}Ticks`]))w[`${axis}Ticks`].forEach((v,i,a)=>{if(!Number.isFinite(v)||(i>0&&v<=a[i-1])||(valid&&(v<domain[0]||v>domain[1])))ck.error(`${p}.${axis}Ticks[${i}]`,'ordered in-domain finite tick required');});
 }
 const ids=(list,q)=>{const seen=new Set();list.forEach((it,i)=>{ck.text(`${q}[${i}].id`,it?.id);if(seen.has(it?.id))ck.error(`${q}[${i}].id`,'duplicate ID');seen.add(it?.id);ck.text(`${q}[${i}].label`,it?.label);if(it?.tone!==undefined&&!tones.includes(it.tone))ck.error(`${q}[${i}].tone`,'unknown tone');});};
 if(ck.array(`${p}.series`,w.series)){ids(w.series,`${p}.series`);w.series.forEach((s,i)=>{
  if(s?.role!==undefined&&!['data','reference'].includes(s.role))ck.error(`${p}.series[${i}].role`,'data or reference required');
  if(s?.labelAt!==undefined&&!['peak','end'].includes(s.labelAt))ck.error(`${p}.series[${i}].labelAt`,'peak or end required');
  if(ck.array(`${p}.series[${i}].points`,s?.points,2))s.points.forEach((v,j)=>{if(!Array.isArray(v)||v.length!==2||!v.every(Number.isFinite))ck.error(`${p}.series[${i}].points[${j}]`,'finite [x,y] point required');});
 });}
 if(w.layout!=='small-multiples'&&Array.isArray(w.series)&&w.series.filter(s=>s?.role!=='reference').length>3)ck.warnings.push(`${p}.series: more than three data lines; prefer small-multiples for a clear comparison`);
 if(w.layout==='small-multiples'&&Array.isArray(w.series)&&!w.series.some(s=>s?.role!=='reference'))ck.error(`${p}.series`,'small multiples require a data series');
 if(w.highlight!==undefined&&(typeof w.highlight!=='string'||(!Array.isArray(w.series)||!w.series.some(s=>s?.id===w.highlight))))ck.error(`${p}.highlight`,'unknown highlighted series');
 if(ck.array(`${p}.markers`,w.markers)){ids(w.markers,`${p}.markers`);w.markers.forEach((m,i)=>{
  const q=`${p}.markers[${i}]`;if(!m||typeof m!=='object')return;
  if(m.panel!==undefined){if(w.layout!=='small-multiples')ck.error(`${q}.panel`,'panel ownership requires small-multiples layout');if(m.panel!==null&&(typeof m.panel!=='string'||(!Array.isArray(w.series)||!w.series.some(s=>s?.id===m.panel&&s?.role!=='reference'))))ck.error(`${q}.panel`,'null or a data-series ID required');}

  if(m.symbol!==undefined&&!['circle','ring'].includes(m.symbol))ck.error(`${q}.symbol`,'circle or ring required');
  const parameter=m.series!==undefined||m.t!==undefined||m.samples!==undefined||m.mod!==undefined;
  if(parameter){
   if(m.x!==undefined||m.y!==undefined)ck.error(q,'cannot mix coordinate and sampled marker modes');
   const series=Array.isArray(w.series)?w.series.find(s=>s?.id===m.series):null;if(!series)ck.error(`${q}.series`,'unknown series');numeric(ck,`${q}.t`,m.t,channels);
   if(ck.array(`${q}.samples`,m.samples,2)){
    if(series&&m.samples.length!==series.points?.length)ck.error(`${q}.samples`,'one sample per series point required');
    m.samples.forEach((v,j,a)=>{if(!Number.isFinite(v)||(j>0&&v<=a[j-1]))ck.error(`${q}.samples[${j}]`,'strictly increasing finite sample required');});
   }
   if(m.mod!==undefined&&(!Number.isFinite(m.mod)||m.mod<=0))ck.error(`${q}.mod`,'positive finite modulus required');
  }else{numeric(ck,`${q}.x`,m.x,channels);numeric(ck,`${q}.y`,m.y,channels);}
 });}
}
/** Pure, browser-serializable widget values; no models or scene code execute here. */
export function createWidgetValues(resolve=createNumericResolver()){
 function marker(w,m,c){
  if(m.series===undefined)return [resolve(m.x,c),resolve(m.y,c)];
  const points=w.series.find(s=>s.id===m.series).points,a=m.samples;let t=resolve(m.t,c);if(m.mod)t=((t%m.mod)+m.mod)%m.mod;
  if(t<=a[0])return [...points[0]];if(t>=a.at(-1))return [...points.at(-1)];let i=1;while(a[i]<t)i++;
  const q=(t-a[i-1])/(a[i]-a[i-1]);return points[i-1].map((v,j)=>v+(points[i][j]-v)*q);
 }
 const inside=(w,[x,y])=>x>=w.xDomain[0]&&x<=w.xDomain[1]&&y>=w.yDomain[0]&&y<=w.yDomain[1];
 const value=(item,channels)=>item.value!==null&&typeof item.value==='object'?resolve(item.value,channels):item.value;
 function changed(widget,previous,channels,previousChannels){
  if(!previous)return new Set();const before=new Map(previous.items.map(it=>[it.id,value(it,previousChannels)]));
  return new Set(widget.items.filter(it=>!before.has(it.id)||!Object.is(value(it,channels),before.get(it.id))).map(it=>it.id));
 }
 const display=(it,c)=>{const v=value(it,c);return v===null?'Unknown':typeof v==='number'&&it.decimals!==undefined?v.toFixed(it.decimals):String(v);};
 return {resolve,marker,inside,value,changed,display};
}
