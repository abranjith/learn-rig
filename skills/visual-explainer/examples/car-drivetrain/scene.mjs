// Build-time drivetrain model presented through the generic stage contract.
import buildModel,{meta as original,guided,exploreCondition,SLOW,FD,CAR,cond,GRIP,FD_Z} from './model.mjs';
import {picture,bind,sampled} from './picture.mjs';
const first=guided('cruise');
export const meta={format:'anime-gen/3',id:original.id,title:original.title,subtitle:'Follow the moving parts. Inspect a part for specifications, live readings and model detail.',aside:'under',stageLabel:'Engine, coupling, gearbox, final drive and road',hint:'Select a moving part, torque flow, gauge or plot.',layouts:{wide:{view:[0,0,1180,622]},narrow:{view:[0,0,370,1140],below:880}},scenarios:[...original.scenarios.map(s=>({id:s.id,label:({cruise:'Cruise',gears:'Compare gears',shift:'Upshift',lugging:'Lugging & limiter',automatic:'Manual & automatic'})[s.id],question:s.description,nav:'list'})),{id:'explore',label:'Explore',question:'How do gear and idealized throttle change the same 3,500 rpm operating point?',explore:true}],terms:first.teaching.terms.slice(0,8).map(t=>({id:t.id,name:t.name,def:t.definition})),about:{audience:original.audience,misconception:original.misconception,assumptions:[...original.assumptions,'Explore fixes the engine at 3,500 rpm with the manual clutch fully engaged. Throttle is an idealized brake-torque fraction, not a real throttle calibration or a time integration of acceleration.','Plotted torque curves are full-throttle references. Filled live markers show the selected operating point; direct labels and line patterns identify the model curves.'],sources:original.sources}};
const clean=v=>JSON.parse(JSON.stringify(v));
const code=(title,value)=>({type:'code',title,text:JSON.stringify(value,null,2),language:'json'});
const tone=t=>({orange:'amber',slate:'grey'})[t]??t;
const snapshot=st=>Object.fromEntries(['id','phase','duration','channels','rates','focus','tables','panel'].filter(k=>st[k]!==undefined).map(k=>[k,st[k]]));
export const chartTitles={pv:'Follow pressure through one engine cycle',tqplot:'Find the engine speeds that deliver the most torque',wtqplot:'Compare how each gear trades torque for road speed'};
function plots(model,ch,explore){return model.parts.filter(p=>p.type==='plot').map(p=>{
 const wheel=p.id==='wtqplot',wheelCeiling=Math.ceil(Math.max(3000,...model.steps.map(s=>s.channels.wheelTq))/1000)*1000;
 const series=p.series.map((s,i)=>({id:'s'+i,label:wheel?(i<6?s.label+' gear':i===6?'Road load':'Grip limit'):s.label,tone:tone(s.tone),role:wheel&&i>=6?'reference':'data',labelAt:wheel&&i>=6?'end':'peak',points:s.points}));
 if(wheel){
  // Extend only the two reference curves with the same build-time model; retain every original sample.
  series[6].points=[...series[6].points,...[210,220,230,240,250].map(speed=>[speed,Math.round(cond({gear:1,kmh:speed}).road*CAR.rw)])];
  series[7].points=[...series[7].points,[250,Math.round(GRIP*CAR.rw)]];
 }
 if(p.id==='pv'&&explore)series.push({id:'operating',label:'Selected operating point',role:'data',labelAt:'peak',points:explore.points});
 const markers=p.id==='pv'?[{id:'current',label:'Cycle now',tone:'amber',series:explore?'operating':'s'+ch.pvIdx,t:bind('crank'),samples:p.series[0].t,mod:720}]:p.markers.map((m,i)=>({id:'m'+i,label:wheel?'Current operating point':i?'Actually used':'Available now (hollow)',symbol:!wheel&&i===0?'ring':'circle',tone:tone(m.tone),x:bind(m.x.slice(1)),y:bind(m.y.slice(1)),...(wheel?{panel:ch.gearActive?'s'+(ch.gearIdx-1):null}:{})}));
 const descriptions={
  pv:'Trace one 720-degree cycle. The closed-loop area is indicated work before friction. Direct labels identify full throttle, cruise and any selected Explore input.',
  tqplot:'Compare full-throttle torque with the torque actually used. The hollow circle shows available torque; the filled dot shows the current load. Torque is not power.',
  wtqplot:`Lower gears offer more torque over a shorter speed range. All panels share 0-${wheelCeiling.toLocaleString('en-US')} N\u00b7m scales. Curves are full-throttle manual references; the live dot also reflects load and coupling. Grip limits usable torque. Curves end at 6,500 rpm, not a predicted top speed.${wheelCeiling>3000?' The taller scale includes converter torque multiplication.':''}`
 };
 const source=wheel?`Illustrative 2.0 L vehicle model, not measured car data. Reference wheel torque = engine torque x gear ratio x (${FD_Z[1]}/${FD_Z[0]} final drive) x ${Math.round(CAR.eta*100)}% efficiency. Road load and grip are expressed as equivalent wheel torque using the ${CAR.rw} m tyre radius.`:p.id==='pv'?"Computed from this explainer's idealized 720-degree cylinder model, not a measured pressure trace. See About for assumptions.":'Illustrative 2.0 L engine curve sampled from 1,000 to 6,500 rpm, not measured engine data.';
 return {kind:'plot',id:p.id,title:chartTitles[p.id],description:descriptions[p.id],source,sources:wheel?original.sources.slice(1):original.sources.slice(0,1),decimals:{x:1,y:2},xDomain:wheel?[0,250]:p.id==='tqplot'?[0,7000]:[0,600],yDomain:wheel?[0,wheelCeiling]:p.id==='tqplot'?[0,250]:[0,60],xTicks:wheel?[0,50,100,150,200,250]:p.id==='tqplot'?[0,1000,2000,3000,4000,5000,6000,7000]:[0,100,200,300,400,500,600],yTicks:wheel?Array.from({length:7},(_,i)=>i*wheelCeiling/6):p.id==='tqplot'?[0,50,100,150,200,250]:[0,10,20,30,40,50,60],xLabel:wheel?'Road speed (km/h)':p.id==='tqplot'?'Engine speed (rpm)':'Cylinder volume (cm\u00b3)',yLabel:wheel?'Wheel torque (N\u00b7m)':p.id==='tqplot'?'Engine torque (N\u00b7m)':'Cylinder pressure (bar)',series,markers,...(wheel?{layout:'small-multiples',highlightLabel:'Current gear',...(ch.gearActive?{highlight:'s'+(ch.gearIdx-1)}:{})}:{})};
});}
function present(stage,model,st,explore){
 const ch={...st.channels,driveAngle:st.channels.inShaft+st.channels.drivePhase};
 const tooth=360/ch.z2,phi=((90-90*ch.z1/ch.z2-.5*tooth)%tooth+tooth)%tooth;
 ch.drivenAngle=ch.gearActive?ch.outShaft:phi-ch.driveAngle*ch.z1/ch.z2;
 ch.freeGearRpm=ch.inRpm*ch.z1/ch.z2;
 const selected=plots(model,ch,explore),cards={};
 const contract=clean({parts:model.parts,stats:model.stats,viewBox:model.viewBox});
 for(const part of model.parts.filter(p=>p.info||p.type==='flow')){
  const fluid=ch.couplingStyle==='fluid',title=part.id==='clutch'?ch.couplingName:part.info?.title??part.id;
  const rows=[...(part.info?.specs??[])];
  for(const row of part.live??[]){const channel=row.ch.slice(1);if(typeof ch[channel]==='number')rows.push({label:row.label,value:bind(channel),unit:row.unit,decimals:row.decimals??0});else rows.push([row.label+' (endpoint)',String(ch[channel])]);}
  if(part.type==='flow'){const channel=part.value.slice(1);rows.push({label:'Transmitted now',value:bind(channel),unit:part.id==='f-road'?'Nm':'Nm',decimals:1});}
  if(part.id==='cyl'){
   const p=selected[0],m=p.markers[0],pts=p.series.find(s=>s.id===m.series).points;
   rows.push({label:'Pressure now',value:{channel:'crank',period:720,samples:pts.map((v,i)=>[i*5,v[1]])},unit:'bar',decimals:2});
   rows.push({label:'Volume now',value:sampled(t=>{const i=t/5;return pts[i][0];}),unit:'cc',decimals:2});
  }
  if(part.id==='gear-driven')rows.push({label:'Meshed gear speed now',value:bind('freeGearRpm'),unit:'rpm',decimals:0});
  if(part.id==='clutch')rows.push({label:'Slip heat / loss',value:bind('slipHeat'),unit:'kW',decimals:2});
  const blocks=[...(part.info?[{type:'p',text:['wtqplot','tqplot'].includes(part.id)?selected.find(w=>w.id===part.id).description:part.info.explain}]:[]),...(part.id==='clutch'?[{type:'p',text:fluid?'Fluid coupling: pump drives turbine through fluid; the stator multiplies torque until coupling. Lockup eliminates slip.':'Friction plates separate or clamp. During slip, torque times angular speed difference becomes heat.'}]:[])];
  if(part.id==='selector'||part.id==='wtqplot'||part.id==='clutch'&&ch.couplingStyle==='fluid')for(const table of st.tables??[])blocks.push({type:'table',title:table.title,columns:table.columns,rows:table.rows},...(table.note?[{type:'p',text:table.note}]:[]));
  if(part.id==='cyl')blocks.push({type:'p',text:st.explain??'Steady operating point, evaluated at build time.'},...(st.why?[{type:'p',text:st.why}]:[]),code('Endpoint model snapshot',snapshot(st)),code('Model contract',contract));
  cards[part.id]=stage.card({title,rows,blocks});
 }
 // Shafts and original flow-only labels remain independently inspectable.
 for(const p of model.parts)if(!cards[p.id]&&['shaft','text'].includes(p.type)){const channel=p.spin?.slice(1);cards[p.id]=stage.card({title:p.id.replaceAll('-',' '),rows:channel?[{label:'Angle now',value:bind(channel),unit:'deg',decimals:1}]:[],blocks:[{type:'p',text:'Follow this connection along the torque path. Full endpoint values are in the cylinder model snapshot.'}]});}
 const c=st.operating??st.condition;
 ch.roadLoad=c.road;ch.netForce=Math.min(c.force,CAR.mu*CAR.m*CAR.g*CAR.front)-c.road;ch.acceleration=c.accel;ch.ratio=c.rt;ch.overallRatio=c.rt*FD;
 ch.slipHeat=ch.lockup?0:Math.max(0,((ch.couplingStyle==='fluid'?c.clutchTq*c.rpm-c.gearInTq*c.inRpm:c.clutchTq*(c.rpm-c.inRpm)))*2*Math.PI/60/1000);
 const facts=[['rpm','Engine','rpm',0],['inRpm','Input shaft','rpm',0],['engTq','Engine torque','Nm',1],['power','Engine power','kW',1],['speed','Road speed','km/h',1],['wheelTq','Wheel torque','Nm',1],['force','Requested push','N',0],['slip','Coupling slip','%',1],['slipHeat','Slip heat / loss','kW',2],['ratio','Gear ratio',':1',2],['overallRatio','Overall ratio',':1',2],['roadLoad','Drag + rolling load','N',0],['netForce','Usable net force','N',0],['acceleration','Acceleration','m/s^2',2]].map(([id,label,unit,decimals])=>({id,label,value:bind(id),unit,decimals}));
 return {id:st.id,...(st.focus?.length?{link:st.focus[0]}:{}),duration:st.duration,channels:ch,rates:{...st.rates,...(st.rates.inShaft!==undefined?{driveAngle:st.rates.inShaft,drivenAngle:ch.gearActive?st.rates.outShaft:-st.rates.inShaft*ch.z1/ch.z2}:{})},short:st.title??st.id,caption:st.title??`Gear ${ch.gear}, ${explore.throttle}% idealized throttle at 3,500 rpm.`,motionNote:`Display motion slowed ${Math.round(SLOW)}x. Shift represents about 0.5 s of real time. Pause freezes parts and readings.`,frame:Object.fromEntries(['wide','narrow'].map(layout=>[layout,picture(layout,ch,cards)])),aside:[{kind:'facts',id:'live',title:'Live readings - synchronized with parts',items:facts},...selected,...(st.panel?.alert?[{kind:'note',text:st.panel.alert.text}]:[]),...(explore?[{kind:'note',text:'Steady operating points: throttle scales brake torque. These are not a time integration or a real throttle map. Full-throttle curves remain reference lines.'}]:[])]};
}
export default function build({scenario,stage}){
 if(scenario!=='explore'){const model=guided(scenario);return {steps:model.steps.map(st=>present(stage,model,st))};}
 const model=guided('gears'),states={};
 for(let gear=1;gear<=6;gear++)for(const throttle of [25,50,100]){const ex=exploreCondition(gear,throttle);states[`${gear}|${throttle}`]=present(stage,model,{...ex,title:`Gear ${gear}, ${throttle}% idealized throttle at 3,500 rpm.`,tables:[],focus:[]},{...ex,throttle});}
 return {explore:{controls:[{id:'gear',kind:'single',label:'Gear',options:[1,2,3,4,5,6].map(g=>({value:String(g),label:String(g)}))},{id:'throttle',kind:'steps',label:'Throttle',options:[25,50,100].map(t=>({value:String(t),label:t+'%'}))}],initial:{gear:'3',throttle:'100'},states}};
}
