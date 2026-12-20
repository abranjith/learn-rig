// OAuth 2.0 Authorization Code + S256 PKCE: a calendar integration, not a login demo.
import { createHash } from 'node:crypto';
import {explore} from '../../stage/explore.mjs';
import {http1} from '../net/index.mjs';

export const meta = {
  kit: 'protocol',
  id: 'oauth2',
  title: 'Connect your calendar without sharing your password',
  summary: 'MeetPlan needs to read your calendar to suggest meeting times. Follow **OAuth 2.0 Authorization Code + PKCE** from consent to a real API request, then try denied consent and a stolen authorization code.',
  audience: 'Developers who know HTTP and want to understand what a Connect calendar button actually does',
  misconception: 'OAuth gives the scheduling app your calendar password, and the authorization code is already an API credential. In fact, consent grants limited access and the code must first be exchanged with the matching PKCE verifier.',
  scenarios: [
    { id: 'approved', label: 'Allow calendar access', description: 'How can MeetPlan read your upcoming events without learning your password?' },
    { id: 'denied', label: 'What if I decline?', tone: 'amber', focus: 'consent-choice', description: 'Does clicking Connect give MeetPlan access before you approve?' },
    { id: 'intercepted', label: 'What if the code leaks?', tone: 'red', focus: 'code-leak', description: 'Can someone who copies the callback code exchange it without the original PKCE verifier?' },
  ],
  intro: {
    heading: 'A familiar task: find a time for a meeting',
    body: 'You use MeetPlan to schedule a coffee chat. Your events live at Example Calendar. You want MeetPlan to read your events, without permission to change them and without giving it your calendar password.',
    bullets: [
      'You are the resource owner; MeetPlan is the OAuth client.',
      'Example Accounts asks permission; Calendar API stores the protected events.',
      'Follow the code, the private verifier, and the access token: each has a different job.',
    ],
  },
  assumptions: [
    'MeetPlan is a browser-based public client at https://planner.example.com, registered as meetplan-web with exactly https://planner.example.com/oauth/callback. It has no client secret. Scope calendar.events.read is provider-defined.',
    'Browser and MeetPlan JS are separate logical lanes on the same device. Their dashed arrows are browser navigation / URL delivery, not HTTP between two machines. Static callback HTML delivery, CORS headers and preflights are omitted.',
    'You already have a signed-in Example Accounts session. Its login UI, consent page /consent, session cookie and consent CSRF field are illustrative provider implementation details, not standardized OAuth endpoints or parameters.',
    'All network exchanges use HTTPS. Inspectors show plaintext HTTP/1.1 application bytes after TLS decryption; TCP, TLS records, HTTP/2 framing and transport latency are omitted. Times are ordered teaching beats, not performance measurements.',
    'All names, events and credentials are synthetic. Seeds make the scene reproducible; real clients must use cryptographically secure randomness for state and a fresh verifier per authorization attempt. Nothing here contacts a live service.',
    'The intercepted scenario assumes a copied callback URL but no access to MeetPlan memory or its verifier. It ends after the attacker is rejected; no claim is made about whether the legitimate client later completes or must restart.',
    'The provider issues an opaque, read-only bearer token valid for 900 seconds and no refresh token in this example. API token lookup is modeled locally; expiry, revocation, refresh and sender-constrained tokens are outside this walkthrough.',
    'This is delegated API authorization, not OpenID Connect sign-in. No ID token, openid scope or authenticated identity assertion is requested. PKCE protects the code exchange; it does not protect a stolen bearer access token.',
  ],
  sources: [
    { title: 'RFC 6749 sections 1.1, 4.1 and 5: roles, authorization code, token responses', url: 'https://www.rfc-editor.org/rfc/rfc6749.html#section-4.1' },
    { title: 'RFC 7636 sections 4.1-4.6: verifier, S256 challenge and invalid_grant', url: 'https://www.rfc-editor.org/rfc/rfc7636.html#section-4' },
    { title: 'RFC 9700 sections 2.1.1 and 4.5: current code-flow and PKCE security guidance', url: 'https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1' },
    { title: 'RFC 6750 section 2.1: Authorization: Bearer at the resource server', url: 'https://www.rfc-editor.org/rfc/rfc6750.html#section-2.1' },
  ],
};

const APP = 'https://planner.example.com';
const AUTH = 'https://accounts.example.com';
const API = 'https://calendar.example.com';
const CLIENT_ID = 'meetplan-web';
const REDIRECT = `${APP}/oauth/callback`;
const SCOPE = 'calendar.events.read';
const EXPIRES = 900;
const sha256 = text => createHash('sha256').update(text, 'ascii').digest('base64url');
const form = pairs => new URLSearchParams(pairs).toString();

