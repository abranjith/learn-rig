/** Generic chart layout only: scene data and physical models are never recomputed here. */
export function createPlotTools(){
 const bounds={left:58,right:382,top:32,bottom:210},view=[0,0,400,270];
 const patterns=['','8 3','2 3','10 3 2 3','6 3 2 3 2 3','14 4'];
 const style=(series,index)=>({color:series.role==='reference'?'var(--plot-reference)':`var(--plot-${index%6})`,dash:series.role==='reference'?(index%2?'3 4':'9 4'):patterns[index%6]});
 const ticks=(domain,authored)=>authored??Array.from({length:5},(_,i)=>domain[0]+(domain[1]-domain[0])*i/4);
 const position=(w,[x,y])=>[bounds.left+(x-w.xDomain[0])/(w.xDomain[1]-w.xDomain[0])*(bounds.right-bounds.left),bounds.bottom-(y-w.yDomain[0])/(w.yDomain[1]-w.yDomain[0])*(bounds.bottom-bounds.top)];
 const anchor=(series)=>series.labelAt==='peak'?series.points.reduce((best,p)=>p[1]>best[1]?p:best,series.points[0]):series.points.at(-1);
 function labels(items){
  if(!items.length)return [];
  const gap=Math.min(20,(bounds.bottom-bounds.top-20)/Math.max(1,items.length-1));
  const sorted=items.map((it,i)=>({...it,order:i,labelX:Math.max(bounds.left+4,Math.min(bounds.right-it.label.length*7.8-8,it.x+9)),labelY:Math.max(bounds.top+12,Math.min(bounds.bottom-8,it.y-8))})).sort((a,b)=>a.labelY-b.labelY||a.order-b.order);
  for(let i=1;i<sorted.length;i++)sorted[i].labelY=Math.max(sorted[i].labelY,sorted[i-1].labelY+gap);
  sorted.at(-1).labelY=Math.min(sorted.at(-1).labelY,bounds.bottom-8);
  for(let i=sorted.length-2;i>=0;i--)sorted[i].labelY=Math.min(sorted[i].labelY,sorted[i+1].labelY-gap);
  return sorted.sort((a,b)=>a.order-b.order);
 }
 const format=(v,decimals)=>decimals===undefined?String(v):v.toFixed(decimals);
 const tickLabel=v=>new Intl.NumberFormat('en-US',{maximumFractionDigits:8}).format(v);
 return {bounds,view,style,ticks,position,anchor,labels,format,tickLabel};
}
export const plots=createPlotTools();
