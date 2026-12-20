// Maintained credential-possession scene; exact wire data comes from model.mjs.
import { createHash } from 'node:crypto';
import { lib } from '../../lib/index.mjs';
import origBuild, { meta as origMeta } from './model.mjs';
import {controls,initial,exploreRecords} from './model.mjs';
import {replay} from '../network-support.mjs';
import {clean,moduleMeta,scenarioData,viewBlocks} from '../scene-support.mjs';
function createScene(stage){
 const card=value=>stage.card(clean(value));
 const capture=spec=>({spec:clean(spec)});
// OAuth 2.0 Authorization Code + PKCE on the stage engine.
// Picture: who holds which credential at each moment. Messages carry credentials between
// parties' pockets. Real HTTP bytes and tables come from the existing visual-explainer scene.

const SCOPE = 'calendar.events.read', EXPIRES = 900, CLIENT_ID = 'meetplan-web';
const sha256 = t => createHash('sha256').update(t, 'ascii').digest('base64url');
const credential = (n, seed) => Buffer.from(lib.bytes.prng(n, seed)).toString('base64url');
const verifier = credential(32, 7636), challenge = sha256(verifier), state = credential(24, 6749), code = credential(24, 41);
const accessToken = credential(32, 6750), wrongVerifier = credential(32, 9700), session = credential(24, 21);
const assert = (ok, msg) => { if (!ok) throw new Error(`Claim no longer true: ${msg}`); };

// Reuse the original scene's computed messages, and check our values against it.
const ORIG = Object.fromEntries(['approved', 'denied', 'intercepted'].map(s => [s, replay(origBuild({ scenario: s, lib }))]));
const ev = (s, id) => ORIG[s].events.find(e => e.id === id) ?? assert(false, `event ${s}/${id}`);
const prepRows = Object.fromEntries(ev('approved', 'prepare').tables[0].rows);
assert(prepRows.state === state && prepRows['code_verifier (private)'] === verifier && prepRows['code_challenge (S256)'] === challenge, 'credentials match original scene');
const events = ev('approved', 'calendar-response').tables[0].rows.map(r => r[0]);
const eventsBytes = ev('approved', 'calendar-response').views[0].root.children.find(c => c.name === 'Body').len;
const calcGood = sha256(verifier), calcBad = sha256(wrongVerifier);
assert(calcGood === challenge && calcBad !== challenge, 'S256 outcomes');

const ACTOR = {
  app: { name: 'MeetPlan', lines: ['MeetPlan'], role: 'OAuth client', roleShort: 'the app', host: 'planner.example.com', note: 'A browser app with no client secret. It never receives your password or the Accounts cookie.' },
  browser: { name: 'You + browser', lines: ['You +', 'browser'], role: 'Resource owner', roleShort: 'you decide', host: 'your device', note: 'You type your password only on accounts.example.com. The browser carries URLs between sites.' },
  auth: { name: 'Example Accounts', lines: ['Example', 'Accounts'], role: 'Authorization server', roleShort: 'gives permission', host: 'accounts.example.com', note: 'Checks your sign-in, asks your permission, and issues codes and tokens.' },
  api: { name: 'Calendar API', lines: ['Calendar', 'API'], role: 'Resource server', roleShort: 'holds events', host: 'calendar.example.com', note: 'Stores your events and only answers requests carrying a valid token.' },
  attacker: { name: 'Code thief', lines: ['Code', 'thief'], role: 'Attacker', roleShort: 'attacker', host: 'anywhere', note: 'Has a copy of the callback URL, but not MeetPlan\'s memory.' },
};
const SHORT = { app: 'MeetPlan', browser: 'Browser', auth: 'Accounts', api: 'API', attacker: 'Thief' };

const ITEM = {
  password: { label: 'your password', value: 'typed only at Accounts', tone: 'grey', style: 'outline', link: 'password', def: 'Your Example Accounts password. You only ever type it on accounts.example.com.', how: 'Not part of any OAuth message.' },
  session: { label: 'Accounts cookie', value: `provider_session=${session}`, tone: 'grey', style: 'soft', link: 'session', def: 'Your existing sign-in at Example Accounts. The browser sends it only to accounts.example.com.', how: 'Set when you signed in earlier (illustrative).' },
  verifier: { label: 'verifier', value: verifier, tone: 'violet', style: 'solid', tag: 'private', link: 'verifier', term: 'verifier', how: `32 random bytes, base64url: ${verifier.length} characters.` },
  challenge: { label: 'challenge', value: challenge, tone: 'violet', style: 'soft', link: 'challenge', term: 'challenge', how: '`BASE64URL(SHA256(verifier))`, method S256.' },
  state: { label: 'state', value: state, tone: 'blue', style: 'soft', link: 'state', term: 'state', how: `24 random bytes, base64url: ${state.length} characters.` },
  stateRet: { label: 'state (returned)', value: state, tone: 'blue', style: 'outline', link: 'state', term: 'state', how: 'Echoed back by Accounts in the redirect.' },
  consent: { label: 'permission screen', value: 'Allow MeetPlan to read?', tone: 'blue', style: 'outline', link: 'consent', def: 'The page Accounts shows you, on its own domain. MeetPlan cannot see or fake your answer.', how: 'HTML served by accounts.example.com.' },
  grant: { label: 'grant', value: SCOPE, tone: 'green', style: 'soft', link: 'grant', term: 'scope', how: 'Recorded by Accounts when you click Allow.' },
  declined: { label: 'declined', value: 'no grant', tone: 'amber', style: 'soft', link: 'grant', def: 'Your refusal, recorded by Accounts. No code or token can follow.', how: 'Recorded when you click Decline.' },
  code: { label: 'code', value: code, tone: 'blue', style: 'solid', link: 'code', term: 'code', how: 'Issued by Accounts after approval; bound to client_id, callback and challenge.' },
  codeStolen: { label: 'code (copied)', value: code, tone: 'red', style: 'soft', link: 'code', term: 'code', how: 'Assumed copied from the callback URL, e.g. from logs or history.' },
  error: { label: 'error', value: 'access_denied', tone: 'amber', style: 'solid', link: 'error', def: 'The OAuth answer "no". The redirect still returns state so MeetPlan can match it.', how: 'Sent by Accounts in the redirect instead of a code.' },
  fake: { label: 'guessed verifier', value: wrongVerifier, tone: 'red', style: 'outline', link: 'fake', def: 'The thief\'s guess. Without MeetPlan\'s real verifier, its hash cannot match the challenge.', how: 'Any 43-character value the thief chooses.' },
  token: { label: 'access token', value: `Bearer ${accessToken}`, chip: `Bearer · ${EXPIRES / 60} min · read`, tone: 'green', style: 'solid', link: 'token', term: 'token', how: `Issued after the S256 check. expires_in ${EXPIRES} s, scope ${SCOPE}.` },
  events: { label: `${events.length} events`, value: events.join(', '), tone: 'green', style: 'soft', link: 'events', def: 'Your protected calendar data, stored by the Calendar API.', how: `Returned as ${eventsBytes} bytes of JSON, only to a request with a valid token.` },
  invalid: { label: 'invalid_grant', value: 'no token', tone: 'red', style: 'solid', link: 'invalid', def: 'The token endpoint\'s rejection. No access token is issued.', how: 'Returned because S256(guess) differs from the challenge.' },
};
const ORDER = Object.keys(ITEM);

const terms = [
  { id: 'scope', name: 'Scope', def: `A named permission. Here \`${SCOPE}\`: read events, not edit them.` },
  { id: 'state', name: 'State', def: 'A random value MeetPlan saves before leaving and checks when the browser returns, so it only accepts replies to its own attempt.' },
  { id: 'verifier', name: 'PKCE verifier', def: 'A private random string MeetPlan keeps until the token request. It proves the code is redeemed by whoever started the attempt.' },
  { id: 'challenge', name: 'PKCE challenge', def: 'SHA-256 of the verifier, sent in the first URL. Safe to expose: you cannot work backwards to the verifier.' },
  { id: 'code', name: 'Authorization code', def: 'A short-lived, single-use ticket from Accounts. It can only be exchanged for a token, never used to read data.' },
  { id: 'token', name: 'Access token', def: 'The credential the Calendar API accepts. "Bearer" means whoever holds it can use it, within its scope and lifetime.' },
  { id: 'client', name: 'client_id', def: `MeetPlan's public registration name, \`${CLIENT_ID}\`. It identifies the app; it is not a secret.` },
];

// ---------- flows: who holds what, step by step
const common = [
  { ev: 'prepare', self: 'app', add: { app: ['verifier', 'challenge', 'state'] }, badge: { text: 'new attempt', value: 'challenge = S256(verifier)' },
    caption: 'MeetPlan wants to read your calendar. It makes a private [[verifier]], its public [[challenge]] (a SHA-256 hash), and a random [[state]].' },
  { ev: 'navigate', from: 'app', to: 'browser', carry: ['challenge', 'state'], drop: { app: ['challenge'] }, label: 'open /authorize URL', sub: 'browser navigation, not HTTP', dashed: true,
    caption: 'MeetPlan sends your browser to Example Accounts. The URL carries the challenge and state. The verifier stays behind.', link: 'verifier' },
  { ev: 'authorize', from: 'browser', to: 'auth', carry: ['challenge', 'state'], drop: { browser: ['challenge', 'state'] }, label: 'GET /authorize', sub: 'response_type=code · S256',
    caption: `GET /authorize: Accounts recognizes [[client|${CLIENT_ID}]] and its registered callback, and keeps the challenge for later.` },
  { ev: 'consent-page', from: 'auth', to: 'browser', carry: ['consent'], label: '200 OK: permission screen', sub: 'on accounts.example.com',
    caption: 'Accounts asks you, on its own site, whether MeetPlan may **read** your calendar. MeetPlan never sees this page or your password.' },
];
const approvedTail = [
  { ev: 'redirect', from: 'auth', to: 'browser', add: { auth: ['code'] }, carry: ['code', 'state'], drop: { auth: ['state'] }, label: '302 Found: code + state', sub: 'Location: …/oauth/callback',
    caption: 'Accounts redirects your browser back with a [[code]], not a token. The code is a one-time ticket tied to the challenge.', why: 'A code alone can\'t read anything. It must be exchanged, with proof.' },
  { ev: 'callback', from: 'browser', to: 'app', carry: ['code', ['state', 'stateRet']], drop: { browser: ['code', 'state'] }, label: 'deliver callback URL', sub: 'same-browser navigation', dashed: true,
    caption: 'The browser hands the code and the returned state to MeetPlan at its registered callback URL.' },
  { ev: 'check-state', self: 'app', drop: { app: ['state', 'stateRet'] }, gone: { state: 'checked and consumed', stateRet: 'checked and consumed' }, badge: { text: 'state matches ✓', value: `${state.slice(0, 14)}…` }, link: 'state',
    caption: 'MeetPlan compares the returned state with the one it saved. They match, so this reply belongs to its own attempt.' },
];
const exchange = [
  { ev: 'token-request', from: 'app', to: 'auth', carry: ['code', 'verifier'], drop: { app: ['code'] }, label: 'POST /token', sub: 'code + original verifier', link: 'verifier',
    caption: 'POST /token: MeetPlan sends the code **with the verifier**. This is the verifier\'s first trip, and it goes straight to Accounts.', why: 'MeetPlan is a browser app with no client secret. The verifier is its proof.' },
  { ev: 'pkce-check', self: 'auth', drop: { auth: ['code', 'verifier', 'challenge'] }, gone: { code: 'used up (single use)', verifier: 'checked, then discarded', challenge: 'matched, then discarded' }, badge: { text: 'S256(verifier) = challenge ✓', value: `${calcGood.slice(0, 18)}…` },
    caption: `Accounts hashes the verifier: \`${calcGood.slice(0, 12)}…\` matches the stored challenge. The code is now used up.`, why: 'Anyone can copy a code from a URL. Only MeetPlan has the verifier.' },
  { ev: 'token-response', from: 'auth', to: 'app', carry: ['token'], drop: { app: ['verifier'] }, gone: { verifier: 'discarded after the exchange' }, label: '200 OK: access_token', sub: `Bearer · ${EXPIRES} s · read-only`, tone: 'green',
    caption: `200 OK: MeetPlan receives an [[token|access token]]: Bearer, ${EXPIRES / 60} minutes, [[scope|read-only]]. It throws the verifier away.` },
  { ev: 'calendar-request', from: 'app', to: 'api', carry: ['token'], label: 'GET /v1/me/events', sub: 'Authorization: Bearer …', link: 'token',
    caption: 'MeetPlan calls the Calendar API with `Authorization: Bearer …`. Only the token travels: no code, no password.' },
  { ev: 'calendar-response', from: 'api', to: 'app', carry: ['events'], drop: { api: ['token'] }, gone: { token: 'checked by the API' }, label: `200 OK: ${events.length} events`, sub: `${eventsBytes} B JSON`, tone: 'green',
    caption: `The API checks the token's scope and returns **${events.length} events** (${eventsBytes} bytes of JSON).` },
  { ev: 'outcome', self: 'app', badge: { text: 'never held: your password', value: 'only token + events', tone: 'green' }, link: 'password',
    caption: 'MeetPlan can now plan around your events. Look at its column: it never held your password.', why: 'Permission, code exchange and API access are three separate gates.' },
];
const FLOWS = {
  approved: { label: 'Allow access', question: 'How can MeetPlan read your calendar without your password?', holders: ['app', 'browser', 'auth', 'api'], steps: [...common,
    { ev: 'consent-choice', from: 'browser', to: 'auth', carry: [['consent', 'grant']], drop: { browser: ['consent'] }, label: 'POST /consent: allow', sub: 'your choice, at Accounts',
      caption: `You click **Allow**. Accounts records a grant for \`${SCOPE}\` only: no editing, no other data.` },
    ...approvedTail, ...exchange] },
  denied: { label: 'What if I decline?', question: 'Does clicking Connect give MeetPlan access before you approve?', holders: ['app', 'browser', 'auth', 'api'], steps: [...common,
    { ev: 'consent-choice', from: 'browser', to: 'auth', carry: [['consent', 'declined']], drop: { browser: ['consent'] }, label: 'POST /consent: decline', sub: 'your choice, at Accounts', tone: 'amber',
      caption: 'You click **Decline**. Accounts records no grant for this attempt.' },
    { ev: 'redirect', from: 'auth', to: 'browser', carry: ['error', 'state'], drop: { auth: ['state', 'challenge'] }, gone: { challenge: 'attempt over' }, label: '302 Found: access_denied', sub: 'error + state, no code', tone: 'amber',
      caption: 'Accounts redirects back with `error=access_denied` and the original state. No code was issued.', why: 'The redirect succeeded as HTTP; the OAuth answer is still "no".' },
    { ev: 'callback', from: 'browser', to: 'app', carry: ['error', ['state', 'stateRet']], drop: { browser: ['error', 'state'] }, label: 'deliver callback URL', sub: 'same-browser navigation', dashed: true, tone: 'amber',
      caption: 'The browser delivers the error and the returned state to MeetPlan.' },
    { ev: 'check-state', self: 'app', drop: { app: ['state', 'stateRet', 'verifier', 'error'] }, gone: { state: 'consumed', stateRet: 'consumed', verifier: 'discarded unused', error: 'handled' }, badge: { text: 'state matches · stop', value: 'verifier discarded', tone: 'amber' },
      caption: 'The state matches, so MeetPlan trusts the error, throws away its verifier and stops.' },
    { ev: 'outcome', self: 'app', badge: { text: 'no code, no token', value: 'calendar stays disconnected', tone: 'amber' },
      caption: 'No code, no token, no calendar data. MeetPlan can offer to connect again later.' }] },
  intercepted: { label: 'What if the code leaks?', question: 'Can someone with a copied code get a token?', holders: ['app', 'browser', 'attacker', 'auth', 'api'], steps: [...common,
    { ev: 'consent-choice', from: 'browser', to: 'auth', carry: [['consent', 'grant']], drop: { browser: ['consent'] }, label: 'POST /consent: allow', sub: 'your choice, at Accounts',
      caption: `You click **Allow**. Accounts records a grant for \`${SCOPE}\`.` },
    ...approvedTail,
    { ev: 'code-leak', from: 'browser', to: 'attacker', carry: [['code', 'codeStolen']], label: 'copied callback URL', sub: 'assumed leak, not broken HTTPS', dashed: true, tone: 'red',
      caption: 'Suppose someone copied the callback URL. They now hold the **code**, but not the verifier.', why: 'This is an assumed leak, e.g. from logs or history. HTTPS is not broken.' },
    { ev: 'token-request', from: 'attacker', to: 'auth', add: { attacker: ['fake'] }, carry: [['codeStolen', 'code'], 'fake'], label: 'POST /token', sub: 'stolen code + guessed verifier', tone: 'red',
      caption: 'The thief sends POST /token with the stolen code and a **guessed** verifier.' },
    { ev: 'pkce-check', self: 'auth', drop: { auth: ['fake'] }, gone: { fake: 'rejected' }, badge: { text: 'S256(guess) ≠ challenge ✗', value: `${calcBad.slice(0, 18)}…`, tone: 'red' },
      caption: `Accounts hashes the guess: \`${calcBad.slice(0, 12)}…\` does not match the stored challenge. Rejected.` },
    { ev: 'token-response', from: 'auth', to: 'attacker', carry: ['invalid'], label: '400 Bad Request: invalid_grant', sub: 'no token returned', tone: 'red',
      caption: '400 Bad Request: `invalid_grant`. The thief gets no token.', why: 'PKCE protects the code exchange. A stolen access token would be a different problem.' },
    { ev: 'outcome', self: 'attacker', badge: { text: 'blocked: no token', value: 'the verifier never left MeetPlan', tone: 'red' }, link: 'verifier',
      caption: 'A stolen code was not enough. The verifier never left MeetPlan.' }] },
};

// ---------- simulate holdings
function simulate(sid, flow) {
  const H = Object.fromEntries(flow.holders.map(h => [h, []]));
  H.browser.push('password', 'session'); H.api.push('events');
  const sort = list => [...new Set(list)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const log = [];
  return flow.steps.map((sp, i) => {
    const prev = Object.fromEntries(Object.entries(H).map(([h, l]) => [h, [...l]]));
    const arrivals = [], copies = [];
    for (const [h, items] of Object.entries(sp.add ?? {})) for (const it of items) { if (!H[h].includes(it)) { H[h].push(it); arrivals.push({ h, it, created: true }); log.push({ i, it, text: `made at ${ACTOR[h].name}` }); } }
    for (const c of sp.carry ?? []) {
      const [src, dst] = Array.isArray(c) ? c : [c, c];
      if (H[sp.to].includes(dst)) copies.push({ src, dst }); else { H[sp.to].push(dst); arrivals.push({ h: sp.to, it: dst, src }); }
      log.push({ i, it: dst, text: `${SHORT[sp.from]} → ${SHORT[sp.to]} in ${sp.label}` });
      if (src !== dst) log.push({ i, it: src, text: `${SHORT[sp.from]} → ${SHORT[sp.to]} as ${ITEM[dst].label}` });
    }
    for (const [h, items] of Object.entries(sp.drop ?? {})) for (const it of items) {
      assert(H[h].includes(it), `${sid} step ${i + 1}: ${h} does not hold ${it}`);
      H[h] = H[h].filter(x => x !== it);
      if (sp.gone?.[it]) log.push({ i, it, text: `${sp.gone[it]} at ${ACTOR[h].name}` });
    }
    for (const h of flow.holders) { H[h] = sort(H[h]); assert(H[h].length <= 4, `${sid} step ${i + 1}: ${h} holds ${H[h].length} items`); }
    return { ...sp, i, prev, hold: Object.fromEntries(Object.entries(H).map(([h, l]) => [h, [...l]])), arrivals, copies, log: log.filter(e => e.i <= i) };
  });
}

// ---------- geometry per layout
const trunc = (s, n) => s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s;
function geometry(L, holders) {
  const narrow=L==='narrow', width=narrow?400:1000;
  const picture=lib.pictures.pockets({prefix:'oauth',holders:holders.map(id=>({id,text:ACTOR[id].name})),items:holders.flatMap(holder=>Array.from({length:4},(_,k)=>({id:holder+':'+k,holder,text:'slot'}))),layouts:{wide:{width:1000,itemHeight:46,gap:8},narrow:{width:400,itemHeight:44,gap:8}}});
  const pos=picture.positions[L],bottom=picture.views[L][3],cw=pos.items[holders[0]+':0'].w;
  const cx=h=>pos.holders[h].origin.x,cy=h=>pos.holders[h].origin.y;
  const footer=(id,text,value,on,tone)=>({type:'chip',id,x:16,y:bottom+8,w:width-32,h:64,text,value:trunc(value,52),size:15,vsize:11,tone,style:'soft',on,tab:true,label:text});
  return {
    chip:(h,k)=>pos.items[h+':'+k],size:15,vsize:11.5,chars:Math.floor((cw-20)/6.9),
    origin:h=>({x:cx(h)-cw/2,y:cy(h)-22,w:cw,h:44}),
    header:(h,tone,on)=>[
      {...picture.frame[L].find(s=>s.type==='rect'&&s.x===pos.holders[h].box.x&&s.y===pos.holders[h].box.y),id:'hdr-'+h,tone,style:'soft',on,legend:ACTOR[h].name,tab:true,label:ACTOR[h].name,title:ACTOR[h].name+': '+ACTOR[h].role},
      {type:'text',id:'nm-'+h,x:pos.holders[h].box.x+16,y:pos.holders[h].box.y+30,text:ACTOR[h].name,size:16,weight:700},
      {type:'text',id:'hs-'+h,x:pos.holders[h].box.x+16,y:pos.holders[h].box.y+49,text:narrow?ACTOR[h].roleShort:holders.length>4?ACTOR[h].role:ACTOR[h].role+' · '+ACTOR[h].host.replace('.example.com',''),size:12,tone:'muted'},
    ],
    message:(sp,id,on,tone)=>[
      {type:'line',id,x1:narrow?8:cx(sp.from),y1:narrow?cy(sp.from):bottom+96,x2:narrow?8:cx(sp.to),y2:narrow?cy(sp.to):bottom+96,w:3,tone,head:true,draw:true,style:sp.dashed?'dashed':'solid',on,title:sp.label},
      footer(id+'-b',sp.label,SHORT[sp.from]+' → '+SHORT[sp.to]+' · '+sp.sub,on,tone),
    ],
    badge:(h,b,id,on)=>[footer(id,narrow?SHORT[h]+': '+b.text:b.text,b.value,on,b.tone||'violet')],
    view:[...picture.views[L].slice(0,3),bottom+120],
  };
}

// ---------- cards
const tableBlocks = tables => (tables ?? []).map(t => ({ type: 'table', title: t.title, columns: t.columns, rows: t.rows.map(r => r.map(String)) }));
function itemCard(it, step, holders) {
  const I = ITEM[it], heldBy = holders.filter(h => step.hold[h].includes(it)).map(h => ACTOR[h].name);
  return card({ title: I.label, tone: I.tone, sub: I.term ? terms.find(t => t.id === I.term).def : I.def,
    rows: [['Value', `\`${I.value}\``], ['Made by', I.how], ['Held by', heldBy.join(', ') || 'nobody now']],
    blocks: [{ type: 'list', title: 'Its journey so far', items: step.log.filter(e => e.it === it).map(e => `Step ${e.i + 1}: ${e.text}`) }] });
}
const chipSid = (h, it) => `it-${h}-${it}`;
function actorCard(h, step, holders) {
  const A = ACTOR[h];
  return card({ title: A.name, sub: `${A.role} · \`${A.host}\``, rows: [['Role', A.role], ['Note', A.note]],
    blocks: [{ type: 'chips', title: 'Holds now', items: step.hold[h].map(it => ({ text: ITEM[it].label, tone: ITEM[it].tone, style: ITEM[it].style === 'solid' ? 'solid' : 'dashed', sid: chipSid(h, it), on: itemCard(it, step, holders) })) }] });
}
function eventCard(sid, sp) {
  const e = ev(sid, sp.ev);
  const head = sp.self ? { title: sp.badge.text, sub: `${ACTOR[sp.self].name} · step ${sp.i + 1}` } : { title: sp.label, sub: `${ACTOR[sp.from].name} → ${ACTOR[sp.to].name}`, badge: sp.dashed ? { text: 'browser navigation, not an HTTP message', tone: 'grey' } : undefined };
  return card({ ...head, tone: sp.tone || (sp.badge?.tone) || 'blue', blocks: [
    { type: 'p', text: e.explain }, ...(e.why ? [{ type: 'p', text: `**Why:** ${e.why}` }] : []),
    ...viewBlocks(e.views), ...tableBlocks(e.tables),
    {type: 'code', title: 'Event identity and timing', text: JSON.stringify(clean(Object.fromEntries(Object.entries(e).filter(([k])=>!['views','tables','panel','snapshot'].includes(k)))))},
    {type: 'code', title: 'Replay snapshot', text: JSON.stringify(clean({panel:e.panel,stats:ORIG[sid].stats}))}] });
}

// ---------- frames
function frame(L, sid, flow, steps, i) {
  const sp = steps[i], G = geometry(L, flow.holders), shapes = [];
  const involved = new Set([sp.from, sp.to, sp.self].filter(Boolean));
  const tone = sp.tone || (sp.self ? (sp.badge.tone || 'violet') : sp.from === 'attacker' || sp.to === 'attacker' ? 'red' : 'blue');
  for (const h of flow.holders) shapes.push(...G.header(h, involved.has(h) ? tone : 'grey', actorCard(h, sp, flow.holders)));
  const posOf = (h, it, hold) => { const k = hold[h].indexOf(it); return k < 0 ? null : G.chip(h, k); };
  const chip = (h, it, k, extra = {}) => {
    const I = ITEM[it];
    return { type: 'chip', id: chipSid(h, it), ...G.chip(h, k), text: I.label, value: trunc(I.chip ?? I.value, G.chars), tag: I.tag, tone: I.tone, style: I.style,
      size: G.size, vsize: G.vsize, link: I.link, on: itemCard(it, sp, flow.holders), title: `${I.label}: ${I.value}`, ...extra };
  };
  const source = src => { const p = posOf(sp.from, src, sp.hold) ?? posOf(sp.from, src, sp.prev) ?? G.origin(sp.from); return { x: p.x, y: p.y }; };
  for (const h of flow.holders) sp.hold[h].forEach((it, k) => {
    const a = sp.arrivals.find(x => x.h === h && x.it === it);
    shapes.push(chip(h, it, k, a && a.src ? { enter: source(a.src) } : {}));
  });
  for (const c of sp.copies) { const k = sp.hold[sp.to].indexOf(c.dst); shapes.push(chip(sp.to, c.dst, k, { id: `fly-${i}-${c.dst}`, enter: source(c.src), on: undefined, tab: false })); }
  if (sp.self) shapes.push(...G.badge(sp.self, sp.badge, `badge-${i}`, eventCard(sid, sp)));
  else shapes.push(...G.message(sp, `msg-${i}`, eventCard(sid, sp), tone));
  const target=shapes.find(s=>s.id===(sp.self?`badge-${i}`:`msg-${i}`));
  const names=new Set(viewBlocks(ev(sid,sp.ev).views).flatMap(b=>Object.keys(b.fieldAliases)));
  const legacyTerms={'code_verifier':'code-verifier','code_challenge':'code-challenge','code_challenge_method':'challenge-method',code:'authorization-code',access_token:'access-token',client_id:'client-id',redirect_uri:'redirect-uri',grant_type:'grant-type',response_type:'response-type'};
  target.aliases=[...names,...[...names].map(n=>legacyTerms[n]).filter(Boolean)];
  const legacyObjects={'code-verifier':'verifier','code-challenge':'challenge','challenge-method':'challenge','authorization-code':'code','access-token':'token','scope':'grant','state':'state','client-id':null,'redirect-uri':null,'response-type':null,'grant-type':null,'authorization-code-grant':null};
  for(const [alias,item]of Object.entries(legacyObjects)){
    if(target.aliases.includes(alias))continue;
    const owner=item&&shapes.find(s=>s.on&&s.id.startsWith('it-')&&s.id.endsWith('-'+item))||target;
    owner.aliases=[...(owner.aliases??[]),alias];
  }
  return shapes.map(s => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)));
}

