import {createNumericResolver} from './values.mjs';
/** Browser-serializable numeric transitions with one cancellable RAF owner. */
export function createMotion(resolve=createNumericResolver()){
 const keys={rect:['x','y','w','h'],chip:['x','y','w','h'],text:['x','y'],circle:['cx','cy','r'],arc:['cx','cy','r','a0','a1'],line:['x1','y1','x2','y2'],path:['x','y','rotate']};
 const geometry=s=>Object.fromEntries(keys[s.type].map(k=>[k,s[k]]));
 const interpolate=(from,to,q)=>Object.fromEntries(Object.keys(to).map(k=>[k,from[k]+(to[k]-from[k])*q]));
 const polar=(cx,cy,r,a)=>{const t=a*Math.PI/180;return [cx+r*Math.sin(t),cy-r*Math.cos(t)];};
 function arcPath(cx,cy,r,a0,a1){
  const span=a1-a0;if(span<=0)return '';
  const [x0,y0]=polar(cx,cy,r,a0);
  if(span>=360){const [x1,y1]=polar(cx,cy,r,a0+180);return `M${x0} ${y0}A${r} ${r} 0 1 1 ${x1} ${y1}A${r} ${r} 0 1 1 ${x0} ${y0}`;}
  const [x1,y1]=polar(cx,cy,r,a1);return `M${x0} ${y0}A${r} ${r} 0 ${span>180?1:0} 1 ${x1} ${y1}`;
 }
 const dim=(shape,strong,focus)=>shape.nodim||!shape.link||shape.link===(strong||focus)?1:strong?0.28:focus?0.55:1;
 function controller(clock,paint,duration=700){
  let job=null;
  function finish(){if(!job)return;const old=job;job=null;clock.cancelAnimationFrame(old.raf);for(const t of old.transitions)paint(t,t.to,1);old.done();}
  function start(transitions,done=()=>{}){
   finish();const startAt=clock.now();job={transitions,done,raf:null};
   const tick=now=>{if(!job)return;const q=Math.min(1,Math.max(0,(now-startAt)/duration)),ease=q<0.5?2*q*q:1-(-2*q+2)**2/2;for(const t of transitions)paint(t,interpolate(t.from,t.to,ease),ease);if(q===1){const end=job;job=null;end.done();}else job.raf=clock.requestAnimationFrame(tick);};
   job.raf=clock.requestAnimationFrame(tick);
  }
  return {start,finish,get active(){return job!==null;}};
 }
 const resolveShape=(s,channels)=>({...s,...Object.fromEntries(keys[s.type].map(k=>[k,resolve(s[k],channels)]))});
 /** One transient clock. Canonical steps are never mutated; paused time is excluded. */
 function playback(clock,paint){
  let entry=null,from={},channels={},elapsed=0,last=0,raf=null,playing=false,hidden=false,reduced=false,spins={},rates={},progress=1,generation=0;
  const cancel=()=>{generation++;if(raf!==null)clock.cancelAnimationFrame(raf);raf=null;};
  const sample=()=>({channels:{...channels},spins:{...spins},progress});
  function update(now){
   const dt=Math.max(0,now-last);last=now;if(!entry)return;
   const before=elapsed;elapsed+=dt;progress=entry.duration===0?1:Math.min(1,elapsed/(entry.duration??700));
   channels=Object.fromEntries(Object.entries(entry.channels??{}).map(([id,to])=>[id,typeof to==='number'?(typeof from[id]==='number'?from[id]:to)+(to-(typeof from[id]==='number'?from[id]:to))*progress+(entry.rates?.[id]??0)*elapsed/1000:to]));
   const integral=(id,ms)=>{const t=ms/1000,d=(entry.duration??700)/1000,to=entry.channels[id],start=from[id]??to;return (d===0?to:start)*t+(d===0?0:(to-start)*(t<=d?t*t/(2*d):t-d/2))+(entry.rates?.[id]??0)*t*t/2;};
   for(const [id,rate]of Object.entries(rates)){
    const displacement=typeof rate==='number'?rate*dt/1000:(rate.scale??1)*(integral(rate.channel,elapsed)-integral(rate.channel,before))+(rate.offset??0)*dt/1000;
    spins[id]=(spins[id]??0)+displacement;
   }
  }
  function queue(){if(raf!==null||!playing||hidden||reduced||!entry)return;
   if(progress===1&&!Object.values(entry.rates??{}).some(Boolean)&&!Object.values(rates).some(v=>resolve(v,channels)!==0))return;
   const token=generation;raf=clock.requestAnimationFrame(now=>{if(token!==generation)return;raf=null;update(now);paint(sample());queue();});
  }
  function settle(){if(playing&&!hidden&&!reduced)update(clock.now());cancel();}
  function enter(step,previous=null,shapes=[],contiguous=false){
   settle();entry=step;elapsed=0;from=previous?.channels??step.channels??{};progress=previous&&step.duration!==0&&(Object.keys(step.channels??{}).length>0||shapes.some(s=>s.spin!==undefined))?0:1;channels={...(progress===0?from:step.channels)};
   rates=Object.fromEntries(shapes.filter(s=>s.type==='path').map(s=>[s.id,s.spin??0]));spins=Object.fromEntries(Object.keys(rates).map(id=>[id,contiguous?(spins[id]??0):0]));
   if(!previous)from=channels;last=clock.now();if(reduced){channels={...step.channels};progress=1;spins={};}paint(sample());queue();
  }
  function setPlaying(value){settle();playing=value;last=clock.now();paint(sample());queue();}
  function visibility(value){settle();hidden=value;last=clock.now();paint(sample());queue();}
  function preference(value){settle();reduced=value;if(value&&entry){channels={...entry.channels};spins={};elapsed=0;from=channels;progress=1;}last=clock.now();paint(sample());queue();}
  return {enter,setPlaying,visibility,preference,sample,dispose(){cancel();playing=false;entry=null;},get active(){return raf!==null;}};
 }
 return {keys,geometry,interpolate,polar,arcPath,dim,controller,resolve,resolveShape,playback};
}
export const motion=createMotion();