export const controls=[
 {id:'pkce',label:'PKCE',kind:'single',options:[{value:'on',label:'PKCE on'},{value:'off',label:'PKCE off (weakened)'}]},
 {id:'leak',label:'Copied code',kind:'single',options:[{value:'no',label:'No leak'},{value:'yes',label:'Code leaked'}]},
];
export const initial={pkce:'on',leak:'no'};
export function credentials(lib){
 const credential=(n,seed)=>Buffer.from(lib.bytes.prng(n,seed)).toString('base64url');
 const verifier=credential(32,7636);
 return {verifier,challenge:sha256(verifier),state:credential(24,6749),code:credential(24,41),accessToken:credential(32,6750),wrongVerifier:credential(32,9700),session:credential(24,21)};
}
/** Pure single-use redemption. State correlation is checked by the client separately. */
export function redeem({redeemer,pkceRequired,submittedVerifier,storedChallenge,codeConsumed=false,validClient=true,validRedirect=true,unexpired=true}){
 const proof=pkceRequired?{submittedVerifier,calculatedChallenge:sha256(submittedVerifier??'')}:{};
 if(pkceRequired)proof.challengeMatches=typeof submittedVerifier==='string'&&proof.calculatedChallenge===storedChallenge;
 const accepted=validClient&&validRedirect&&unexpired&&!codeConsumed&&(!pkceRequired||proof.challengeMatches);
 return {redeemer,pkceRequired,...proof,accepted,codeConsumed:codeConsumed||accepted,...(accepted?{tokenHolder:redeemer}:{error:'invalid_grant'}),apiAllowed:accepted};
}
/** Bounded counterfactual: approved consent, registered redirect, unused live code. */
export function exploreModel({pkce,leak,lib}){
 if(!explore.values(controls,{pkce,leak}))throw Error('oauth2.explore: unsupported PKCE/leak selection');
 const C=credentials(lib),required=pkce==='on',stolen=leak==='yes',redeemer=stolen?'attacker':'app';
 const attempt=redeem({redeemer,pkceRequired:required,storedChallenge:C.challenge,...(required?{submittedVerifier:stolen?C.wrongVerifier:C.verifier}:{})});
 const authPairs=[['response_type','code'],['client_id',CLIENT_ID],['redirect_uri',REDIRECT],['scope',SCOPE],['state',C.state],...(required?[['code_challenge',C.challenge],['code_challenge_method','S256']]:[])];
 const tokenPairs=[['grant_type','authorization_code'],['client_id',CLIENT_ID],['code',C.code],['redirect_uri',REDIRECT],...(required?[['code_verifier',attempt.submittedVerifier]]:[])];
 const body=form(tokenPairs),{ascii,Writer}=lib.bytes;
 const decoded=(title,pairs)=>{const w=Writer();pairs.forEach(([name,value],i)=>w.raw(name,ascii(`${i?'&':''}${form([[name,value]])}`),value));return w.view(title);};
 const payload=attempt.accepted?{access_token:C.accessToken,token_type:'Bearer',expires_in:EXPIRES,scope:SCOPE}:{error:'invalid_grant'};
 const json=JSON.stringify(payload),jsonFields=Writer();
 jsonFields.raw('JSON start',ascii('{'),'{');Object.entries(payload).forEach(([name,value],i)=>jsonFields.raw(name,ascii(`${i?',':''}${JSON.stringify(name)}:${JSON.stringify(value)}`),String(value)));jsonFields.raw('JSON end',ascii('}'),'}');
 const messages=[
  http1.request('GET',`/authorize?${form(authPairs)}`,[['Host',new URL(AUTH).host],['Cookie',`provider_session=${C.session}`]]),
  decoded('Authorization query fields',authPairs),
  http1.request('POST','/token',[['Host',new URL(AUTH).host],['Content-Type','application/x-www-form-urlencoded'],['Content-Length',String(ascii(body).length)]],{body}),
  decoded('Token request form fields',tokenPairs),
  http1.response(attempt.accepted?200:400,attempt.accepted?'OK':'Bad Request',[['Content-Type','application/json'],['Content-Length',String(ascii(json).length)],['Cache-Control','no-store'],['Pragma','no-cache']],{body:json}),
  jsonFields.view('Token response JSON fields'),
 ];
 const good=build({scenario:'approved',lib}).events;
 if(attempt.apiAllowed)messages.push(...good.filter(e=>e.id.startsWith('calendar-')).flatMap(e=>e.views));
 const holdings={app:[],browser:[{id:'password',text:'your password',value:'typed only at Accounts'},{id:'session',text:'Accounts cookie',value:`provider_session=${C.session}`}],auth:[],api:[{id:'events',text:'calendar data',value:good.find(e=>e.id==='calendar-response').tables[0].rows.map(r=>r[0]).join(', ')}],...(stolen?{attacker:[]}:{})};
 if(required&&stolen)holdings.app.push({id:'verifier',text:'private verifier',value:C.verifier});
 if(stolen)holdings.app.push({id:'code',text:attempt.codeConsumed?'code consumed':'code unused',value:C.code});
 holdings.auth.push({id:'grant',text:'read-only grant',value:SCOPE},{id:'code',text:attempt.codeConsumed?'code consumed':'code unused',value:C.code});
 if(required)holdings.auth.push({id:'challenge',text:'public challenge',value:C.challenge});
 if(stolen){holdings.attacker.push({id:'copied-code',text:'copied code',value:C.code});if(required)holdings.attacker.push({id:'guess',text:'guessed verifier',value:C.wrongVerifier});}
 if(attempt.accepted)holdings[redeemer].push({id:'token',text:'access token',value:`Bearer ${C.accessToken}`},{id:'events',text:'calendar data',value:holdings.api[0].value});
 else holdings.attacker.push({id:'error',text:'invalid_grant',value:'no token or calendar data'});
 return {attempt,credentials:C,messages,holdings,callbackState:{saved:C.state,returned:C.state,matches:true,status:'checked and consumed'},authPairs,tokenPairs};
}