function exploration(){
 const states=Object.fromEntries(Object.entries(exploreRecords(lib)).map(([key,m])=>{
  const a=m.attempt,tone=a.accepted?'green':'red',rows=Object.entries(a).map(([k,v])=>[k,String(v)]);
  const on=card({title:`${a.redeemer==='app'?'MeetPlan':'Code thief'} redemption: ${a.accepted?'accepted':'rejected'}`,tone,rows,blocks:[
   {type:'p',text:'Consent is approved; client and exact callback are valid; the code is unexpired and unused before this attempt. State correlation already matched and is separate from redemption.'},
   {type:'p',text:key.startsWith('off')?'PKCE off is an intentionally weakened comparison, not recommended client configuration. There is no challenge, method or verifier in these requests.':'S256 hashes the ASCII verifier and encodes the SHA-256 digest as base64url without padding.'},
   {type:'p',text:a.redeemer==='attacker'?'The attacker redeems first, knows public registration data, and never knows the original verifier. Stop after this attempt: no later legitimate-client outcome is predicted.':'MeetPlan redeems first and obtains read-only access.'},
   {type:'table',title:'State correlation (client-side)',columns:['Check','Value'],rows:Object.entries(m.callbackState).map(([k,v])=>[k,String(v)])},
   ...(a.pkceRequired?[{type:'table',title:'Actual S256 check',columns:['Input','Value'],rows:[['original verifier',m.credentials.verifier],['stored challenge',m.credentials.challenge],['submitted verifier',a.submittedVerifier],['calculated challenge',a.calculatedChallenge],['match',String(a.challengeMatches)]]}]:[]),
   ...viewBlocks(m.messages),
  ]});
  const picture=lib.pictures.pockets({prefix:'explore',holders:Object.keys(m.holdings).map(id=>({id,text:ACTOR[id].name,legend:ACTOR[id].name,on:card({title:ACTOR[id].name,sub:ACTOR[id].role,rows:[['Role',ACTOR[id].note]]})})),items:Object.entries(m.holdings).flatMap(([holder,items])=>items.map(it=>({id:holder+':'+it.id,holder,text:it.text,value:trunc(it.value,24),tone:it.id==='error'?'red':ITEM[it.id]?.tone??'blue',style:ITEM[it.id]?.style??'soft',on:card({title:it.text,rows:[['Value',it.value],['Holder',ACTOR[holder].name],['Code consumed',String(a.codeConsumed)],['Status',it.id==='code'||it.id==='copied-code'?(a.codeConsumed?'consumed by successful exchange':'unused after failed proof'):'held']],blocks:[{type:'p',text:it.id==='token'?`Bearer · ${EXPIRES} seconds · ${SCOPE}`:'Synthetic credential identity; seeded values are illustrative.'}]})}))),layouts:{wide:{width:1000},narrow:{width:400}}});
  const frames=Object.fromEntries(['wide','narrow'].map(L=>[L,[...picture.frame[L].map(s=>s.type==='chip'?{...s,value:trunc(s.value,L==='wide'?18:32)}:s),{type:'chip',id:'redemption',x:16,y:picture.views[L][3],w:picture.views[L][2]-32,h:70,text:`${a.redeemer==='app'?'MeetPlan':'Code thief'}: ${a.accepted?'token + calendar data':'invalid_grant'}`,value:a.accepted?'Code consumed · inspect the exchange':'Code unused · no token · inspect the exchange',size:15,vsize:11,tone,on,label:'Inspect redemption checks and HTTP bytes'}]]));
  return [key,{id:key,caption:`PKCE ${key.split('|')[0]}, ${key.endsWith('yes')?'code leaked':'no leak'}: ${a.redeemer==='app'?'MeetPlan':'the attacker'} ${a.accepted?'receives token and calendar data.':'is rejected; no token or API access.'}`,why:key.startsWith('off')?'Intentionally weakened comparison: PKCE is disabled.':a.accepted?'The original verifier matches the stored challenge.':'The guessed verifier hashes to a different challenge.',frame:frames}];
 }));
 // Reserve enough room for the tallest holder snapshot in either input state.
 const views=Object.fromEntries(['wide','narrow'].map(L=>[L,[0,0,L==='wide'?1000:400,Math.max(...Object.values(states).map(st=>{const s=st.frame[L].at(-1);return s.y+s.h+16;}))]]));
 return {id:'explore',label:'Explore',question:'What does a leaked code allow with and without PKCE?',views,explore:{controls,initial,states}};
}
const scenarios = Object.entries(FLOWS).map(([sid, flow]) => {
  const steps = simulate(sid, flow);
  return { id: sid, label: flow.label, question: flow.question, nav: 'list',
    views: { wide: geometry('wide', flow.holders).view, narrow: geometry('narrow', flow.holders).view },
    steps: steps.map((sp, i) => ({
      id:sp.ev, caption: sp.caption, why: sp.why, link: sp.link,
      short: sp.self ? `${SHORT[sp.self]} · ${sp.badge.text}` : `${SHORT[sp.from]} → ${SHORT[sp.to]} · ${sp.label}`,
      frame: { wide: frame('wide', sid, flow, steps, i), narrow: frame('narrow', sid, flow, steps, i) },
    })) };
});

