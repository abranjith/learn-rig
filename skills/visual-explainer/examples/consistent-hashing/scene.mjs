// Maintained build-time hash-ring scene. Domain decisions live in model.mjs.
import {lib} from '../../lib/index.mjs';
import {clean,moduleMeta,scenarioData} from '../scene-support.mjs';
import {controls,initial,exploreRecords} from './model.mjs';
import {SPACE,DEG,TONE,nodes,keys,N,K,sortRing,ringOwner,modOwner,replicas,range,fmtRange,size,pct,owned,movedKeys,derive,ABC,ABCD,AC,S,guided} from './model.mjs';
function createScene(stage){
 const card=value=>stage.card(clean(value));
 const capture=spec=>({spec:clean(spec)});
// ---------- layouts
const LAY = {
  wide: { view: [-70, 0, 740, 600], cx: 300, cy: 300, R: 226, RK: 190, RW: 206, lane: 14, kr: 6.5, nr: 11, fs: { name: 15, tok: 12, tick: 11, c1: 28, c2: 16, c3: 18, kl: 12 } },
  narrow: { view: [-40, -6, 680, 604], cx: 300, cy: 300, R: 226, RK: 188, RW: 205, lane: 15, kr: 8.8, nr: 13, fs: { name: 27, tok: 21, tick: 19, c1: 44, c2: 25, c3: 28, kl: 21 } },
};
const polar = (L, r, a) => { const t = a * Math.PI / 180; return [L.cx + r * Math.sin(t), L.cy - r * Math.cos(t)]; };
const lanes = {}; { let prev = -99, lane = 0; for (const k of [...keys].sort((a, b) => a.token - b.token || a.n - b.n)) { lane = k.token - prev < 4 ? (lane + 1) % 3 : 0; prev = k.token; lanes[k.id] = lane; } }
function base(Lname) {
  const L = LAY[Lname], out = [{ type: 'arc', id: 'track', cx: L.cx, cy: L.cy, r: L.R, a0: 0, a1: 360, w: 18, style: 'track' }];
  for (let p = 0; p < SPACE; p += 8) {
    const major = p % 64 === 0, [x0, y0] = polar(L, L.R + 12, p * DEG), [x1, y1] = polar(L, L.R + (major ? 22 : 16), p * DEG);
    out.push({ type: 'line', id: `tick-${p}`, x1: x0, y1: y0, x2: x1, y2: y1, w: major ? 1.5 : 1, tone: 'muted' });
    if (major) { const [tx, ty] = polar(L, L.R + 33 + (Lname === 'narrow' ? 8 : 0), p * DEG); out.push({ type: 'text', id: `tl-${p}`, x: tx, y: ty + L.fs.tick / 3, text: String(p), size: L.fs.tick, anchor: 'middle', tone: 'muted', mono: true }); }
  }
  out.push({ type: 'arc', id: 'cw', cx: L.cx, cy: L.cy, r: L.R + 30, a0: 236 * DEG, a1: 249 * DEG, w: 1.5, tone: 'muted', head: 'arrow', headL: 9 });
  return out;
}

// ---------- state → frame
const hexNote = (tok, dg) => `first byte \`0x${dg.slice(0, 2)}\` = position **${tok}**`;
function keyCard(k, st, d) {
  const o = N(d.own[k.id]), n = st.ring.length, moved = st.base && d.baseOwn[k.id] !== o.id;
  const rule = d.mode === 'modulo' ? `${k.token} mod ${n} = **${k.token % n}** → [${st.ring.map(id => N(id).name).join(', ')}][${k.token % n}] = **${o.name}**`
    : `From **${k.token}** clockwise, the first token is **${o.token}**${o.token < k.token ? ' (after wrapping past 255)' : ''} → **${o.name}**`;
  let status = `stored on ${o.name}`;
  if (d.down[k.id] && !st.data) status = `**timeout**: ${o.name} is down`;
  else if (st.data) { const reps = replicas(k.token, st.data.ring, st.data.rf);
    status = !d.avail[k.id] ? `**miss**: the only copy was on ${N(reps[0]).name}` : reps[0] !== o.id ? `**hit**: served from the replica on ${o.name}` : `**hit** on ${o.name}`;
    if (st.data.rf > 1) status += ` (copies: ${reps.map(id => N(id).name).join(', ')})`; }
  return card({ title: k.id, tone: TONE[o.id], sub: 'a shopping-cart key',
    rows: [['Hash', `\`SHA-256("${k.id}")\`, ${hexNote(k.token, k.digest)}`], ['Owner', rule], ...(st.base ? [['Before', moved ? `**${N(d.baseOwn[k.id]).name}** → ${o.name} (moved)` : `${o.name} (unchanged)`]] : []),
      ['Value', `\`${k.value}\``], ['Status', status]],
    blocks: [{ type: 'hex', title: `SHA-256("${k.id}")`, hex: k.digest, hi: [0] }] });
}
function nodeCard(n, st, d) {
  const inRing = st.ring.includes(n.id), failed = d.failed.includes(n.id), arriving = (st.arriving || []).includes(n.id);
  const status = failed ? { text: 'down: still in clients\' map', tone: 'red' } : inRing ? { text: 'in the cluster', tone: 'green' } : arriving ? { text: 'joining: not serving yet', tone: 'violet' } : { text: 'not in the cluster', tone: 'grey' };
  const rows = [['Token', `\`SHA-256("${n.name}")\`, ${hexNote(n.token, n.digest)}. The hostname is not hashed.`]];
  if (inRing && d.mode === 'ring') { const r = range(n.id, st.ring), z = size(r); rows.push(['Owns', `**${fmtRange(r)}**: ${z} positions, ${(z / SPACE * 100).toFixed(1)}% of the ring`]); }
  if (inRing && d.mode === 'modulo') { const i = st.ring.indexOf(n.id); rows.push(['Owns', `every position where H mod ${st.ring.length} = **${i}**, scattered around the ring`]); }
  if (arriving) { const r = range(n.id, [...st.ring, n.id]); rows.push(['Will own', `**${fmtRange(r)}** (${size(r)} positions)`]); }
  const ks = inRing && st.keys ? keys.filter(k => d.own[k.id] === n.id) : [];
  return card({ title: n.name, tone: TONE[n.id], sub: `\`${n.host}\``, badge: status, rows,
    blocks: [{ type: 'hex', title: `SHA-256("${n.name}")`, hex: n.digest, hi: [0] },
      ...(st.keys && inRing ? [{ type: 'chips', title: `Keys (${ks.length})`, items: ks.map(k => ({ text: String(k.n), tone: TONE[n.id], sid: `key-${k.n}`, on: keyCard(k, st, d) })) }] : [])] });
}
function walk(L, k, ownerId, id, on) {
  const layout=L===LAY.narrow?'narrow':'wide',a0=(k.token+.5)*DEG;
  const [lx, ly] = polar(L, L.RK - 34 - (L === LAY.narrow ? 8 : 0), a0);
  const picture=lib.pictures.ring({prefix:'lookup',space:2560,nodes:[],walks:[{id,from:k.token*10+5,to:N(ownerId).token*10+5,tone:'ink',head:'arrow',...(on?{on,label:`Inspect ${k.id} clockwise lookup`}:{})}],layouts:{[layout]:{cx:L.cx,cy:L.cy,walkRadius:L.RW}}});
  return [{...picture.frame[layout].find(s=>s.id.includes('-walks-')),id:`walk-${id}`},
    { type: 'text', id: `kl-${id}`, x: lx, y: ly + L.fs.kl / 3, text: k.id, size: L.fs.kl, weight: 650, anchor: 'middle', mono: true, outline: true }];
}
function frame(Lname, st) {
  const L=LAY[Lname],d=derive(st),ringMode=d.mode==='ring',arriving=st.arriving||[];
  const cards={node:Object.fromEntries(nodes.map(n=>[n.id,nodeCard(n,st,d)]))};
  const state=n=>d.failed.includes(n.id)?'failed':st.ring.includes(n.id)?'in':arriving.includes(n.id)?'arriving':st.explore||(st.base||[]).includes(n.id)?'off':null;
  const arc=(id,ids,preview=false)=>{const sorted=sortRing(ids),i=sorted.findIndex(n=>n.id===id),prev=sorted[(i-1+sorted.length)%sorted.length].token;return {id:(preview?'preview-':'')+id,from:(prev*10+13)%2560,to:(N(id).token*10+7)%2560,full:ids.length===1,tone:d.failed.includes(id)?'grey':TONE[id],link:id,on:cards.node[id],title:N(id).name+': '+fmtRange(range(id,ids)),...(preview?{style:'dashed'}:{})};};
  const picture=lib.pictures.ring({prefix:'ring',space:2560,
    nodes:st.nodes?nodes.filter(n=>state(n)).map(n=>({id:n.id,token:n.token*10+5,tone:d.failed.includes(n.id)?'grey':TONE[n.id],style:['in','failed'].includes(state(n))?'solid':state(n)==='arriving'?'dashed':'ghost',link:n.id,on:cards.node[n.id],tab:true,label:n.name+', token '+n.token,legend:n.name+' · '+n.token,title:n.name+' · token '+n.token})):[],
    keys:st.keys?keys.map(k=>({id:k.id,token:k.token*10+5,lane:lanes[k.id],tone:d.down[k.id]&&!st.data?'grey':TONE[d.own[k.id]],style:st.data&&!d.avail[k.id]?'dashed':'solid',link:d.own[k.id],on:keyCard(k,st,d),title:k.id+' · hash '+k.token+' → '+N(d.own[k.id]).name})):[],
    arcs:st.nodes&&st.arcs&&ringMode?[...sortRing(st.ring).map(n=>arc(n.id,st.ring)),...arriving.map(id=>arc(id,[...st.ring,id],true))]:[],
    layouts:{[Lname]:{cx:L.cx,cy:L.cy,trackRadius:L.R,keyRadius:L.RK,walkRadius:L.RW,laneGap:L.lane,nodeSize:L.nr,keySize:L.kr}}});
  const ids=Object.fromEntries(['nodes','keys','arcs'].map(role=>[role,Object.keys(picture.positions[Lname][role])]));
  const out=picture.frame[Lname].filter(s=>!s.id.includes('-track-')).map(s=>{
    const role=s.id.split('-')[1],id=ids[role].shift();
    if(role==='keys'){const k=K(id),moved=st.base&&d.baseOwn[id]!==d.own[id],focus=st.focus===id;return {...s,id:'key-'+k.n,r:L.kr*(focus?1.4:1),halo:moved?TONE[d.baseOwn[id]]:undefined,reveal:st.nodes&&ringMode&&!focus?walk(L,k,d.own[id],'sel-'+k.n):undefined};}
    return {...s,id:role==='nodes'?'node-'+id:id.startsWith('preview-')?'pv-'+id.slice(8):'arc-'+id,...(role==='arcs'?{w:18}:{})};
  });
  if(st.nodes)for(const n of nodes.filter(n=>state(n))){
    const [x,y]=polar(L,L.R+50+(Lname==='narrow'?6:0),(n.token+.5)*DEG),sin=Math.sin((n.token+.5)*DEG*Math.PI/180),anchor=sin>.35?'start':sin<-.35?'end':'middle';
    out.push({type:'text',id:'nl-'+n.id,x,y:y-2,text:d.failed.includes(n.id)?n.name+' ✕':n.name,size:L.fs.name,weight:650,anchor,tone:state(n)==='in'?'ink':'muted'}, {type:'text',id:'nt-'+n.id,x,y:y+L.fs.tok+3,text:'token '+n.token,size:L.fs.tok,anchor,tone:'muted',mono:true});
  }
  if (st.focus && st.keys && st.nodes && ringMode) out.push(...walk(L, K(st.focus), d.own[st.focus], `f-${st.focus}`, keyCard(K(st.focus),st,d)));
  // centre readout
  const fk = st.focus && K(st.focus), c = [];
  if (fk) { const o = N(d.own[fk.id]), n = st.ring.length, miss = st.data && !d.avail[fk.id];
    c.push([fk.id, 'ink'], [d.mode === 'modulo' ? `${fk.token} mod ${n} = ${fk.token % n}` : `hash = ${fk.token}`, 'muted'], [`→ ${o.name}${ringMode ? ` @ ${o.token}` : ''}${miss ? ' · miss' : ''}`, TONE[o.id]]); }
  else if (!st.nodes) c.push(['0 – 255', 'ink'], ['positions on the ring', 'muted'], ['', 'ink']);
  else if (!st.keys) c.push([`${st.ring.length} servers`, 'ink'], [st.arcs ? 'each owns an arc' : 'token = hash(name)', 'muted'], ['', 'ink']);
  else c.push([ringMode ? `${keys.length} keys` : 'H mod N', 'ink'], [`${st.ring.length} servers${ringMode ? '' : ` · N = ${st.ring.length}`}`, 'muted'], [st.base ? `${d.moved.length} of ${keys.length} moved` : '', 'ink']);
  const fs = [L.fs.c1, L.fs.c2, L.fs.c3], dy = [-14, 18, 50].map(v => v * (Lname === 'narrow' ? 1.55 : 1));
  c.forEach(([text, tone], i) => out.push({ type: 'text', id: `c${i}`, x: L.cx, y: L.cy + dy[i], text, size: fs[i], weight: i === 1 ? 400 : 700, anchor: 'middle', tone, mono: i === 1 }));
  return out.map(s => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)));
}
function aside(st) {
  const d = derive(st), out = [];
  if (st.nodes && (st.arcs || d.mode === 'modulo')) {
    const cnt = {}; for (let p = 0; p < SPACE; p++) { const o = d.fn(p, st.ring); cnt[o] = (cnt[o] || 0) + 1; }
    const ids = d.mode === 'modulo' ? st.ring : sortRing(st.ring).map(n => n.id);
    out.push({ kind: 'bar', label: `Share of the ring${d.mode === 'modulo' ? ' (H mod N)' : ''}`, parts: ids.map(id => ({ value: cnt[id] || 0, tone: d.failed.includes(id) ? 'grey' : TONE[id], text: (cnt[id] || 0) / SPACE > .12 ? `${N(id).name} ${pct(cnt[id] || 0)}` : pct(cnt[id] || 0), title: `${N(id).name}: ${cnt[id] || 0} positions` })) });
  }
  if (!st.keys) return out;
  const row = (label, owners, bases) => {
    const mv = bases ? keys.filter(k => owners[k.id] !== bases[k.id]).length : null;
    return { kind: 'chips', label, right: mv === null ? undefined : `**${mv}** of ${keys.length} moved`, items: keys.map(k => {
      const o = owners[k.id], moved = bases && bases[k.id] !== o;
      return { sid: `key-${k.n}`, text: String(k.n), tone: d.down[k.id] && !st.data ? 'grey' : TONE[o], style: st.data && !d.avail[k.id] ? 'dashed' : bases && !moved ? 'faded' : 'solid',
        halo: moved ? TONE[bases[k.id]] : undefined, on: keyCard(k, st, d), title: `${k.id}: ${N(o).name}${moved ? `, moved from ${N(bases[k.id]).name}` : ''}` }; }).map(it => Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined))) };
  };
  if (st.strip === 'compare') {
    const rOwn = {}, rBase = {}; for (const k of keys) { rOwn[k.id] = ringOwner(k.token, st.ring); rBase[k.id] = ringOwner(k.token, st.base); }
    out.push(row(`Hash ring: ${st.base.length} → ${st.ring.length} servers`, rOwn, rBase), row(`H mod N: ${st.base.length} → ${st.ring.length} servers`, d.own, d.baseOwn));
  } else out.push(row(st.base ? 'Keys (faded = stayed put)' : 'Keys by owner', d.own, st.base ? d.baseOwn : null));
  const notes = [st.base && 'Outlined = moved; outline color = previous server.', st.data && 'Dashed = the owner has no copy.'].filter(Boolean);
  if (notes.length) out.push({ kind: 'note', text: notes.join(' ') });
  return out;
}

