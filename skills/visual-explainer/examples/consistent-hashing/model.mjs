import {createHash} from 'node:crypto';
import {explore} from '../../stage/explore.mjs';
const SPACE = 256, DEG = 360 / SPACE;
const sha = t => createHash('sha256').update(t, 'utf8').digest();
const assert = (ok, msg) => { if (!ok) throw new Error(`Claim no longer true: ${msg}`); };
const TONE = { a: 'blue', b: 'amber', c: 'teal', d: 'violet' };
const nodes = ['a', 'b', 'c', 'd'].map(id => { const name = `node-${id}`, dg = sha(name); return { id, name, host: `${name}.example.com`, token: dg[0], digest: dg.toString('hex') }; });
const keys = Array.from({ length: 24 }, (_, i) => { const id = `cart:${i + 1}`, dg = sha(id); return { id, n: i + 1, token: dg[0], digest: dg.toString('hex'), value: JSON.stringify({ items: (i % 5) + 1, version: 1 }) }; });
const N = id => nodes.find(n => n.id === id), K = id => keys.find(k => k.id === id);
/** Membership is always a nonempty, duplicate-free subset in registration order. */
export function membership(ids){
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!nodes.some(n=>n.id===id)))throw Error('consistent-hashing.membership: nonempty distinct node IDs required');
  return nodes.filter(n=>ids.includes(n.id)).map(n=>n.id);
}
const sortRing = ids => membership(ids).map(N).sort((x, y) => x.token - y.token);
const ringOwner = (p, ids) => { const s = sortRing(ids); return (s.find(n => n.token >= p) ?? s[0]).id; };
const modOwner = (p, ids) => membership(ids)[p % ids.length];
const replicas = (p, ids, rf) => { const s = sortRing(ids); let i = s.findIndex(n => n.token >= p); if (i < 0) i = 0; return Array.from({ length: Math.min(rf, s.length) }, (_, j) => s[(i + j) % s.length].id); };
const range = (id, ids) => { const s = sortRing(ids), i = s.findIndex(n => n.id === id); const prev = s[(i - 1 + s.length) % s.length].token, tok = s[i].token, start = (prev + 1) % SPACE;
  return s.length === 1 ? [[0, SPACE - 1]] : start <= tok ? [[start, tok]] : [[start, SPACE - 1], [0, tok]]; };
const fmtRange = r => r.map(([a, b]) => `${a}–${b}`).join(', ');
const size = r => r.reduce((n, [a, b]) => n + b - a + 1, 0);
const pct = n => `${Math.round(n / SPACE * 100)}%`;
const owned = (id, ids) => keys.filter(k => ringOwner(k.token, ids) === id);
const movedKeys = (from, to, fn) => keys.filter(k => fn(k.token, from) !== fn(k.token, to));

