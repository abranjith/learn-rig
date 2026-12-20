import {stateEntries} from './explore.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {snapshot,BuildError} from './validate.mjs';
export const GZIP_THRESHOLD=150_000;
export const HTML_WARNING=300_000;
export const HTML_LIMIT=1_000_000;
export const jsonScript=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');

/** Repeated objects over 40 characters become references; literal markers are escaped. */
export function share(root){
 const counts=new Map(),index=new Map(),t=[];
 const count=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))count(x);const key=JSON.stringify(v);counts.set(key,(counts.get(key)??0)+1);}};count(root);
 function walk(v){
  if(!v||typeof v!=='object')return v;
  const key=JSON.stringify(v);
  if(index.has(key))return {$:index.get(key)};
  let out=Array.isArray(v)?v.map(walk):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,walk(x)]));
  if(!Array.isArray(v)&&Object.keys(v).length===1&&(Object.hasOwn(v,'$')||Object.hasOwn(v,'$literal')))out={$literal:Object.entries(v).map(([k,x])=>[k,walk(x)])};
  if(counts.get(key)>1&&key.length>40){const i=t.length;index.set(key,i);t.push(out);return {$:i};}return out;
 }
 const d=walk(root);return {t,d};
}
/** Serialized into the browser; validates reference bounds and cycles before expansion. */
export function expand(raw){
 if(!raw||!Array.isArray(raw.t)||!Object.hasOwn(raw,'d'))throw Error('Invalid packed envelope');
 const memo=new Map(),active=new Set();
 function walk(v){
  if(!v||typeof v!=='object')return v;
  if(!Array.isArray(v)&&Object.keys(v).length===1){
   if(Object.hasOwn(v,'$')){const i=v.$;if(!Number.isSafeInteger(i)||i<0||i>=raw.t.length)throw Error('Invalid packed reference');if(active.has(i))throw Error('Cyclic packed reference');if(memo.has(i))return memo.get(i);active.add(i);const result=walk(raw.t[i]);active.delete(i);memo.set(i,result);return result;}
   if(Object.hasOwn(v,'$literal')){if(!Array.isArray(v.$literal)||v.$literal.some(e=>!Array.isArray(e)||e.length!==2||typeof e[0]!=='string'))throw Error('Invalid literal marker');return Object.fromEntries(v.$literal.map(([k,x])=>[k,walk(x)]));}
  }
  return Array.isArray(v)?v.map(walk):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,walk(x)]));
 }
 return walk(raw.d);
}
export function poolShapes(data){
 const copy=snapshot(data),pool=[],ids=new Map();delete copy.warnings;
 const frame=shapes=>shapes.map(s=>{const key=JSON.stringify(s);if(!ids.has(key)){ids.set(key,pool.length);pool.push(s);}return ids.get(key);});
 for(const l of Object.values(copy.layouts))l.base=frame(l.base);
 for(const s of copy.scenarios)for(const [,st]of stateEntries(s))for(const [layout,shapes]of Object.entries(st.frame))st.frame[layout]=frame(shapes);
 copy.pool=pool;return copy;
}
/** Generic pool expansion is shared by all runtime clients and smoke readers. */
export function unpool(data){
 if(!Array.isArray(data.pool))throw Error('Invalid shape pool');
 const frame=indices=>indices.map(i=>{if(!Number.isSafeInteger(i)||i<0||i>=data.pool.length)throw Error('Invalid shape reference');return data.pool[i];});
 const layouts=Object.fromEntries(Object.entries(data.layouts).map(([k,l])=>[k,{...l,base:frame(l.base)}]));
 const state=st=>({...st,frame:Object.fromEntries(Object.entries(st.frame).map(([layout,indices])=>[layout,frame(indices)]))});
 const scenarios=data.scenarios.map(s=>s.explore?{...s,explore:{...s.explore,states:Object.fromEntries(Object.entries(s.explore.states).map(([k,st])=>[k,state(st)]))}}:{...s,steps:s.steps.map(state)});
 const {pool,...rest}=data;return {...rest,layouts,scenarios};
}
export function pack(data){
 const pooled=poolShapes(data),rawBytes=Buffer.byteLength(JSON.stringify({...data,warnings:undefined})),plain=jsonScript(share(pooled));
 const gzip=rawBytes>GZIP_THRESHOLD,encoded=gzip?gzipSync(Buffer.from(plain),{level:9,mtime:0}).toString('base64'):plain;
 return {encoded,gzip,rawBytes,packedBytes:Buffer.byteLength(encoded),frames:data.scenarios.reduce((n,s)=>n+stateEntries(s).length,0),shapes:pooled.pool.length,cards:Object.keys(data.cards).length};
}
export function unpack(encoded,gzip=false){return unpool(expand(JSON.parse(gzip?gunzipSync(Buffer.from(encoded,'base64')).toString('utf8'):encoded)));}
export function sizeDiagnostics(html,warnings=[]){const bytes=Buffer.byteLength(html);if(bytes>HTML_LIMIT)throw new BuildError([`html: ${bytes} UTF-8 bytes exceeds hard limit ${HTML_LIMIT}`],warnings);return {bytes,warnings:[...warnings,...(bytes>HTML_WARNING?[`html: ${bytes} UTF-8 bytes exceeds warning budget ${HTML_WARNING}`]:[])]};}
