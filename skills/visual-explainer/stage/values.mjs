/** Shared, browser-serializable data-only sampled numeric resolution. */
export function createNumericResolver(){
 return function resolve(v,channels){
  if(typeof v==='number')return v;
  if(!Object.hasOwn(channels,v?.channel)||!Number.isFinite(channels[v.channel]))return 0;
  let t=channels[v.channel];
  if(v.period)t=((t%v.period)+v.period)%v.period;
  if(v.samples){const a=v.samples;if(t<=a[0][0])t=a[0][1];else if(t>=a.at(-1)[0])t=a.at(-1)[1];else{let i=1;while(a[i][0]<t)i++;const lo=a[i-1][0],hi=a[i][0],span=hi-lo,q=Number.isFinite(span)?(t-lo)/span:(t/2-lo/2)/(hi/2-lo/2);t=(1-q)*a[i-1][1]+q*a[i][1];}}
  return t*(v.scale??1)+(v.offset??0);
 };
}
