import {createNumericResolver} from './values.mjs';
const resolveNumeric=createNumericResolver();
import {stateEntries} from './explore.mjs';
const channelId=/^[A-Za-z][A-Za-z0-9_]*$/;
export const binding=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
/** Numeric bindings are data only, with own-property channel resolution. */
export function numeric(ck,p,v,channels){
 if(Number.isFinite(v))return;
 if(!binding(v)||typeof v.channel!=='string'||!channelId.test(v.channel)||Object.keys(v).some(k=>!['channel','scale','offset','samples','period'].includes(k))){ck.error(p,'finite number or numeric channel binding required');return;}
 if(!Object.hasOwn(channels,v.channel))ck.error(`${p}.channel`,'unknown initial numeric channel');
 if(Object.hasOwn(channels,v.channel)&&!Number.isFinite(channels[v.channel]))ck.error(`${p}.channel`,'numeric source channel required');
 if(v.period!==undefined&&(!Number.isFinite(v.period)||v.period<=0||v.samples===undefined))ck.error(`${p}.period`,'positive finite period with samples required');
 if(v.samples!==undefined){if(!Array.isArray(v.samples)||v.samples.length<2)ck.error(`${p}.samples`,'at least two ordered finite [input,value] samples required');else v.samples.forEach((a,i,all)=>{if(!Array.isArray(a)||a.length!==2||!a.every(Number.isFinite)||(i&&(!Array.isArray(all[i-1])||a[0]<=all[i-1][0])))ck.error(`${p}.samples[${i}]`,'ordered finite [input,value] sample required');});}
 for(const k of ['scale','offset'])if(v[k]!==undefined&&!Number.isFinite(v[k]))ck.error(`${p}.${k}`,'finite number required');
 if(Array.isArray(v.samples)&&v.samples.some(a=>Array.isArray(a)&&!Number.isFinite(a[1]*(v.scale??1)+(v.offset??0))))ck.error(p,'sample binding must resolve to a finite number');
 if(Object.hasOwn(channels,v.channel)&&!v.samples&&!Number.isFinite(resolveNumeric(v,channels)))ck.error(p,'binding must resolve to a finite number');
}
/** Carry endpoints only inside a guided scenario; Explore states are independent. */
export function normalizeChannels(ck,data){
 for(const [si,s]of data.scenarios.entries()){
  if(!s.explore&&!Array.isArray(s.steps))continue;
  let previous={};const initial=s.steps?.[0]?.channels??{};
  for(const [suffix,st]of stateEntries(s)){
   const p=`scenarios[${si}].${suffix}`;
   if(!st||typeof st!=='object'||Array.isArray(st)){ck.error(p,'step object required');continue;}
   for(const key of ['channels','rates'])if(st[key]!==undefined){
    if(!binding(st[key]))ck.error(`${p}.${key}`,'numeric channel record required');
    else for(const [id,v]of Object.entries(st[key])){
     if(!channelId.test(id))ck.error(`${p}.${key}.${id}`,'invalid channel ID');
     if(key==='rates'?!Number.isFinite(v):!Number.isFinite(v)&&!['string','boolean'].includes(typeof v))ck.error(`${p}.${key}.${id}`,'finite number or canonical string/boolean required');
     if(!s.explore&&!Object.hasOwn(initial,id))ck.error(`${p}.${key}.${id}`,'channel must be declared in first step');
     if(s.explore&&key==='rates'&&v!==0)ck.error(`${p}.rates.${id}`,'Explore cannot play rates');
    }
   }
   if(st.duration!==undefined&&(!Number.isInteger(st.duration)||st.duration<0||st.duration>20000))ck.error(`${p}.duration`,'integer duration 0..20000 required');
   if(st.motionNote!==undefined)ck.text(`${p}.motionNote`,st.motionNote);
   if(st.channels!==undefined||Object.keys(previous).length){st.channels={...(s.explore?{}:previous),...st.channels};previous=st.channels;st.duration??=700;}
   if(st.rates)for(const id of Object.keys(st.rates))if(!Object.hasOwn(st.channels??{},id))ck.error(`${p}.rates.${id}`,'unknown numeric channel');
   if(st.rates)for(const id of Object.keys(st.rates))if(Object.hasOwn(st.channels??{},id)&&!Number.isFinite(st.channels[id]))ck.error(`${p}.rates.${id}`,'numeric source channel required');
  }
 }
}
