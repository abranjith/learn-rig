import {ENG,vol,VC,VD} from './model.mjs';
const rad=Math.PI/180;
export const bind=(channel,scale=1,offset=0)=>({channel,scale,offset});
export const sampled=(f,offset=0,scale=1)=>({channel:'crank',period:720,samples:Array.from({length:145},(_,i)=>[i*5,f(i*5)]),offset,scale});
const lift=(t,open)=>{const a=((t-open)%720+720)%720;return a<240?Math.sin(Math.PI*a/240)*9:0;};
/** Local build-time geometry, including tooth counts and crank-linked lookup samples. */
export function picture(layout,ch,cards){
 const narrow=layout==='narrow',out=[];
 const add=(id,type,geom,extra={})=>{const root=id.split(':')[0];out.push({id,type,...geom,tone:'blue',...extra,...(cards[root]?{on:cards[root],link:root,tab:true,label:extra.label??root}: {})});};
 const text=(id,x,y,text,size=14,extra={})=>add(id,'text',{x,y,text,size},extra);
 const path=(id,x,y,d,rotate=0,tone='blue')=>add(id,'path',{x,y,d,rotate},{tone,style:d.includes('Z')?'outline':'plain'});
 const rect=(id,x,y,w,h,tone='grey')=>add(id,'rect',{x,y,w,h,rx:5},{tone,style:'soft'});
 const line=(id,x1,y1,x2,y2,tone='grey',w=4)=>add(id,'line',{x1,y1,x2,y2},{tone,w});
 const gear=(id,x,y,z,r,channel,offset=0,tone='blue')=>{
  const pts=Array.from({length:z*4},(_,i)=>{const a=(i/(z*4)*360-90)*rad,rr=i%4===0||i%4===3?r-3:r+3;return [+(Math.cos(a)*rr).toFixed(3),+(Math.sin(a)*rr).toFixed(3)];});
  const d=pts.map(([a,b],i)=>(i?'L':'M')+a+' '+b).join('')+'Z M0 0L0 '+(-r+8);
  path(id,x,y,d,bind(channel,1,offset),tone);text(id+':label',x,y+r+23,z+' teeth',13,{anchor:'middle',tone});
 };
 const box=(id,x,y,w,h,title)=>{rect(['clutch','ring','wheel'].includes(id)?id+':box':id,x,y,w,h);text(id+':title',x+10,y+22,title,14,{tone:'ink',weight:650});};
 const ex=12,ey=12,cx=narrow?204:264,cy=12,gx=narrow?12:424,gy=narrow?300:12,fx=narrow?204:674,fy=gy,wx=narrow?12:914,wy=narrow?590:12;
 box('cyl',ex,ey,narrow?180:240,270,'One cylinder of four');
 const px=ex+45,py=ey+64,crx=px+45,r=30,rod=ENG.rod/ENG.stroke*60,cry=py+33+r+rod;
 rect('cyl:wall',px,py,90,118);const piston=sampled(t=>(vol(t)-VC)/VD*60,py+25);
 add('cyl:piston','rect',{x:px+3,y:piston,w:84,h:15,rx:2},{tone:'amber'});
 const pinx=sampled(t=>Math.sin(t*rad)*r,crx),piny=sampled(t=>-Math.cos(t*rad)*r,cry);
 line('cyl:rod',crx,sampled(t=>(vol(t)-VC)/VD*60,py+33),pinx,piny,'ink',5);
 for(const [name,vx,open,tone]of [['intake',px+23,710,'blue'],['exhaust',px+65,490,'grey']]){line('cyl:'+name,vx,sampled(t=>lift(t,open),py-18),vx,sampled(t=>lift(t,open),py+9),tone,4);add('cyl:'+name+'head','rect',{x:vx-10,y:sampled(t=>lift(t,open),py+8),w:20,h:4,rx:1},{tone});}
 path('crankshaft',crx,cry,'M0 -30L0 30M-30 0L30 0',bind('crank'),'amber');
 text('cyl:stroke',ex+10,ey+252,'Intake / squeeze / burn / exhaust',10,{tone:'muted'});
 box('clutch',cx,cy,narrow?154:148,270,ch.couplingName);
 const ccx=cx+(narrow?77:74),ccy=cy+136;
 if(ch.couplingStyle==='fluid'){
  add('clutch:fluid','circle',{cx:ccx,cy:ccy,r:48},{tone:'teal',style:'soft'});
  path('clutch',ccx,ccy,'M-40 0L-10 -30L0 -6L10 -30L40 0L10 30L0 6L-10 30Z',bind('crank'),'teal');
  path('clutch:turbine',ccx,ccy,'M-27 0L27 0M0 -27L0 27',bind('inShaft'),'blue');
 }else{
  path('clutch',ccx-14,ccy,'M-7 -43L-7 43L7 43L7 -43Z M-7 -20L7 20',bind('crank'),'amber');
  path('clutch:disc',bind('engagement',-13,ccx+25),ccy,'M-5 -35L-5 35L5 35L5 -35Z M-5 -20L5 20',bind('inShaft'),'blue');
 }
 text('clutch:state',cx+10,cy+225,ch.lockup?'Lockup engaged':ch.engagement===0?'Disconnected':ch.slip?'Slipping':'Clamped',13,{tone:'ink'});
 text('clutch:detail',cx+10,cy+246,'Inspect slip + heat',12,{tone:'muted'});
 box('selector',gx,gy,narrow?180:238,270,'Gearbox - selected '+ch.gear);
 gear('gear-driven',gx+89,gy+102,ch.z2,75*ch.z2/(ch.z1+ch.z2),'drivenAngle',0,'amber');
 gear('gear-drive',gx+89,gy+177,ch.z1,75*ch.z1/(ch.z1+ch.z2),'driveAngle');
 text('selector:state',gx+10,gy+248,ch.gearActive?'Pair locked to shaft':'Neutral - no drive',13,{tone:'ink'});
 box('ring',fx,fy,narrow?154:228,270,'Final drive - 4.06:1');
 const rp=narrow?10.6:14,rr=rp*69/17,frx=fx+(narrow?22:65),fry=fy+134;
 gear('pinion',frx,fry,17,rp,'outShaft',0,'amber');gear('ring',frx+rp+rr,fry,69,rr,'wheel',ch.ringPhase,'green');
 box('wheel',wx,wy,narrow?180:252,270,'Wheel - road');
 const wcx=wx+(narrow?90:126),wcy=wy+128;
 add('wheel','circle',{cx:wcx,cy:wcy,r:60},{tone:'green',style:'outline'});path('wheel:spokes',wcx,wcy,'M-54 0L54 0M0 -54L0 54M-38 -38L38 38M-38 38L38 -38',bind('wheel'),'green');line('wheel:road',wx+10,wy+194,wx+(narrow?170:242),wy+194,'ink',3);text('wheel:grip',wx+10,wy+235,'Grip limits usable push',12,{tone:'muted'});
 const flows=[['f-eng','qEng','Engine'],['f-clutch','qClutch','Coupling'],['f-gear','qGear','Gearbox'],['f-final','qWheel','Final'],['f-road','qRoad','Wheel torque']];
 flows.forEach(([id,key,title],i)=>{const x=narrow?(i%2)*184+12:12+i*234,y=narrow?894+Math.floor(i/2)*65:305;rect(id,x,y,narrow?172:224,53,'amber');text(id+':title',x+8,y+17,title,12,{tone:'ink'});text(id+':reading',x+8,y+33,ch[key].toFixed(1)+' Nm (endpoint)',11,{tone:'ink'});line(id+':flow',x+8,y+43,bind(key,narrow?.012:.018,x+8),y+43,'amber',5);});
 const ax=narrow?204:12,ay=narrow?590:390;
 for(const [i,[id,key,label,max]]of [['tach','rpm','Engine rpm',7000],['speedo','speed','Road km/h',200]].entries()){
  const y=ay+i*92;box(id,ax,y,narrow?154:220,82,label);text(id+':reading',ax+10,y+40,ch[key].toFixed(key==='speed'?1:0)+' (endpoint)',12,{tone:'ink'});line(id+':track',ax+10,y+54,ax+(narrow?144:210),y+54,'grey',8);line(id+':value',ax+10,y+54,bind(key,(narrow?134:200)/max,ax+10),y+54,'blue',8);
 }
 for(const [i,[id,title]]of [['pv','Pressure / volume'],['tqplot','Engine torque'],['wtqplot','Wheel torque']].entries()){const x=narrow?204:264+i*304,y=narrow?784+i*25:410; text(id,x+4,y,title+' (inspect)',13,{tone:'blue'});}
 // Visible shafts follow the physical connections; the selector's lock is explicit.
 if(narrow){line('crankshaft:connection',crx,cry,ccx-21,ccy,'amber',5);path('input-shaft',0,0,`M${ccx+10} ${ccy}H198V${gy+177}H${gx+89}`,0,'blue');line('output-shaft',gx+89,gy+102,frx,fry,'amber',5);path('halfshaft',0,0,`M${frx+rp+rr} ${fry}V580H${wcx}V${wcy}`,0,'green');}
 else{line('crankshaft:connection',crx,cry,ccx-21,ccy,'amber',5);path('input-shaft',0,0,`M${ccx+10} ${ccy}L${gx+89} ${gy+177}`,0,'blue');line('output-shaft',gx+89,gy+102,frx,fry,'amber',5);path('halfshaft',0,0,`M${frx+rp+rr} ${fry}L${wcx} ${wcy}`,0,'green');}
 rect('selector:dog',gx+133,gy+78,13,45,ch.gearActive?'amber':'grey');text('selector:dog-label',gx+10,gy+52,ch.gearActive?'Dog locked':'Dog released',12,{tone:ch.gearActive?'amber':'muted'});
 for(const shape of out){for(const key of ['y','cy','y1','y2'])if(shape[key]!==undefined){if(typeof shape[key]==='number')shape[key]+=32;else shape[key]={...shape[key],offset:(shape[key].offset??0)+32};}}
 text('motion-note',12,16,'Display slowed 167x. Parts and live readings pause together.',narrow?10.5:13,{tone:'ink'});
 text('motion-real-time',12,31,'Shift: about 0.5 seconds real time; shown slowly here.',narrow?10.5:13,{tone:'muted'});
 const backgrounds=new Set(['cyl','clutch:box','selector','ring:box','wheel:box','tach','speedo','f-eng','f-clutch','f-gear','f-final','f-road']),connectors=new Set(['crankshaft:connection','input-shaft','output-shaft','halfshaft']);
 // Shafts pass behind moving parts so their strokes cannot steal part taps.
 const layer=s=>backgrounds.has(s.id)?0:connectors.has(s.id)?1:2;
 return out.sort((a,b)=>layer(a)-layer(b));
}
