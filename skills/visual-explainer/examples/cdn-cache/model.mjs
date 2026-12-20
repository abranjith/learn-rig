import {http1} from '../net/index.mjs';
import {replay,checked,control} from '../network-support.mjs';
// CDN caching: miss, hit, and stale revalidation — build-time protocol computation.

export const meta = {
  kit: 'protocol',
  id: 'cdn-cache',
  title: 'What a CDN cache actually does with your request',
  summary: 'Follow one request for **/assets/logo.svg** through a browser, a CDN edge and the origin server. Compare a cold miss, a warm hit, and a stale entry revalidated with a 304.',
  audience: 'Web developers who set Cache-Control headers and want to know what each directive does in practice',
  misconception: '"Cached" means one thing. The browser and the CDN keep separate caches with different lifetimes (max-age vs s-maxage), and Age makes a CDN hit look older to the browser.',
  scenarios: [
    { id: 'miss', label: 'Cold cache (miss)', description: 'The edge has never seen this URL, so it fetches from the origin across the ocean.' },
    { id: 'hit', label: 'Warm cache (hit)', tone: 'green', description: 'The edge stored the logo an hour ago. The origin is never contacted.' },
    { id: 'revalidate', label: 'Stale entry (304)', tone: 'teal', focus: 'conditional', description: 'The stored copy is 25 hours old. The edge asks the origin "has it changed?" and gets a body-less 304.' },
  ],
  assumptions: [
    'Messages are shown as HTTP/1.1 text for readability. Browser↔CDN traffic would normally use HTTP/2 or HTTP/3; the caching semantics are identical.',
    'One-way latency: 10 ms browser↔edge, 40 ms edge↔origin. The origin takes 12 ms to respond. TCP/TLS setup is assumed to be already done (warm connections).',
    'The CDN name "ExampleCDN" and all addresses are illustrative.',
  ],
  sources: [
    { title: 'RFC 9111: HTTP Caching', url: 'https://www.rfc-editor.org/rfc/rfc9111.html' },
    { title: 'RFC 9110: HTTP Semantics — conditional requests', url: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-conditional-requests' },
    { title: 'RFC 9211: The Cache-Status HTTP response header', url: 'https://www.rfc-editor.org/rfc/rfc9211.html' },
  ],
};

const URL_PATH = '/assets/logo.svg', HOST = 'www.example.com', ETAG = '"33a64df551425fcc"';
const SMAXAGE = 86400, MAXAGE = 600, ORIGIN_RTT = 80, EDGE_OW = 10, ORIGIN_OW = 40, THINK = 12;
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64" role="img" aria-label="Example">\n'
  + Array.from({ length: 18 }, (_, i) => `  <path d="M${8 + i * 12} 52 L${14 + i * 12} ${12 + (i * 7) % 30} L${20 + i * 12} 52 Z" fill="#2563eb" opacity="0.${(i % 9) + 1}"/>\n`).join('')
  + '  <text x="120" y="40" text-anchor="middle" font-family="system-ui" font-size="20">Example</text>\n</svg>\n';

export default function build({ scenario, lib, age }) {
  const { bytes: { fmt, ascii } } = lib;
  const E = [];
  const add = e => (E.push(e), e);
  const size = ascii(LOGO).length;
  const startAge = age === undefined ? { miss: null, hit: 3600, revalidate: 90000 }[scenario] : age;
  const referenceInstant='Mon, 02 Nov 2026 14:03:27 GMT';
  const fixtureDates={0:referenceInstant,599:'Mon, 02 Nov 2026 13:53:28 GMT',600:'Mon, 02 Nov 2026 13:53:27 GMT',3600:'Mon, 02 Nov 2026 13:03:27 GMT',86399:'Sun, 01 Nov 2026 14:03:28 GMT',86400:'Sun, 01 Nov 2026 14:03:27 GMT',90000:'Sun, 01 Nov 2026 13:03:27 GMT'};

  const reqHeaders = [
    ['Host', HOST, 'Which site this is for — one CDN edge serves thousands of hosts.'],
    ['User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0', 'Client software. Not part of the cache key here.'],
    ['Accept', 'image/avif,image/webp,image/svg+xml,image/*,*/*;q=0.8', 'Formats the browser can display.'],
    ['Accept-Encoding', 'gzip, deflate, br, zstd', 'Compression the browser accepts. Because the origin says `Vary: Accept-Encoding`, this header becomes part of the cache key.'],
  ];
  const originHeaders = (date, lastMod = true) => [
    ['Date', age===undefined?date:scenario==='hit'?fixtureDates[startAge]:referenceInstant, 'When the origin generated this response. Caches use it to compute Age.'],
    ['Content-Type', 'image/svg+xml', 'Media type of the body.'],
    ['Cache-Control', `public, max-age=${MAXAGE}, s-maxage=${SMAXAGE}`, `**The key header.** \`max-age=${MAXAGE}\`: any cache may treat this as fresh for ${MAXAGE / 60} minutes. \`s-maxage=${SMAXAGE}\`: *shared* caches (the CDN) use ${SMAXAGE / 3600} hours instead. \`public\`: shared caches may store it.`],
    ['ETag', ETAG, 'Opaque version identifier. Lets a cache later ask "is my copy still this version?" without downloading it again.'],
    ...(lastMod ? [['Last-Modified', 'Tue, 13 Oct 2026 08:00:00 GMT', 'A weaker, timestamp-based validator.']] : []),
    ['Vary', 'Accept-Encoding', 'The response depends on Accept-Encoding, so caches must store separate variants per encoding.'],
  ];
  const edgeExtra = (age, status) => [
    ['Age', String(age), `Seconds since this response was generated or last validated at the origin. ${age >= MAXAGE ? `**${fmt(age)} ≥ max-age ${MAXAGE}**, so the browser will treat it as already stale and revalidate next time.` : `The browser subtracts it from max-age: fresh for another ${MAXAGE - age} s in the browser cache.`}`],
    ['Via', '1.1 fra-edge-07 (ExampleCDN)', 'Records each intermediary the message passed through.'],
    ['Cache-Status', status, 'Standard (RFC 9211) report of what the cache did: `hit`, or `fwd=<reason>` when it had to go forward to the origin; `ttl` is remaining freshness in seconds; `stored` means the response was cached.'],
  ];
  const view = (title, v) => ({ ...v, title });

  const C = 'browser', EDGE = 'edge', O = 'origin';
  add({ id: 'request', phase: 'request', from: C, to: EDGE, t: 0, arrive: EDGE_OW, label: 'GET', sub: URL_PATH, tone: 'blue', tags: [{ label: 'HTTP', tone: 'blue' }],
    title: `Browser requests ${URL_PATH}`,
    explain: 'DNS sent the browser to the nearest CDN edge (Frankfurt), not to the origin. The request is an ordinary GET; nothing in it mentions caching.',
    why: 'Most of a CDN\'s value comes from being 10 ms away instead of 50+ ms.',
    views: [view('HTTP request', http1.request('GET', URL_PATH, reqHeaders))] });

  const lookupT = EDGE_OW + 0.2;
  if (scenario === 'miss') {
    add({ id: 'lookup', phase: 'edge', from: EDGE, t: lookupT, label: 'Cache lookup: MISS', sub: 'no entry for this key', tone: 'amber',
      title: 'Edge cache lookup — miss',
      explain: `The edge computes the cache key (scheme + host + path, plus the \`Accept-Encoding\` variant) and finds nothing stored.`,
      why: 'Every edge location has its own cache. A popular file is still a miss the first time each location sees it.',
      tables: [{ title: 'Cache key', columns: ['Part', 'Value'], rows: [['scheme + host', `https://${HOST}`], ['path', URL_PATH], ['Vary: Accept-Encoding', 'gzip, deflate, br, zstd'], ['stored entry', '— none —']] }] });
    add({ id: 'forward', phase: 'origin', from: EDGE, to: O, t: lookupT + 0.3, arrive: lookupT + 0.3 + ORIGIN_OW, label: 'GET', sub: `${URL_PATH} · forwarded`, tone: 'blue', tags: [{ label: 'HTTP', tone: 'blue' }],
      title: 'Edge forwards the request to the origin',
      explain: 'The edge sends its own request to the origin over a long-haul, already-open connection. It adds `Via` and `X-Forwarded-For` so the origin knows a proxy is involved and who the real client is.',
      why: `This leg costs a full ${ORIGIN_RTT} ms round trip plus origin processing — the latency the CDN exists to avoid.`,
      views: [view('HTTP request (edge → origin)', http1.request('GET', URL_PATH, [reqHeaders[0], reqHeaders[2], reqHeaders[3], ['Via', '1.1 fra-edge-07 (ExampleCDN)', 'Added by the CDN.'], ['X-Forwarded-For', '198.51.100.23', 'The original client IP, since the origin only sees the edge\'s address.']]))],
      apply: st => { st.originReqs++; } });
    const respT = lookupT + 0.3 + ORIGIN_OW + THINK;
    const full = view('HTTP response (origin → edge)', http1.response(200, 'OK', [...originHeaders('Mon, 02 Nov 2026 14:03:27 GMT'), ['Content-Length', String(size), 'Body size in bytes.']], { body: LOGO, bodyDesc: 'The SVG file itself.' }));
    add({ id: 'origin-200', phase: 'origin', from: O, to: EDGE, t: respT, arrive: respT + ORIGIN_OW, label: '200 OK', sub: `${fmt(full.bytes.length)} B (${fmt(size)} B body) · s-maxage=${SMAXAGE}`, tone: 'green', key: true, tags: [{ label: 'HTTP', tone: 'green' }],
      title: 'Origin responds with the file and caching rules',
      explain: 'The origin returns the SVG plus `Cache-Control`, which tells every cache on the path how long it may reuse this response, and an `ETag` validator for later revalidation.',
      why: 'Caching policy is set by the origin\'s response headers — the CDN and browser simply obey them.',
      views: [full],
      apply: st => { st.originBytes += full.bytes.length; } });
    const storeT = respT + ORIGIN_OW + 0.1;
    add({ id: 'store', phase: 'edge', from: EDGE, t: storeT, label: 'Store', sub: `fresh for ${fmt(SMAXAGE)} s (s-maxage)`, tone: 'violet',
      title: 'Edge stores the response',
      explain: `The edge saves the response under the cache key. As a shared cache it uses \`s-maxage=${SMAXAGE}\` (24 h) and ignores \`max-age=${MAXAGE}\`.`,
      why: 'Splitting the lifetimes lets the CDN absorb traffic for a day while browsers re-check every 10 minutes, so a deploy plus a CDN purge reaches users quickly.',
      apply: st => { st.entry = 'fresh'; st.age = 0; } });
    add({ id: 'deliver', phase: 'deliver', from: EDGE, to: C, t: storeT + 0.2, arrive: storeT + 0.2 + EDGE_OW, label: '200 OK', sub: 'Age: 0 · fwd=uri-miss; stored', tone: 'green', tags: [{ label: 'HTTP', tone: 'green' }],
      title: 'Edge delivers to the browser',
      explain: 'The browser receives the origin\'s response with headers added by the edge: `Age: 0` (just fetched) and a `Cache-Status` explaining it was a miss that got stored.',
      why: `Time to first byte: ${(storeT + 0.2 + EDGE_OW).toFixed(1)} ms, dominated by the trip to the origin.`,
      views: [view('HTTP response (edge → browser)', http1.response(200, 'OK', [...originHeaders('Mon, 02 Nov 2026 14:03:27 GMT'), ['Content-Length', String(size), 'Body size in bytes.'], ...edgeExtra(0, 'ExampleCDN; fwd=uri-miss; stored')], { body: LOGO }))],
      apply: st => { st.browser = `fresh for ${MAXAGE} s`; } });
  } else if (scenario === 'hit') {
    add({ id: 'lookup', phase: 'edge', from: EDGE, t: lookupT, label: 'Cache lookup: HIT', sub: `age ${fmt(startAge)} s < ${fmt(SMAXAGE)} s`, tone: 'green', key: true,
      title: 'Edge cache lookup — fresh hit',
      explain: `The stored entry is ${fmt(startAge)} s old, well inside its ${fmt(SMAXAGE)} s shared lifetime. The edge answers directly.`,
      why: 'No origin round trip, no origin load. This is the common case for static assets.',
      tables: [{ title: 'Stored entry', columns: ['Field', 'Value'], rows: [['key', `https://${HOST}${URL_PATH} (br)`], ['stored at', age===undefined?'Mon, 02 Nov 2026 13:03:27 GMT':fixtureDates[startAge]], ['age', `${fmt(startAge)} s`], ['freshness lifetime', `${fmt(SMAXAGE)} s (s-maxage)`], ['remaining', `${fmt(SMAXAGE - startAge)} s`], ['ETag', ETAG]], highlight: [2, 4] }] });
    add({ id: 'deliver', phase: 'deliver', from: EDGE, to: C, t: lookupT + 0.1, arrive: lookupT + 0.1 + EDGE_OW, label: '200 OK', sub: `Age: ${startAge} · hit; ttl=${SMAXAGE - startAge}`, tone: 'green', tags: [{ label: 'HTTP', tone: 'green' }],
      title: 'Edge serves the cached copy',
      explain: `Identical body, served from the edge. \`Date\` still shows when the origin generated it, and \`Age: ${startAge}\` says it is ${age===undefined?'an hour':`${startAge} seconds`} old.`,
      why: startAge<MAXAGE ? `The browser subtracts Age ${startAge} from max-age ${MAXAGE}, leaving ${MAXAGE-startAge} seconds of private freshness. The edge separately uses s-maxage ${SMAXAGE}.` : `**Gotcha:** the browser adds Age to its own clock. Age ${startAge} ${startAge===MAXAGE?'equals':'already exceeds'} max-age ${MAXAGE}, so the browser stores this as *stale* and will revalidate on next use. Edge hits and browser freshness are independent.`,
      views: [view('HTTP response (edge → browser)', http1.response(200, 'OK', [...originHeaders('Mon, 02 Nov 2026 13:03:27 GMT'), ['Content-Length', String(size), 'Body size in bytes.'], ...edgeExtra(startAge, `ExampleCDN; hit; ttl=${SMAXAGE - startAge}`)], { body: LOGO }))],
      apply: st => { st.browser = startAge < MAXAGE ? `fresh for ${MAXAGE-startAge} s` : `stale on arrival (Age ${startAge} ${startAge===MAXAGE?'>=':'>'} ${MAXAGE})`; } });
  } else {
    add({ id: 'lookup', phase: 'edge', from: EDGE, t: lookupT, label: 'Cache lookup: STALE', sub: `age ${fmt(startAge)} s ${startAge===SMAXAGE?'>=':'>'} ${fmt(SMAXAGE)} s`, tone: 'amber',
      title: 'Edge cache lookup — stale entry',
      explain: `The entry is ${fmt(startAge)} s old, past its ${fmt(SMAXAGE)} s lifetime. It may still be correct, so instead of re-downloading the edge will *revalidate* it.`,
      why: 'Stale does not mean wrong — it means "must check before use".',
      tables: [{ title: 'Stored entry', columns: ['Field', 'Value'], rows: [['age', `${fmt(startAge)} s`], ['freshness lifetime', `${fmt(SMAXAGE)} s`], ['status', 'stale'], ['ETag', ETAG], ['Last-Modified', 'Tue, 13 Oct 2026 08:00:00 GMT']], highlight: [2, 3] }] });
    add({ id: 'conditional', phase: 'origin', from: EDGE, to: O, t: lookupT + 0.3, arrive: lookupT + 0.3 + ORIGIN_OW, label: 'GET (conditional)', sub: `If-None-Match: ${ETAG}`, tone: 'teal', key: true, tags: [{ label: 'HTTP', tone: 'teal' }],
      title: 'Conditional request: "still this version?"',
      explain: 'The edge forwards the request but adds `If-None-Match` with the stored ETag (and `If-Modified-Since`). If the resource is unchanged the origin can skip sending the body.',
      why: 'Revalidation trades a round trip for bandwidth: same latency as a miss, but almost no bytes.',
      views: [view('HTTP request (edge → origin)', http1.request('GET', URL_PATH, [reqHeaders[0], reqHeaders[3], ['If-None-Match', ETAG, 'Send the full response only if the current ETag differs from this one.'], ['If-Modified-Since', 'Tue, 13 Oct 2026 08:00:00 GMT', 'Fallback validator; ignored when If-None-Match is present.'], ['Via', '1.1 fra-edge-07 (ExampleCDN)', 'Added by the CDN.']]))],
      apply: st => { st.originReqs++; } });
    const respT = lookupT + 0.3 + ORIGIN_OW + THINK;
    const notMod = http1.response(304, 'Not Modified', originHeaders('Tue, 03 Nov 2026 15:03:27 GMT', false).filter(([n]) => n !== 'Content-Type' && n !== 'Vary'), { note: 'No body: the cache already has it.' });
    add({ id: 'origin-304', phase: 'origin', from: O, to: EDGE, t: respT, arrive: respT + ORIGIN_OW, label: '304 Not Modified', sub: `${notMod.bytes.length} B · no body`, tone: 'teal', tags: [{ label: 'HTTP', tone: 'teal' }],
      title: 'Origin: "not modified"',
      explain: `The ETag still matches, so the origin answers \`304 Not Modified\` with fresh caching headers and **no body** — ${notMod.bytes.length} bytes instead of ${fmt(size)}+.`,
      why: 'For large files (video segments, bundles) this is a big bandwidth saving at the origin.',
      views: [view('HTTP response (origin → edge)', notMod)],
      apply: st => { st.originBytes += notMod.bytes.length; } });
    const refreshT = respT + ORIGIN_OW + 0.1;
    add({ id: 'refresh', phase: 'edge', from: EDGE, t: refreshT, label: 'Refresh entry', sub: 'age reset · fresh 24 h again', tone: 'violet',
      title: 'Edge refreshes the stored entry',
      explain: 'The 304\'s headers are merged into the stored response. Age restarts from zero and the entry is fresh for another 24 hours.',
      why: 'The body bytes were never re-sent; only metadata changed.',
      apply: st => { st.entry = 'fresh'; st.age = 0; } });
    add({ id: 'deliver', phase: 'deliver', from: EDGE, to: C, t: refreshT + 0.2, arrive: refreshT + 0.2 + EDGE_OW, label: '200 OK', sub: 'from cache · fwd=stale; fwd-status=304', tone: 'green', tags: [{ label: 'HTTP', tone: 'green' }],
      title: 'Browser gets a normal 200',
      explain: 'The browser did not send a conditional request, so it receives an ordinary `200 OK` with the full body from the edge. The 304 stayed between edge and origin.',
      why: '`Cache-Status: fwd=stale; fwd-status=304` is how you can tell, in DevTools, that the edge revalidated.',
      views: [view('HTTP response (edge → browser)', http1.response(200, 'OK', [...originHeaders('Tue, 03 Nov 2026 15:03:27 GMT'), ['Content-Length', String(size), 'Body size in bytes.'], ...edgeExtra(0, 'ExampleCDN; fwd=stale; fwd-status=304')], { body: LOGO }))],
      apply: st => { st.browser = `fresh for ${MAXAGE} s`; } });
  }
  const last = E[E.length - 1];
  add({ id: 'render', phase: 'deliver', from: C, t: +(last.arrive + 0.1).toFixed(1), label: 'Render logo', sub: `TTFB ${last.arrive.toFixed(1)} ms`, tone: 'slate',
    title: 'Browser renders the logo',
    explain: `First byte arrived at ${last.arrive.toFixed(1)} ms. The browser also stores the response in its own private cache, governed by \`max-age=${MAXAGE}\` minus \`Age\`.`,
    why: scenario === 'hit' ? `${(EDGE_OW * 2).toFixed(0)} ms round trip: the fastest possible outcome short of the browser\'s own cache.` : 'Switch scenarios to compare TTFB and origin traffic.' });

  const ttfb = last.arrive;
  const originBytes = scenario === 'miss' ? E.find(e => e.id === 'origin-200').views[0].bytes.length : scenario === 'revalidate' ? E.find(e => e.id === 'origin-304').views[0].bytes.length : 0;
  const terms = [
    ['cache-key', 'Cache key', 'The request properties used to find a stored response. Here scheme, host and path identify the resource, and Vary selects an Accept-Encoding variant.', 0],
    ['freshness', 'Freshness', 'A stored response is fresh while its current age is below its freshness lifetime. A stale response needs validation before reuse under this scene’s policy.', 0],
    ['max-age', 'max-age', 'A freshness lifetime in seconds. The browser uses max-age here; a shared cache uses s-maxage when that directive is present.', 0],
    ['s-maxage', 's-maxage', 'A freshness lifetime in seconds specifically for shared caches. It overrides max-age for the CDN, not for the private browser cache.', 0],
    ['age', 'Age', 'The cache’s estimate, in seconds, of how long ago the response was generated or successfully validated at the origin. It includes time spent in caches and in transit.', 0],
    ['etag', 'ETag', 'An opaque response validator identifying a representation version. If-None-Match asks whether that stored version is still current.', 1],
    ['revalidation', 'Revalidation', 'Checking a stored response with the origin using a conditional request. A 304 updates stored metadata without sending the body again.', 0],
    ['cache-status', 'Cache-Status', 'A response header reporting cache handling, such as hit or forwarding because an entry is absent or stale. It reports this cache’s behavior, not every cache on the path.', 2],
    ['vary', 'Vary', 'Names request fields that select a stored response variant. Here different Accept-Encoding request values require matching variants.', 0],
  ].map(([id, name, definition, source]) => ({ id, name, definition, category: 'HTTP caching', sourceRefs: [source] }));
  const lessons = {
    request: ['A CDN edge is a nearby shared cache between browser and origin. Its [[term:cache-key|cache key]] selects the resource; [[term:vary|Vary]] also separates response variants.', 'The request reaches the nearby edge before any origin trip.', ['cache-key', 'vary']],
    lookup: [scenario === 'miss' ? 'A cache miss means no stored response matches this key. The edge must ask the origin for the resource.' : `[[term:freshness|Freshness]] compares age with the shared lifetime: ${startAge} s against ${SMAXAGE} s. ${scenario === 'hit' ? 'The edge can reuse the entry.' : 'The entry is stale and needs validation.'}`, scenario === 'miss' ? 'No matching entry is available.' : `The stored entry is ${scenario === 'hit' ? 'fresh' : 'stale'} for the shared cache.`, ['freshness', 's-maxage', 'age']],
    forward: ['The miss requires an origin round trip. The nearby edge cannot save this first fetch, but can store the result for later requests.', `One request goes to the origin, adding ${ORIGIN_RTT} ms round trip plus ${THINK} ms processing.`, ['cache-key']],
    'origin-200': [`[[term:max-age|max-age]] permits ${MAXAGE} s of browser freshness; [[term:s-maxage|s-maxage]] permits ${SMAXAGE} s at the shared edge. [[term:etag|ETag]] identifies the returned version.`, `The origin sends the ${size}-byte body and its cache policy.`, ['max-age', 's-maxage', 'etag']],
    store: ['The edge stores the response and its variant. The shared lifetime overrides the shorter private-cache lifetime.', `The edge entry becomes fresh with age zero and lifetime ${SMAXAGE} s.`, ['s-maxage', 'vary']],
    conditional: ['[[term:revalidation|Revalidation]] checks a stored copy with the origin. [[term:etag|ETag]] is an opaque version tag; If-None-Match asks whether that version still matches.', 'One conditional origin request is made; the old body remains stored.', ['revalidation', 'etag']],
    'origin-304': ['304 Not Modified confirms the selected stored version. The origin returns metadata without another body; the edge retains its existing representation.', `The origin returns ${originBytes} response bytes with no body.`, ['revalidation', 'etag']],
    refresh: ['The edge merges the 304 metadata into its stored response. In this simplified clock model, successful validation resets the age.', `The existing body is retained and the entry is fresh again for ${SMAXAGE} s.`, ['age', 's-maxage']],
    deliver: [`[[term:age|Age]] tells the browser how old this cached response is. [[term:cache-status|Cache-Status]] reports the edge decision; browser [[term:max-age|max-age]] still has its own limit.`, scenario === 'hit' ? startAge<MAXAGE ? `A ${startAge} s age leaves ${MAXAGE-startAge} seconds of private freshness.` : `A ${startAge} s age ${startAge===MAXAGE?'equals':'exceeds'} the browser’s ${MAXAGE} s lifetime: stale on arrival despite the edge hit.` : `The browser receives the ${size}-byte stored body with age zero.`, ['age', 'cache-status', 'max-age']],
    render: ['The browser uses the received logo and considers its own freshness lifetime. An edge hit does not imply a fresh private browser entry.', `First byte arrives at ${ttfb.toFixed(1)} ms; origin response traffic is ${originBytes} bytes.`, ['freshness', 'max-age']],
  };
  const context = { 'cache-key': `https://${HOST}${URL_PATH}`, freshness: `${startAge ?? 0} s age; ${SMAXAGE} s shared lifetime.`, 'max-age': `${MAXAGE} s (${MAXAGE / 60} minutes).`, 's-maxage': `${SMAXAGE} s (${SMAXAGE / 3600} hours).`, age: `${scenario === 'hit' ? startAge : 0} s at delivery.`, etag: ETAG, revalidation: `Stored body: ${size} bytes; origin response: ${originBytes} bytes.`, 'cache-status': scenario === 'hit' ? 'hit' : scenario === 'miss' ? 'fwd=uri-miss; stored' : 'fwd=stale; fwd-status=304', vary: 'Vary: Accept-Encoding' };
  const fieldTerms = { 'Cache-Control': 'freshness', Age: 'age', ETag: 'etag', 'If-None-Match': 'etag', Vary: 'vary', 'Cache-Status': 'cache-status' };
  const annotate = nodes => { for (const f of nodes) { if (fieldTerms[f.name]) f.termId = fieldTerms[f.name]; if (f.children) annotate(f.children); } };
  for (const e of E) {
    const [summary, change, ids] = lessons[e.id];
    e.learning = { summary, changes: [change], terms: ids.map(termId => ({ termId, purpose: terms.find(t => t.id === termId).definition, example: context[termId] })) };
    for (const v of e.views ?? []) annotate(v.root.children);
  }
  return {
    teaching: { terms, participants: [
      { id: C, name: 'Your browser', role: 'Private cache and client', purpose: 'Requests the logo and applies its own [[term:max-age|freshness lifetime]].', binding: { kind: 'protocol', actorId: C } },
      { id: EDGE, name: 'Nearby CDN edge', role: 'Shared HTTP cache', purpose: 'Looks up the stored variant and serves it while fresh, or asks the origin when necessary.', technicalName: 'fra-edge-07', binding: { kind: 'protocol', actorId: EDGE } },
      { id: O, name: 'Origin web server', role: 'Authoritative representation and policy', purpose: 'Supplies the body, cache policy and [[term:etag|version validator]].', technicalName: HOST, binding: { kind: 'protocol', actorId: O } },
    ] },
    actors: [{ id: C, label: 'Browser', detail: '198.51.100.23' }, { id: EDGE, label: 'CDN edge · Frankfurt', detail: 'fra-edge-07' }, { id: O, label: 'Origin', detail: `${HOST} · us-east` }],
    phases: [
      { id: 'request', label: 'Request', blurb: 'browser → nearest edge' },
      { id: 'edge', label: 'Edge decision', blurb: 'cache lookup / store', tone: 'violet' },
      { id: 'origin', label: 'Origin trip', blurb: `${ORIGIN_RTT} ms round trip`, tone: 'amber' },
      { id: 'deliver', label: 'Delivery', blurb: 'edge → browser', tone: 'green' },
    ],
    events: E,
    stats: [
      { label: 'Time to first byte', value: `${ttfb.toFixed(1)} ms`, tone: scenario === 'hit' ? 'green' : undefined },
      { label: 'Origin requests', value: scenario === 'hit' ? 0 : 1 },
      { label: 'Bytes from origin', value: fmt(originBytes), note: scenario === 'revalidate' ? 'headers only (304)' : undefined },
      { label: 'Browser cache', value: scenario === 'hit' ? startAge < MAXAGE ? `fresh ${MAXAGE-startAge} s` : 'stale on arrival' : `fresh ${MAXAGE} s`, tone: scenario === 'hit' ? 'amber' : undefined },
    ],
    legend: [{ label: 'Request', tone: 'blue' }, { label: 'Response with body', tone: 'green' }, { label: 'Conditional / 304', tone: 'teal' }, { label: 'Cache action', tone: 'violet' }],
    state: {
      init: () => ({ entry: startAge == null ? 'none' : startAge >= SMAXAGE ? 'stale' : 'fresh', age: startAge, originReqs: 0, originBytes: 0, browser: 'empty' }),
      panel: st => ({
        facts: [
          { label: 'Edge entry', value: st.entry, tone: st.entry === 'fresh' ? 'green' : st.entry === 'stale' ? 'amber' : undefined },
          { label: 'Entry age', value: st.age == null ? '—' : `${fmt(st.age)} s` },
          { label: 'Origin requests', value: st.originReqs },
          { label: 'Bytes from origin', value: fmt(st.originBytes) },
          { label: 'Browser cache', value: st.browser },
        ],
        tracks: [{ label: 'Edge TTL', detail: `s-maxage ${fmt(SMAXAGE)} s`, status: st.entry, statusTone: st.entry === 'fresh' ? 'green' : st.entry === 'stale' ? 'amber' : undefined, tone: 'violet', progress: { value: st.age == null ? 0 : Math.max(0, SMAXAGE - st.age), total: SMAXAGE } }],
      }),
    },
  };
}

export const ages=['absent','0','599','600','3600','86399','86400','90000'];
export const controls=[control('age','Starting object age (seconds)',ages),control('moment','Cache moment',['lookup','delivery'],'steps')];
export const initial={age:'3600',moment:'delivery'};
export function model(lib,scenario='miss',options={}){
 const m=replay(build({lib,scenario,age:options.age}),options),startAge=options.age===undefined?{miss:null,hit:3600,revalidate:90000}[scenario]:options.age;
 m.cache={startAge,age:m.snapshot.age,browserTTL:m.snapshot.age===null?0:Math.max(0,MAXAGE-m.snapshot.age),edgeTTL:m.snapshot.age===null?0:Math.max(0,SMAXAGE-m.snapshot.age),maxAge:MAXAGE,sMaxAge:SMAXAGE,route:scenario,etag:ETAG,key:`https://${HOST}${URL_PATH} · Vary: Accept-Encoding = gzip, deflate, br, zstd`,bodyBytes:lib.bytes.ascii(LOGO).length};return m;
}
export function exploreModel(lib,input){
 checked(input,{age:ages,moment:['lookup','delivery']});const age=input.age==='absent'?null:Number(input.age),scenario=age===null?'miss':age<SMAXAGE?'hit':'revalidate';
 return model(lib,scenario,{age,cut:input.moment==='lookup'?10.2:Infinity});
}