// ---------- scenarios (captions computed from the same model)
return capture({
  meta: { title: 'Consistent hashing', subtitle: 'Which server stores a key, and what moves when servers come and go?', stageLabel: 'Hash ring', aside: 'right', hint: 'Click any server, arc or key to see its hash and owner.' },
  terms: [
    { id: 'ring', name: 'Hash ring', def: `The hash's output range drawn as a circle. Here ${SPACE} positions, 0–${SPACE - 1}; ${SPACE - 1} is followed by 0.` },
    { id: 'hash', name: 'Hash', def: 'A function that turns text into a repeatable number. Here: the first byte of SHA-256, so 0–255.' },
    { id: 'token', name: 'Token', def: `A server's position on the ring: the hash of its name. node-d → ${N('d').token}.` },
    { id: 'arc', name: 'Arc (token range)', def: 'The positions a server owns: from just after the previous token up to and including its own.' },
    { id: 'clockwise', name: 'Clockwise owner', def: `A key belongs to the first server token at or after the key's position, wrapping from ${SPACE - 1} to 0.` },
    { id: 'modulo', name: 'H mod N', def: 'The naive alternative: server = list[H mod N]. Changing N changes the answer for most keys.' },
    { id: 'replica', name: 'Replica', def: 'An extra copy of a value on another server. Placement says who owns a key; replicas decide whether it survives a failure.' },
  ],
  about: {
    audience: 'Developers new to distributed systems. You only need to know what a key is.',
    misconception: 'Adding or removing a server reshuffles every key, and consistent hashing keeps data safe. It does neither: only one slice of keys moves, and placement is not replication.',
    assumptions: [`A teaching ring of ${SPACE} positions; H = first byte of SHA-256 over UTF-8. Real systems use 64-bit or larger hashes.`, 'One token per server. Dynamo and Cassandra give each server many tokens (virtual nodes).', 'All clients share one membership view and switch together. Failure detection and data streaming are out of scope.', 'A key exactly at a token belongs to that server. The chosen inputs have no token collisions.'],
    sources: [{ title: 'Karger et al., Consistent Hashing and Random Trees (1997)', url: 'https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf' }, { title: 'DeCandia et al., Dynamo (SOSP 2007), §4.2–4.3', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf' }, { title: 'Apache Cassandra: Dynamo architecture', url: 'https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html' }],
  },
  layouts: { wide: { view: LAY.wide.view, base: base('wide') }, narrow: { view: LAY.narrow.view, base: base('narrow'), below: 880 } },
  scenarios: [
    ...guided.map(g => ({ id: g.id, label: g.label, question: g.question, steps: g.steps.map(s => ({ caption: s.caption, why: s.why, link: s.link, frame: { wide: frame('wide', s.st), narrow: frame('narrow', s.st) }, aside: aside(s.st) })) })),
    {id:'explore',label:'Explore',question:'Change membership and compare placement rules.',explore:{controls,initial,states:Object.fromEntries(Object.entries(exploreRecords()).map(([key,st])=>[key,scenarioData({steps:[{
      id:key,caption:`${st.ring.map(id=>N(id).name).join(', ')} · ${st.mode}: ${derive(st).moved.length} of 24 keys moved.`,
      why:'Movement compares the same rule against the initial node-a, node-b, node-c membership.',
      frame:{wide:frame('wide',st),narrow:frame('narrow',st)},aside:aside(st),
    }]}).steps[0]]))}},
  ],
});
}
const preview=createScene({card:()=>''}).spec;
export const meta=moduleMeta('consistent-hashing',preview);
const cache=new WeakMap();
function fixture(stage){if(!cache.has(stage))cache.set(stage,createScene(stage));return cache.get(stage);}
export function base({layout,stage}){return fixture(stage).spec.layouts[layout].base??[];}
export default function build({scenario,stage}){return scenarioData(fixture(stage).spec.scenarios.find(s=>s.id===scenario));}