const derive = st => {
  const mode = st.mode || 'ring', fn = mode === 'modulo' ? modOwner : ringOwner, failed = st.failed || [];
  const own = {}, baseOwn = {}, avail = {}, down = {};
  for (const k of keys) {
    own[k.id] = fn(k.token, st.ring); if (st.base) baseOwn[k.id] = fn(k.token, st.base); down[k.id] = failed.includes(own[k.id]);
    if (st.data) avail[k.id] = replicas(k.token, st.data.ring, st.data.rf).includes(own[k.id]) && !down[k.id];
  }
  return { mode, fn, own, baseOwn, avail, down, failed, moved: st.base ? keys.filter(k => own[k.id] !== baseOwn[k.id]) : [] };
};
const ABC = ['a', 'b', 'c'], ABCD = ['a', 'b', 'c', 'd'], AC = ['a', 'c'];
const S = o => ({ ring: ABC, nodes: true, arcs: true, keys: true, ...o });
const k7 = K('cart:7'), o7 = N(ringOwner(k7.token, ABC)), k2 = K('cart:2'), o2 = N(ringOwner(k2.token, ABC)), k11 = K('cart:11'), k3 = K('cart:3');
assert(k2.token > Math.max(...ABC.map(id => N(id).token)), 'cart:2 wraps');
const shares = sortRing(ABC).map(n => ({ n, pos: size(range(n.id, ABC)), keys: owned(n.id, ABC).length })).sort((x, y) => y.pos - x.pos);
const big = shares[0], small = shares.at(-1);
const joinMoved = movedKeys(ABC, ABCD, ringOwner), modMoved = movedKeys(ABC, ABCD, modOwner), bKeys = owned('b', ABC);
assert(joinMoved.every(k => ringOwner(k.token, ABC) === 'c') && joinMoved.includes(k11) && bKeys.includes(k3), 'scenario claims');
const survive = rf => bKeys.filter(k => replicas(k.token, ABC, rf).includes(ringOwner(k.token, AC))).length;
const guided = [
  { id: 'lookup', label: 'Find a server', question: 'Which server stores a key?', steps: [
    { caption: 'A [[ring|hash ring]] is the numbers **0–255** bent into a circle. After 255 comes 0.', st: S({ nodes: false, arcs: false, keys: false }) },
    { caption: `Each server's name is [[hash|hashed]] to a spot on the ring: its [[token]]. ${sortRing(ABC).map(n => `${n.name} → **${n.token}**`).join(', ')}.`, st: S({ arcs: false, keys: false }) },
    { caption: `Each server owns the [[arc]] that ends at its token. node-b owns **${fmtRange(range('b', ABC))}**; node-c's arc wraps: **${fmtRange(range('c', ABC))}**.`, why: 'Every client with the same server list draws the same map. No lookup service needed.', st: S({ keys: false }) },
    { caption: `Keys are hashed the same way. These **${keys.length}** cart keys land on the ring, colored by the arc they fall in.`, st: S({}) },
    { caption: `Find **${k7.id}**: its hash is **${k7.token}**. Walk [[clockwise]] to the first token: **${o7.name} @ ${o7.token}**.`, st: S({ focus: k7.id }) },
    { caption: `**${k2.id}** hashes to **${k2.token}**. No token after it, so the walk wraps past 255 and stops at **${o2.name} @ ${o2.token}**.`, why: 'Wraparound is what makes it a ring: every position has a next server.', st: S({ focus: k2.id }) },
    { caption: `Arc length is load: ${big.n.name} owns **${pct(big.pos)}** of the ring, ${small.n.name} only **${pct(small.pos)}** (${small.keys} of ${keys.length} keys).`, why: 'One token per server is lumpy. Real systems give each server many tokens (virtual nodes).', st: S({}), link: small.n.id },
  ] },
  { id: 'join', label: 'Add a server', question: 'When node-d joins, which keys move?', steps: [
    { caption: `Start: **3** servers, **${keys.length}** keys. node-d is about to join.`, st: S({}) },
    { caption: `node-d hashes to **${N('d').token}**, inside node-c's arc (**${fmtRange(range('c', ABC))}**).`, st: S({ arriving: ['d'] }) },
    { caption: `node-d takes **${fmtRange(range('d', ABCD))}** from node-c. Only keys in that slice change owner: **${joinMoved.length} of ${keys.length}**.`, why: 'node-a and node-b don\'t notice the join at all.', st: S({ ring: ABCD, base: ABC }) },
    { caption: `**${k11.id}** (hash **${k11.token}**) now stops at node-d. node-c must copy these ${joinMoved.length} values over before clients switch.`, st: S({ ring: ABCD, base: ABC, focus: k11.id }) },
    { caption: `Compare naive [[modulo|H mod N]]: going from 3 to 4 servers moves **${modMoved.length} of ${keys.length}** keys.`, why: 'With modulo, every key\'s server depends on N. On a ring, only the new server\'s slice changes hands.', st: S({ ring: ABCD, base: ABC, mode: 'modulo', strip: 'compare' }) },
  ] },
  { id: 'failure', label: 'Lose a server', question: 'If node-b dies, where does its data go?', steps: [
    { caption: `Start: **3** servers. node-b holds **${bKeys.length}** keys (cart:${bKeys.map(k => k.n).join(', ')}), each stored only on its owner.`, st: S({}), link: 'b' },
    { caption: `node-b stops responding. Requests for its ${bKeys.length} keys time out.`, st: S({ failed: ['b'] }), link: 'b' },
    { caption: `Clients drop node-b. Its arc **${fmtRange(range('b', ABC))}** joins the next server clockwise: node-c now owns **${fmtRange(range('c', AC))}**.`, st: S({ ring: AC, base: ABC, data: { ring: ABC, rf: 1 } }) },
    { caption: `GET **${k3.id}** now goes to node-c and misses. The route moved; the data didn't.`, why: 'Consistent hashing decides where a key lives. Keeping it alive is replication\'s job.', st: S({ ring: AC, base: ABC, data: { ring: ABC, rf: 1 }, focus: k3.id }) },
    { caption: `What if every value also had a [[replica]] on the next server clockwise? node-c already holds node-b's keys: **${survive(2)} of ${bKeys.length}** survive.`, st: S({ ring: AC, base: ABC, data: { ring: ABC, rf: 2 } }) },
  ] },
];

assert(new Set(nodes.map(n=>n.token)).size===nodes.length, 'distinct node tokens');
export {SPACE,DEG,TONE,nodes,keys,N,K,sortRing,ringOwner,modOwner,replicas,range,fmtRange,size,pct,owned,movedKeys,derive,ABC,ABCD,AC,S,guided};
export const technicalProjection=()=>JSON.parse(JSON.stringify({nodes,keys,guided:guided.map(g=>({id:g.id,states:g.steps.map(s=>({state:s.st,derived:derive(s.st)}))}))}));

export const controls=[
 {id:'servers',label:'Servers',kind:'multi',min:1,options:nodes.map(n=>({value:n.id,label:n.name}))},
 {id:'mode',label:'Placement',kind:'single',options:[{value:'ring',label:'Hash ring'},{value:'modulo',label:'H mod N'}]},
];
export const initial={servers:['a','b','c'],mode:'ring'};
export function exploreRecords(){
 const states={};
 for(let mask=1;mask<16;mask++)for(const mode of ['ring','modulo']){
  const servers=nodes.filter((_,i)=>mask&(1<<i)).map(n=>n.id);
  states[explore.key(controls,{servers,mode})]=S({ring:servers,base:ABC,mode,explore:true});
 }
 return states;
}