export function exploreRecords(lib){return Object.fromEntries(['on','off'].flatMap(pkce=>['no','yes'].map(leak=>[explore.key(controls,{pkce,leak}),exploreModel({pkce,leak,lib})])));}

export default function build({ scenario, lib }) {
  const { bytes: { ascii, prng, Writer, fmt } } = lib;
  const denied = scenario === 'denied', intercepted = scenario === 'intercepted';
  const credential = (size, seed) => Buffer.from(prng(size, seed)).toString('base64url');
  const verifier = credential(32, 7636);
  const challenge = sha256(verifier);
  const state = credential(24, 6749);
  const code = credential(24, 41);
  const accessToken = credential(32, 6750);
  const wrongVerifier = credential(32, 9700);
  const session = credential(24, 21), csrf = credential(24, 22);
  const E = [];
  const add = event => { const t = E.length + 1; E.push({ t, arrive: t + 0.25, ...event }); };
  const table = (title, rows) => ({ title, columns: ['Field', 'Live value / meaning'], rows });
  const decoded = (title, pairs, descriptions) => {
    const w = Writer();
    pairs.forEach(([name, value], i) => {
      const encoded = form([[name, value]]);
      w.raw(name, ascii(`${i ? '&' : ''}${encoded}`), value, descriptions[name]);
    });
    return w.view(title, 'Exact UTF-8 application/x-www-form-urlencoded bytes; each field includes its preceding & delimiter.');
  };
  const uriView = (title, base, pairs, descriptions) => {
    const w = Writer();
    w.raw('URI base', ascii(`${base}?`), base, 'HTTPS destination; the question mark begins its query.');
    const fields = decoded('Query', pairs, descriptions);
    w.group('Query parameters', `${pairs.length} parameters`, () => {
      for (const field of fields.root.children) w.raw(field.name, fields.bytes.slice(field.start, field.start + field.len), field.value, field.desc);
    }, 'URL-encoded OAuth fields.');
    return w.view(title, 'A browser navigation URI, not a separate HTTP message.');
  };
  const request = (host, method, path, body, extra = []) => http1.request(method, path, [
    ['Host', new URL(host).host, 'HTTPS destination host.'], ...extra,
    ...(body == null ? [] : [
      ['Content-Type', 'application/x-www-form-urlencoded', 'OAuth token requests and this provider consent form use URL-encoded fields.'],
      ['Content-Length', String(ascii(body).length), 'Computed body length in UTF-8 bytes.'],
    ]),
  ], { ...(body == null ? {} : { body }), note: 'Decrypted HTTPS application message; TLS bytes are not represented.' });
  const response = (status, reason, body, type = 'application/json', extra = []) => http1.response(status, reason, [
    ['Content-Type', type, 'Media type of the response content.'],
    ['Content-Length', String(ascii(body).length), 'Computed content length in UTF-8 bytes.'],
    ['Cache-Control', 'no-store', 'Do not store this response in HTTP caches.'],
    ['Pragma', 'no-cache', 'Compatibility header included on token responses.'], ...extra,
  ], { body, note: 'Decrypted HTTPS application message; TLS bytes are not represented.' });
  const descriptions = {
    response_type: 'code requests an authorization code, rather than a token in the redirect.',
    client_id: 'Public registration identifier; it is not a client secret.',
    redirect_uri: 'Must match the registered callback exactly and the value used for this authorization.',
    scope: 'Space-delimited permissions requested from this provider; read-only calendar access here.',
    state: 'Unpredictable transaction value bound to this browser session; verify it on return, then discard it.',
    code_challenge: 'BASE64URL(SHA256(ASCII(code_verifier))), without = padding.',
    code_challenge_method: 'S256 selects SHA-256, not the plain verifier.',
    code: 'Short-lived, single-use grant bound to this client, redirect and PKCE challenge; not an API bearer token.',
    error: 'OAuth error code; no authorization code is issued when access is denied.',
    grant_type: 'authorization_code identifies the token-endpoint grant being exchanged.',
    code_verifier: 'Original private random value; the server hashes it and compares with the challenge bound to the code.',
    csrf: 'Provider-specific anti-CSRF value for its consent form, separate from OAuth state.',
    decision: 'Illustrative provider consent choice, not a standard OAuth parameter.',
  };
  const authPairs = [
    ['response_type', 'code'], ['client_id', CLIENT_ID], ['redirect_uri', REDIRECT],
    ['scope', SCOPE], ['state', state], ['code_challenge', challenge], ['code_challenge_method', 'S256'],
  ];
  const termForField = Object.fromEntries(authPairs.map(([name]) => [name, name.replaceAll('_', '-')]));
  termForField.code_challenge_method = 'challenge-method';
  const authorizePath = `/authorize?${form(authPairs)}`;
  const redirectPairs = denied ? [['error', 'access_denied'], ['state', state]] : [['code', code], ['state', state]];
  const callback = `${REDIRECT}?${form(redirectPairs)}`;

  add({ id: 'prepare', phase: 'permission', from: 'app', label: 'Click Connect calendar', sub: `scope ${SCOPE}`, tone: 'violet',
    title: 'MeetPlan prepares one authorization attempt',
    explain: `To suggest a coffee-chat time, MeetPlan requests only \`${SCOPE}\`. It creates a ${verifier.length}-character private verifier and a ${state.length}-character state value, retaining both in session-scoped browser storage across the navigation.`,
    why: 'The verifier stays with the app. Only its SHA-256 challenge goes to the authorization endpoint. The client_id identifies a public app and cannot be kept secret.',
    learning: { summary: `[[term:scope|Scope]] names a permission: \`${SCOPE}\` allows reading events. [[term:state|State]] matches the callback to this attempt. A private [[term:code-verifier|verifier]] will prove possession during code exchange.`,
      changes: [`A pending attempt now retains state \`${state}\` and a ${verifier.length}-character private verifier; calendar access is still disconnected.`],
      terms: [{ termId: 'code-verifier', purpose: 'Keep the proof private until the exchange.', example: verifier }, { termId: 'state', purpose: 'Match the eventual callback to this attempt.', example: state }] },
    tables: [table('Transaction kept by MeetPlan', [['client_id', CLIENT_ID], ['redirect_uri', REDIRECT], ['scope', SCOPE], ['state', state], ['code_verifier (private)', verifier], ['code_challenge (S256)', challenge]])],
    apply: st => { st.transaction = 'prepared'; st.verifier = 'MeetPlan only'; } });
  add({ id: 'navigate', phase: 'permission', from: 'app', to: 'browser', label: 'Navigate to accounts', sub: 'browser action, not HTTP', tone: 'blue', line: 'dashed',
    title: 'The browser leaves MeetPlan for Example Accounts',
    explain: `MeetPlan navigates to \`${AUTH}/authorize\` with ${authPairs.length} query parameters. The URL contains \`code_challenge\`, but never \`code_verifier\`.`,
    why: 'The user grants access on the calendar provider domain. MeetPlan does not display a form asking for the calendar password.',
    learning: { summary: `Your browser goes to Example Accounts to ask permission. The URL sends the public [[term:code-challenge|challenge]], while the verifier stays with MeetPlan.`,
      changes: [`The browser navigates to \`${AUTH}/authorize\` with ${authPairs.length} query parameters; this local navigation arrow is not another HTTP request.`],
      terms: [{ termId: 'code-challenge', purpose: 'Bind the future code to this attempt without exposing the verifier.', example: challenge }] },
    views: [uriView('Authorization navigation URI', `${AUTH}/authorize`, authPairs, descriptions)] });
  add({ id: 'authorize', phase: 'permission', from: 'browser', to: 'auth', label: 'GET /authorize', sub: 'response_type=code; S256', tone: 'blue',
    title: 'Example Accounts validates the authorization request',
    explain: `The provider recognizes \`${CLIENT_ID}\`, checks the exact registered callback \`${REDIRECT}\`, and remembers the S256 challenge. The browser sends its existing provider-session cookie.`,
    why: 'A valid redirect registration prevents the provider from sending a code to an arbitrary attacker URL. The signed-in provider session is distinct from any MeetPlan account.',
    learning: { summary: `The browser asks Example Accounts for permission to read your calendar. [[term:response-type|response_type]]=\`code\` requests a temporary [[term:authorization-code|authorization code]] after approval; no access token is issued here.`,
      changes: [`The pending attempt is now provider validated request; consent is still not requested and the access token is still none.`],
      terms: [
        ...authPairs.map(([name, value]) => ({ termId: termForField[name], purpose: descriptions[name], example: value })),
        { termId: 'grant-type', purpose: 'Used later at the token endpoint, after approval. It does not appear in this GET /authorize query.', example: 'grant_type=authorization_code' },
        { termId: 'authorization-code', purpose: 'The temporary credential requested by response_type=code. It will be issued only after approval.' },
      ] },
    views: [request(AUTH, 'GET', authorizePath, null, [['Cookie', `provider_session=${session}`, 'Illustrative existing login session, sent only to the accounts host.']]), decoded('Authorization query fields', authPairs, descriptions)],
    apply: st => { st.transaction = 'provider validated request'; } });

  const consentHtml = '<!doctype html><title>Connect MeetPlan</title><h1>Allow MeetPlan to read your calendar?</h1>'
    + `<p>Permission: ${SCOPE}. MeetPlan cannot edit events.</p><form method="post" action="/consent">`
    + `<input type="hidden" name="csrf" value="${csrf}"><button name="decision" value="allow">Allow</button>`
    + '<button name="decision" value="deny">Decline</button></form>';
  add({ id: 'consent-page', phase: 'permission', from: 'auth', to: 'browser', label: '200 OK: permission screen', sub: 'MeetPlan: read your events', tone: 'blue',
    title: 'The provider asks for read-only calendar access',
    explain: `Example Accounts displays the app name and the requested permission \`${SCOPE}\`. You are already signed in at the provider; a new login would also happen there if needed.`,
    why: 'Signing in to Example Accounts and consenting to MeetPlan access are separate decisions. Clicking Connect alone has not issued an access token.',
    views: [response(200, 'OK', consentHtml, 'text/html; charset=utf-8')],
    apply: st => { st.consent = 'waiting for your choice'; } });
  const consentPairs = [['csrf', csrf], ['decision', denied ? 'deny' : 'allow']];
  add({ id: 'consent-choice', phase: 'permission', from: 'browser', to: 'auth', label: denied ? 'POST /consent: decline' : 'POST /consent: allow', sub: 'your choice at the provider', tone: denied ? 'amber' : 'blue', key: true,
    title: denied ? 'You decline the permission request' : 'You allow MeetPlan to read events',
    explain: denied ? 'You press Decline on the provider page. The provider records no calendar grant for this attempt.' : `You press Allow on the provider page. The grant covers \`${SCOPE}\`, not calendar editing or unrestricted account access.`,
    why: denied ? 'The resource owner controls the grant. An app cannot turn a declined authorization into an access token.' : 'Consent limits what the provider may authorize. The Calendar API must enforce that scope when the token is used.',
    views: [request(AUTH, 'POST', '/consent', form(consentPairs), [['Cookie', `provider_session=${session}`, 'Same authenticated provider session used to render the consent form.']]), decoded('Provider-specific consent form', consentPairs, descriptions)],
    apply: st => { st.consent = denied ? 'declined' : `approved: ${SCOPE}`; } });
  add({ id: 'redirect', phase: 'code', from: 'auth', to: 'browser', label: denied ? '302 Found: access_denied' : '302 Found: code + state', sub: 'Location: planner.example.com', tone: denied ? 'amber' : 'blue', key: true,
    title: denied ? 'The provider redirects with an OAuth error' : 'The browser receives a code, not an access token',
    explain: denied ? `The Location query contains \`error=access_denied\` and the original state \`${state}\`. No code or token is issued.` : `The provider creates code \`${code}\`, bound to this client, callback and challenge. It redirects the browser back to MeetPlan with that code and the original state.`,
    why: denied ? 'The redirect can succeed as HTTP while reporting a denied OAuth grant. Inspect the error parameter rather than treating a callback as proof of success.' : 'An authorization code is a temporary exchange ticket. It cannot be used as Authorization: Bearer at the Calendar API.',
    views: [http1.response(302, 'Found', [['Location', callback, 'Exact registered callback plus the code or error and returned state.'], ['Cache-Control', 'no-store', 'Avoid storing the sensitive redirect.'], ['Referrer-Policy', 'no-referrer', 'Provider policy to reduce referral leakage.'], ['Content-Length', '0', 'This illustrative redirect has no body.']])],
    apply: st => { st.code = denied ? 'not issued' : 'issued; bound to S256'; } });
  add({ id: 'callback', phase: 'code', from: 'browser', to: 'app', label: 'Deliver callback URL', sub: 'same-browser navigation', tone: 'blue', line: 'dashed',
    title: 'MeetPlan resumes at its registered callback',
    explain: `The browser navigates to \`${REDIRECT}\`. After the static app shell loads, MeetPlan JS reads the ${denied ? 'error and state' : 'code and state'} from the query; this arrow represents local URL delivery to the app.`,
    why: 'The browser carries the authorization response. This callback is not the token-endpoint exchange; no access token has been issued yet.',
    views: [uriView('Callback URI delivered to MeetPlan JS', REDIRECT, redirectPairs, descriptions)] });
  add({ id: 'check-state', phase: 'code', from: 'app', label: 'Validate state; clear URL', sub: denied ? 'handle access_denied' : 'match this pending attempt', tone: 'violet', key: true,
    title: 'MeetPlan checks the callback against its saved transaction',
    explain: `The returned state \`${state}\` matches the session-bound pending value. MeetPlan consumes that state and removes callback parameters from browser history before loading other content.${denied ? ' It handles access_denied and stops.' : ' It retains the verifier just long enough for the token exchange.'}`,
    why: 'A mismatched or unsolicited state must stop processing before code exchange. State correlates the callback with this attempt; PKCE separately binds redemption to the private verifier.',
    tables: [table('State comparison', [['saved state', state], ['returned state', state], ['match', String(new URL(callback).searchParams.get('state') === state)], ['OAuth result', denied ? 'access_denied' : 'authorization code received']])],
    apply: st => { st.transaction = 'state verified and consumed'; if (denied) { st.verifier = 'discarded'; st.result = 'Calendar stays disconnected'; } } });

  if (intercepted) {
    add({ id: 'code-leak', phase: 'exchange', from: 'attacker', label: 'Copied callback code', sub: 'verifier remains private', tone: 'red', key: true,
      title: 'Assume someone obtained a copy of the callback URL',
      explain: `The attacker knows code \`${code}\`, the public client_id, callback URI and S256 challenge. They do not know MeetPlan's original verifier. This is an assumed leak, not a break of HTTPS.`,
      why: 'Code possession alone must not be sufficient to redeem a public-client grant. PKCE adds the missing proof of possession; copying state does not supply it.',
      tables: [table('Attacker knowledge', [['code', code], ['client_id', CLIENT_ID], ['redirect_uri', REDIRECT], ['code_challenge', challenge], ['original code_verifier', 'unknown']])],
      apply: st => { st.attacker = 'code copied; no verifier'; } });
  }
  if (!denied) {
    const submittedVerifier = intercepted ? wrongVerifier : verifier;
    const tokenPairs = [['grant_type', 'authorization_code'], ['client_id', CLIENT_ID], ['code', code], ['redirect_uri', REDIRECT], ['code_verifier', submittedVerifier]];
    const actor = intercepted ? 'attacker' : 'app';
    add({ id: 'token-request', phase: 'exchange', from: actor, to: 'auth', label: 'POST /token', sub: intercepted ? 'stolen code; wrong verifier' : 'code + original verifier', tone: intercepted ? 'red' : 'blue',
      title: intercepted ? 'The attacker tries a different verifier' : 'MeetPlan exchanges the code directly at the token endpoint',
      explain: `The HTTPS form includes \`grant_type=authorization_code\`, the code, client_id, redirect_uri and ${submittedVerifier.length}-character code_verifier. ${intercepted ? 'The submitted verifier was chosen by the attacker.' : 'MeetPlan uses the original verifier, never previously sent in a URL.'}`,
      why: 'This public browser client has no client secret. A copied client_id is expected; matching the registered transaction and its PKCE challenge is essential.',
      views: [request(AUTH, 'POST', '/token', form(tokenPairs)), decoded('Token request form fields', tokenPairs, descriptions)],
      apply: st => { st.exchangeAttempts++; } });
    const calculated = sha256(submittedVerifier), matches = calculated === challenge;
    add({ id: 'pkce-check', phase: 'exchange', from: 'auth', label: matches ? 'S256 matches: consume code' : 'S256 mismatch: reject', sub: 'hash verifier; compare challenge', tone: matches ? 'violet' : 'red', key: true,
      title: matches ? 'The provider verifies the proof and consumes the code' : 'The copied code fails the PKCE check',
      explain: `The provider checks the code's client, callback, lifetime and unused status, then computes BASE64URL(SHA256(ASCII(code_verifier))). Its result is \`${calculated}\`, which ${matches ? 'matches' : 'does not match'} the challenge stored with this code.`,
      why: matches ? 'Only a successful, valid exchange consumes the grant and issues a token. A second successful redemption of the same authorization code is forbidden.' : 'The provider must return invalid_grant for this verifier mismatch. The attacker gets no access token, even with the real authorization code.',
      tables: [table('S256 verification, computed at build time', [['submitted code_verifier', submittedVerifier], ['computed S256', calculated], ['stored code_challenge', challenge], ['match', String(matches)]])],
      apply: st => { st.proof = matches ? 'S256 verified' : 'S256 mismatch'; if (matches) st.code = 'consumed (single use)'; } });
    const tokenPayload = intercepted ? { error: 'invalid_grant' } : { access_token: accessToken, token_type: 'Bearer', expires_in: EXPIRES, scope: SCOPE };
    const tokenBody = JSON.stringify(tokenPayload);
    const tokenFields = Writer();
    const tokenDescriptions = {
      access_token: 'Opaque credential for the Calendar API; not an ID token and not required to be a JWT.',
      token_type: 'Bearer means possession of the token is enough to use it within its authorized limits.',
      expires_in: 'Lifetime in seconds from issuance, not an absolute timestamp.',
      scope: descriptions.scope, error: 'invalid_grant reports the failed authorization-code exchange.',
    };
    tokenFields.raw('JSON start', ascii('{'), '{', 'Start of the token response object.');
    Object.entries(tokenPayload).forEach(([name, value], i) => {
      tokenFields.raw(name, ascii(`${i ? ',' : ''}${JSON.stringify(name)}:${JSON.stringify(value)}`), String(value), tokenDescriptions[name]);
    });
    tokenFields.raw('JSON end', ascii('}'), '}', 'End of the token response object.');
    add({ id: 'token-response', phase: 'exchange', from: 'auth', to: actor, label: intercepted ? '400 Bad Request: invalid_grant' : '200 OK: access_token', sub: intercepted ? 'no token returned' : `Bearer; ${EXPIRES} s; read-only`, tone: intercepted ? 'red' : 'green', key: true,
      title: intercepted ? 'The attacker receives an error, not calendar access' : 'MeetPlan receives a scoped, expiring access token',
      explain: intercepted ? `The ${ascii(tokenBody).length}-byte JSON body contains only error=invalid_grant. This scenario ends at the failed attack; it has not attempted legitimate recovery.` : `The ${ascii(tokenBody).length}-byte JSON body contains an opaque Bearer token, \`scope=${SCOPE}\`, and \`expires_in=${EXPIRES}\` (${EXPIRES / 60} minutes). MeetPlan clears the verifier and keeps the token in memory.`,
      why: intercepted ? 'PKCE protected the exchange, not a bearer token. Someone who steals a valid bearer token can use it; that is a different threat.' : 'This token grants API access, not a calendar password or proof of login identity. OAuth alone does not turn this response into an OpenID Connect sign-in.',
      views: [response(intercepted ? 400 : 200, intercepted ? 'Bad Request' : 'OK', tokenBody), tokenFields.view('Token response JSON fields', 'The exact same JSON body as the HTTP response, with individual fields selectable.')],
      apply: st => { if (intercepted) { st.attacker = 'blocked: invalid_grant'; st.result = 'Attack blocked; legitimate flow not resumed'; } else { st.tokens++; st.token = `${SCOPE}; ${EXPIRES} s`; st.verifier = 'discarded after exchange'; } } });
    if (!intercepted) {
      const events = [
        { id: 'evt-coffee', title: 'Coffee with Sam', start: '2026-11-04T15:30:00Z', end: '2026-11-04T16:00:00Z' },
        { id: 'evt-design', title: 'Design review', start: '2026-11-04T17:00:00Z', end: '2026-11-04T17:45:00Z' },
      ];
      const eventsBody = JSON.stringify({ events });
      add({ id: 'calendar-request', phase: 'calendar', from: 'app', to: 'api', label: 'GET /v1/me/events', sub: 'Authorization: Bearer access_token', tone: 'blue', key: true,
        title: 'MeetPlan presents the access token to Calendar API',
        explain: `MeetPlan calls \`${API}/v1/me/events\` with \`Authorization: Bearer ${accessToken}\`. It sends the access token, not the code, verifier or provider-session cookie.`,
        why: `The API checks token validity, expiry, intended resource and \`${SCOPE}\` before returning events. A read-only token must not authorize editing events.`,
        views: [request(API, 'GET', '/v1/me/events', null, [['Authorization', `Bearer ${accessToken}`, 'RFC 6750 bearer credential. Protect it in transport and storage.'], ['Accept', 'application/json', 'MeetPlan requests event data as JSON.']])],
        apply: st => { st.apiRequests++; } });
      add({ id: 'calendar-response', phase: 'calendar', from: 'api', to: 'app', label: '200 OK: calendar events', sub: `${events.length} events; ${ascii(eventsBody).length} B JSON`, tone: 'green',
        title: 'The API returns only the authorized calendar data',
        explain: `Calendar API validates the token and returns ${events.length} upcoming events in ${ascii(eventsBody).length} UTF-8 bytes. MeetPlan can now avoid those busy periods when suggesting a coffee-chat time.`,
        why: 'You delegated a specific capability. You can later revoke the grant at the provider; MeetPlan never needed the password that controls the calendar account.',
        views: [response(200, 'OK', eventsBody)],
        tables: [{ title: 'Busy periods returned by the API (UTC)', columns: ['Event', 'Start', 'End'], rows: events.map(e => [e.title, e.start, e.end]) }],
        apply: st => { st.events = events.length; st.result = 'Calendar connected; busy times available'; } });
    }
  }
  add({ id: 'outcome', phase: denied ? 'code' : intercepted ? 'exchange' : 'calendar', from: 'app', label: denied ? 'Keep calendar disconnected' : intercepted ? 'Inspect the blocked attack' : 'Suggest a meeting time', sub: 'password shared with MeetPlan: never', tone: 'violet',
    title: denied ? 'Declining leaves MeetPlan without calendar data' : intercepted ? 'A stolen code was not enough' : 'MeetPlan can schedule around your existing events',
    explain: denied ? 'No token request or Calendar API call was made. MeetPlan can offer a fresh Connect attempt if you change your mind.' : intercepted ? 'The attacker made one token request and received invalid_grant. No access token or calendar data was returned to them; the legitimate client flow stops here for comparison.' : `MeetPlan received read access through a ${EXPIRES / 60}-minute token. It can suggest free time without permission to modify your events.`,
    why: 'Compare the scenarios: permission, code exchange and API access are distinct gates. At no point does MeetPlan receive your Example Calendar password.' });

  const apiRequests = E.filter(e => e.id === 'calendar-request').length;
  const tokens = E.some(e => e.id === 'token-response' && e.to === 'app') ? 1 : 0;
  const httpBytes = E.flatMap(e => e.views ?? []).filter(v => v.title === 'HTTP/1.1 message').reduce((n, v) => n + v.bytes.length, 0);

  return {events:E,
    stats: [
      { label: 'Access tokens issued', value: tokens, tone: tokens ? 'green' : 'amber' },
      { label: 'Calendar API calls', value: apiRequests },
      { label: 'Token lifetime', value: tokens ? `${EXPIRES / 60} min` : 'no token' },
      { label: 'Password shared', value: 'never', tone: 'green' },
      { label: 'HTTP application bytes', value: fmt(httpBytes), note: 'count HTTP views once; exclude decoded duplicates and TLS' },
    ],
    state: {
      init: () => ({ transaction: 'not started', consent: 'not requested', verifier: 'not generated', code: 'not issued', proof: 'not checked', token: 'none', tokens: 0, apiRequests: 0, exchangeAttempts: 0, events: 0, attacker: 'no copied code yet', result: 'Calendar disconnected' }),
      panel: st => ({
        facts: [
          { label: 'Permission', value: st.consent },
          { label: 'Pending attempt', value: st.transaction },
          { label: 'Private verifier', value: st.verifier },
          { label: 'Authorization code', value: st.code },
          { label: 'PKCE proof', value: st.proof },
          { label: 'MeetPlan access token', value: st.token },
          { label: 'Token requests', value: st.exchangeAttempts },
          { label: 'Calendar API calls', value: st.apiRequests },
          { label: 'Events available', value: st.events },
          { label: 'Calendar password', value: 'never shared with MeetPlan' },
          ...(intercepted ? [{ label: 'Attacker', value: st.attacker, tone: 'red' }] : []),
        ],
        alert: { tone: st.tokens ? 'green' : denied ? 'amber' : intercepted ? 'red' : 'violet', text: st.result },
      }),
    },
  };
}