return capture({
  meta: { title: 'Connect your calendar without sharing your password', subtitle: 'OAuth 2.0 Authorization Code + PKCE: follow each credential as it moves between the four parties.',
    stageLabel: 'Who holds which credential', aside: 'under', hint: 'Click a party, a credential or a message to see its real data.' },
  terms,
  about: {
    audience: origMeta.audience, misconception: origMeta.misconception, sources: origMeta.sources,
    assumptions: [
      ...origMeta.assumptions,
      `MeetPlan is a browser app (public client, no client secret) registered as ${CLIENT_ID} with one exact callback URL.`,
      'You are already signed in at Example Accounts. Its consent page, cookie and /consent form are illustrative, not standard OAuth.',
      'All traffic is HTTPS; inspectors show the decrypted HTTP/1.1 bytes. TLS, CORS and timing are omitted.',
      'Names, events and credentials are synthetic and seeded. Real clients need secure randomness and a fresh verifier per attempt.',
      'The leak scenario assumes a copied callback URL, not access to MeetPlan\'s memory. It ends when the thief is rejected.',
      'This is delegated authorization, not OpenID Connect sign-in. No ID token is requested.',
    ],
  },
  layouts: { wide: { view: geometry('wide', FLOWS.approved.holders).view }, narrow: { view: geometry('narrow', FLOWS.approved.holders).view, below: 880 } },
  scenarios:[...scenarios,exploration()],
});
}
const preview=createScene({card:()=>''}).spec;
export const meta=moduleMeta('oauth2',preview);
const cache=new WeakMap();
function fixture(stage){if(!cache.has(stage))cache.set(stage,createScene(stage));return cache.get(stage);}
export function base({layout,stage}){return fixture(stage).spec.layouts[layout].base??[];}
export default function build({scenario,stage}){return scenarioData(fixture(stage).spec.scenarios.find(s=>s.id===scenario));}
