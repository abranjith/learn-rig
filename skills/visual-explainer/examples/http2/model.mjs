import {tcp,tls13,hpack,http2} from '../net/index.mjs';
import {replay,checked,control} from '../network-support.mjs';
// HTTP/2 connection anatomy — protocol kit example.
// Every byte shown is computed by lib helpers; nothing is hand-typed hex.

export const meta = {
  kit: 'protocol',
  id: 'http2-anatomy',
  title: 'Anatomy of an HTTP/2 connection',
  summary: 'Every message from TCP SYN to GOAWAY while a browser loads a page, its JavaScript and its CSS over **one** TLS 1.3 connection. Click any arrow to inspect its bytes.',
  audience: 'Engineers who know HTTP requests and want to see what HTTP/2 actually puts on the wire',
  misconception: 'HTTP/2 multiplexing removes head-of-line blocking. It removes it at the HTTP layer only — TCP still delivers bytes strictly in order.',
  scenarios: [
    { id: 'baseline', label: 'Normal page load', description: 'Everything arrives. Watch three requests share one connection and their responses interleave.' },
    { id: 'loss', label: 'What if one TCP segment is lost?', tone: 'red', focus: 'data1-a', description: 'One segment of stream 1\'s body is dropped. Streams 3 and 5 lose nothing — yet they stall too.' },
  ],
  intro: {
    heading: 'One connection, three requests',
    body: 'A browser loads **www.example.com**: the page, its JavaScript and its CSS. You will see every message that crosses the network, in order, with exact field layouts.',
    bullets: ['**Watch the state panel**: stream states, bytes received and flow-control windows update as frames land.'],
  },
  assumptions: [
    'One-way latency is a constant 20 ms (RTT 40 ms). Server think-time and serialization delay are ignored.',
    'Byte layouts follow RFC 9293, RFC 8446, RFC 9113 and RFC 7541. Random values, keys, ciphertext, signatures and certificate DER bytes are synthetic.',
    'HPACK strings are shown without Huffman coding so they are readable in the hex dump; browsers normally Huffman-encode them.',
    'Each TLS handshake message and each HTTP/2 frame is drawn in its own TLS record; real stacks coalesce several per record and per segment.',
    'Response bodies are uncompressed text. Pure TCP ACKs during transfer are omitted except in the loss scenario. IP/Ethernet layers are omitted.',
    'SETTINGS values mirror a Chromium-based browser and an nginx-style server; exact values vary by version and configuration.',
  ],
  sources: [
    { title: 'RFC 9113: HTTP/2', url: 'https://www.rfc-editor.org/rfc/rfc9113.html' },
    { title: 'RFC 7541: HPACK header compression', url: 'https://www.rfc-editor.org/rfc/rfc7541.html' },
    { title: 'RFC 8446: TLS 1.3', url: 'https://www.rfc-editor.org/rfc/rfc8446.html' },
    { title: 'RFC 7301: TLS ALPN', url: 'https://www.rfc-editor.org/rfc/rfc7301.html' },
    { title: 'RFC 9293: TCP', url: 'https://www.rfc-editor.org/rfc/rfc9293.html' },
  ],
};

const HOST = 'www.example.com';
const CLIENT = { ip: '192.0.2.10', port: 52814 }, SERVER = { ip: '203.0.113.7', port: 443 };
const CISN = 0x6a3f1c25, SISN = 0xd2c4e811;
const OW = 20;            // one-way latency, ms
const MSS = 1448;         // payload per segment: 1460 MSS − 12 bytes of timestamp option
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const STREAM_TONE = { 0: 'teal', 1: 'blue', 3: 'orange', 5: 'green' };
const BODY_SEED = {
  html: ['<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>Example Domain</title>\n  <link rel="stylesheet" href="/style.css">\n  <script src="/app.js" defer></script>\n</head>\n<body>\n  <main>\n    <h1>Example Domain</h1>\n', '    <p>This domain is for use in illustrative examples in documents.</p>\n'],
  js: ['"use strict";\n(function () {\n  const root = document.querySelector("main");\n  function render(items) {\n    root.insertAdjacentHTML("beforeend", items.map(i => `<li>${i}</li>`).join(""));\n  }\n', '  render(["alpha", "beta", "gamma"]);\n'],
  css: [':root { --fg: #1f2933; --bg: #fafafa; }\nbody { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: var(--fg); background: var(--bg); }\n', 'p { margin: 0 0 1em; }\n'],
};

export default function build({ scenario, lib }) {
  const { bytes: { ascii, prng, fmt } } = lib;
  const loss = scenario === 'loss';
  const E = [];
  let cSeq = CISN + 1, sSeq = SISN + 1;
  const hpC = new hpack.Encoder(), hpS = new hpack.Encoder({ maxSize: 65536 });
  const add = e => { E.push(e); return e; };
  const tsC = t => 1843201907 + Math.round(t), tsS = t => 3017755201 + Math.round(t);
  const body = (kind, n) => { let s = BODY_SEED[kind][0]; while (s.length < n) s += BODY_SEED[kind][1]; return ascii(s.slice(0, n)); };

  // Track TCP sequence space and describe the encapsulation of a TLS-protected payload.
  function carry(e, innerLength, innerLabel, innerDetail) {
    const rec = tls13.recordSize(innerLength);
    const local = e.from === 'client';
    const seq = local ? cSeq : sSeq, isn = local ? CISN : SISN;
    if (local) cSeq += rec; else sSeq += rec;
    const segs = Math.ceil(rec / MSS);
    e.wire = { rec, seq, segs };
    e.layers = [
      { label: `TCP · ${segs} segment${segs > 1 ? 's' : ''}`, detail: `seq ${fmt(seq - isn)}–${fmt(seq - isn + rec)}${segs > 1 ? ` · ≤${fmt(MSS)} B each` : ''}`, tone: 'slate' },
      { label: 'TLS record · 0x17 application_data', detail: `5 B header + ${fmt(innerLength + 1)} B ciphertext + 16 B tag`, tone: 'violet' },
      { label: innerLabel, detail: innerDetail, tone: e.tone },
    ];
    return e;
  }
  function frameEvent(e, type, flags, sid, payloadFn) {
    const f = http2.frame(type, flags, sid, payloadFn);
    e.tone = STREAM_TONE[sid]; e.stream = sid;
    e.tags = [{ label: 'HTTP/2', tone: 'teal' }, { label: sid ? `stream ${sid}` : 'stream 0 · connection', tone: STREAM_TONE[sid] }];
    e.views = [f.view];
    if (f.result?.table) e.tables = [hpack.Encoder.table(f.result, e.from === 'client' ? 'client → server' : 'server → client')];
    e.payloadLength = f.length - 9;
    return carry(e, f.length, `HTTP/2 ${http2.TYPES[type]} frame`, `9 B header + ${fmt(f.length - 9)} B payload`);
  }
  function encryptedHandshake(e, view, seed) {
    e.tone = 'violet'; e.tags = [{ label: 'TLS 1.3', tone: 'violet' }, { label: 'encrypted', tone: 'slate' }];
    e.views = [view, tls13.encryptedRecord(view.bytes.length, seed, e.label)];
    return carry(e, view.bytes.length, `TLS handshake: ${e.label}`, `${fmt(view.bytes.length)} B`);
  }
  const msg = (from, o) => add({ from, to: from === 'client' ? 'server' : 'client', arrive: +(o.t + OW).toFixed(1), ...o });
  const C = o => msg('client', o), S = o => msg('server', o);
  const tcpTags = [{ label: 'TCP', tone: 'slate' }];

  // ── TCP handshake
  C({ id: 'syn', phase: 'tcp', t: 0, label: 'SYN', sub: 'seq 0 · MSS 1460 · SACK · WS ×128', tone: 'slate', line: 'dashed', tags: tcpTags,
    title: 'TCP SYN — "can we talk?"',
    explain: 'The browser opens a TCP connection to port 443. It picks a random initial sequence number (ISN) and advertises its capabilities as options: segment size, selective ACK, timestamps and window scaling.',
    why: 'Nothing HTTP-related can happen until this three-way handshake finishes: one full round trip before the first byte of TLS.',
    views: [tcp.segment({ srcPort: CLIENT.port, dstPort: 443, seq: CISN, isn: { local: CISN }, flags: tcp.FLAGS.SYN, window: 64240, checksum: 0x9b3e, options: { mss: 1460, sackPermitted: true, timestamps: [tsC(0), 0], windowShift: 7 } })],
    apply: st => { st.tcp = 'SYN sent'; } });
  S({ id: 'synack', phase: 'tcp', t: 20, label: 'SYN, ACK', sub: 'seq 0 · ack 1 · WS ×512', tone: 'slate', line: 'dashed', tags: tcpTags,
    title: 'TCP SYN-ACK — "yes, and here is my side"',
    explain: 'The server accepts, picks its own random ISN and acknowledges the client\'s ISN + 1 (a SYN consumes one sequence number). It advertises its own options.',
    why: 'Each direction of a TCP connection has its own, independent sequence-number space.',
    views: [tcp.segment({ srcPort: 443, dstPort: CLIENT.port, seq: SISN, ack: CISN + 1, isn: { local: SISN, peer: CISN }, flags: tcp.FLAGS.SYN | tcp.FLAGS.ACK, window: 65160, checksum: 0x2c71, options: { mss: 1460, sackPermitted: true, timestamps: [tsS(20), tsC(0)], windowShift: 9 } })] });
  C({ id: 'ack', phase: 'tcp', t: 40, label: 'ACK', sub: 'seq 1 · ack 1 · connection open', tone: 'slate', line: 'dashed', tags: tcpTags,
    title: 'TCP ACK — connection established',
    explain: 'The client acknowledges the server\'s ISN. From the client\'s point of view the connection is open at 1 RTT, and it sends the TLS ClientHello right behind this ACK.',
    why: '40 ms (one RTT) spent and zero application bytes exchanged.',
    views: [tcp.segment({ srcPort: CLIENT.port, dstPort: 443, seq: CISN + 1, ack: SISN + 1, isn: { local: CISN, peer: SISN }, flags: tcp.FLAGS.ACK, window: 502, windowScale: 128, checksum: 0x51d0, options: { timestamps: [tsC(40), tsS(20)] } })],
    apply: st => { st.tcp = 'established'; } });

  // ── TLS 1.3 handshake (plaintext hellos, then encrypted)
  const ch = tls13.clientHello({ host: HOST, alpn: ['h2', 'http/1.1'], seed: 11 });
  cSeq += ch.bytes.length;
  C({ id: 'client-hello', phase: 'tls', t: 40.1, label: 'ClientHello', sub: `SNI ${HOST} · ALPN h2, http/1.1 · x25519`, tone: 'violet', key: true, tags: [{ label: 'TLS 1.3', tone: 'violet' }, { label: 'cleartext', tone: 'amber' }],
    title: 'TLS ClientHello — offers TLS 1.3 and asks for "h2"',
    explain: 'The client proposes TLS 1.3, three AEAD cipher suites and — betting on X25519 — already includes its Diffie-Hellman public key. The ALPN extension lists `h2` first, then `http/1.1`.',
    why: 'ALPN is the entire HTTP/2 negotiation. Hover Extensions → application_layer_protocol_negotiation to see the literal bytes `02 68 32` ("h2").',
    views: [ch], apply: st => { st.tls = 'negotiating'; } });
  const sh = tls13.serverHello({ seed: 21, clientSeed: 11 });
  sSeq += sh.bytes.length;
  S({ id: 'server-hello', phase: 'tls', t: 60, label: 'ServerHello', sub: 'TLS 1.3 · AES_128_GCM · x25519', tone: 'violet', tags: [{ label: 'TLS 1.3', tone: 'violet' }, { label: 'cleartext', tone: 'amber' }],
    title: 'TLS ServerHello — keys agreed',
    explain: 'The server picks TLS_AES_128_GCM_SHA256 and returns its own X25519 public key. Both sides compute the same shared secret and derive handshake keys. Every message after this one is encrypted.',
    why: 'Notice what is missing: the ALPN answer. In TLS 1.3 it moved into the encrypted EncryptedExtensions, so observers cannot see which protocol was chosen.',
    views: [sh], apply: st => { st.tls = 'handshake keys'; st.cipher = 'TLS_AES_128_GCM_SHA256'; } });
  const ccs = tls13.changeCipherSpec(); sSeq += ccs.bytes.length;
  S({ id: 'ccs', phase: 'tls', t: 60.2, label: 'ChangeCipherSpec', sub: 'compatibility only', tone: 'violet', tags: [{ label: 'TLS 1.3', tone: 'violet' }],
    title: 'Dummy ChangeCipherSpec',
    explain: 'A meaningless 6-byte record. TLS 1.3 does not use it; servers send it so that old middleboxes believe they are watching a TLS 1.2 resumption and let the traffic through.',
    why: 'Protocol design bending to deployed network gear ("ossification").', views: [ccs] });
  encryptedHandshake(S({ id: 'encrypted-extensions', phase: 'tls', t: 60.4, label: 'EncryptedExtensions', sub: 'ALPN = "h2" ✓', key: true,
    title: 'EncryptedExtensions — the server says "h2"',
    explain: 'The first encrypted handshake message. Its ALPN extension contains a single protocol: `h2`. Both sides now know the bytes after the handshake will be HTTP/2 frames.',
    why: 'Had the server answered `http/1.1`, the very same connection would carry HTTP/1.1 instead.',
    apply: st => { st.alpn = 'h2'; } }),
  tls13.handshake(8, 'EncryptedExtensions', w => w.len('Extensions length', 2, 'Extensions', () => {
    tls13.extension(w, 0x0000, 'server_name', () => {}, 'Empty = "I used the SNI you sent".');
    tls13.extension(w, 0x0010, 'application_layer_protocol_negotiation', () => w.len('List length', 2, null, () => w.len('Protocol length', 1, null, () => w.raw('Selected protocol', ascii('h2'), '"h2"', 'The server\'s choice — exactly one protocol. From now on this connection speaks HTTP/2.'))), 'ALPN answer.');
  })), 31);
  const LEAF = 1312, INTER = 1180;
  encryptedHandshake(S({ id: 'certificate', phase: 'tls', t: 60.6, label: 'Certificate', sub: `chain for ${HOST} · ${fmt(LEAF + INTER)} B`,
    title: 'Certificate — who the server claims to be',
    explain: 'The server\'s certificate chain: its own leaf certificate for www.example.com and the intermediate CA that signed it. Encrypted in TLS 1.3, so passive observers no longer see which certificate was served.',
    why: 'Usually the largest handshake message — here it spans two TCP segments.' }),
  tls13.handshake(11, 'Certificate', w => {
    w.len('Request context length', 1, null, () => {});
    w.len('Certificate list length', 3, 'Certificate list', () => {
      w.len('Certificate length', 3, null, () => {
        const leaf = w.raw('Leaf certificate (X.509 DER)', [0x30, 0x82, (LEAF - 4) >> 8, (LEAF - 4) & 255, ...prng(LEAF - 4, 41)], `${fmt(LEAF)} bytes`, 'The server\'s own certificate. DER bytes are synthetic; the decoded summary is shown.');
        leaf.info = [['Subject', `CN=${HOST}`], ['SAN', `${HOST}, example.com`], ['Issuer', 'CN=Example Issuing CA R3, O=Example Trust'], ['Valid', '2026-09-14 → 2026-12-13'], ['Public key', 'ECDSA P-256'], ['Signature', 'sha256WithRSAEncryption']];
      });
      w.len('Extensions length', 2, null, () => {});
      w.len('Certificate length', 3, null, () => w.raw('Intermediate CA certificate', [0x30, 0x82, (INTER - 4) >> 8, (INTER - 4) & 255, ...prng(INTER - 4, 42)], `${fmt(INTER)} bytes`, 'Links the leaf to a root CA the browser already trusts. The root itself is not sent.'));
      w.len('Extensions length', 2, null, () => {});
    });
  }), 43);
  encryptedHandshake(S({ id: 'certificate-verify', phase: 'tls', t: 60.8, label: 'CertificateVerify', sub: 'ECDSA P-256 signature',
    title: 'CertificateVerify — proof of the private key',
    explain: 'A signature over the hash of every handshake message so far, made with the certificate\'s private key. Anyone can copy a certificate; only the real server can produce this signature.',
    why: 'Because it covers the whole transcript, it also proves nobody tampered with the cleartext hello messages.' }),
  tls13.handshake(15, 'CertificateVerify', w => { w.u16('Signature algorithm', 0x0403, '0x0403 ecdsa_secp256r1_sha256'); w.len('Signature length', 2, null, () => w.raw('Signature', [0x30, 0x45, 0x02, 0x21, 0x00, ...prng(32, 52), 0x02, 0x20, ...prng(32, 53)], '71 bytes (DER ECDSA r, s)', 'ECDSA signature over "TLS 1.3, server CertificateVerify" + the transcript hash.')); }), 51);
  encryptedHandshake(S({ id: 'server-finished', phase: 'tls', t: 61, label: 'Finished', sub: 'server handshake done',
    title: 'Server Finished',
    explain: 'An HMAC over the entire handshake. After this the server could already send application data ("0.5-RTT data") before hearing back from the client.',
    why: 'Server flight complete: ServerHello through Finished leave together in one burst.' }),
  tls13.handshake(20, 'Finished', w => w.raw('Verify data', prng(32, 61), '32 bytes (HMAC-SHA256)', 'HMAC over the transcript with a key derived from the handshake secret.')), 62);
  encryptedHandshake(C({ id: 'client-finished', phase: 'tls', t: 81, label: 'Finished', sub: 'TLS done · 2 RTT total',
    title: 'Client Finished — secure channel ready',
    explain: 'The client verified the certificate chain, the signature and the server\'s Finished, then sends its own. Application traffic keys are now active in both directions.',
    why: 'TLS 1.3 needed one round trip (TLS 1.2 needed two). Total so far: 2 RTT = 80 ms before the first HTTP byte.',
    apply: st => { st.tls = 'established'; } }),
  tls13.handshake(20, 'Finished', w => w.raw('Verify data', prng(32, 71), '32 bytes (HMAC-SHA256)', 'The client\'s HMAC over the transcript.')), 72);

  // ── HTTP/2 client preface + requests
  { const p = http2.preface();
    carry(C({ id: 'preface', phase: 'requests', t: 81.1, label: 'Preface magic', sub: 'PRI * HTTP/2.0 …', tone: 'teal', tags: [{ label: 'HTTP/2', tone: 'teal' }],
      title: 'HTTP/2 connection preface',
      explain: 'Even though ALPN already agreed on h2, the client must open with this fixed 24-byte string, immediately followed by a SETTINGS frame.',
      why: 'Read the hex dump\'s ASCII column: "PRI * HTTP/2.0 … SM". Spelling out PRI-SM is widely read as a nod to the 2013 PRISM revelations.',
      views: [p.view], apply: st => { st.h2 = 'preface sent'; } }), 24, 'HTTP/2 connection preface', '24 B'); }
  frameEvent(C({ id: 'client-settings', phase: 'requests', t: 81.2, label: 'SETTINGS', sub: 'stream 0 · table 64K · push off · window 6M',
    title: 'Client SETTINGS — "here are my limits"',
    explain: 'The client declares how the server must talk to it: a 64 KiB HPACK table, no server push, a 6 MiB receive window for every stream, and a 256 KiB header-list limit.',
    why: 'SETTINGS are declarations, not negotiations. Each side announces its own limits; the peer must obey them once it has seen and acknowledged the frame.',
    apply: st => { st.cset = 'sent'; } }), 4, 0, 0, http2.settingsPayload([[1, 65536], [2, 0], [4, 6291456], [6, 262144]]));
  frameEvent(C({ id: 'client-window-update', phase: 'requests', t: 81.3, label: 'WINDOW_UPDATE', sub: 'stream 0 · +15,663,105',
    title: 'Connection-level WINDOW_UPDATE',
    explain: 'Flow control exists per stream **and** for the whole connection. The connection window always starts at 65,535 bytes and SETTINGS cannot change it, so the client immediately grows it by 15,663,105 to 15 MiB.',
    why: 'Without this, the server could send at most 64 KiB in total across all streams before stalling.',
    apply: st => { st.connWin += 15663105; } }), 8, 0, 0, w => w.u32('Window size increment', 15663105, `+${fmt(15663105)}`, 'Reserved bit + 31-bit increment. 65,535 + 15,663,105 = 15,728,640 bytes (15 MiB).'));

  const requests = [
    { sid: 1, path: '/index.html', accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', t: 81.4 },
    { sid: 3, path: '/app.js', accept: '*/*', t: 81.5 },
    { sid: 5, path: '/style.css', accept: 'text/css,*/*;q=0.1', t: 81.6 },
  ];
  for (const r of requests) {
    const first = r.sid === 1;
    frameEvent(C({ id: `request-${r.sid}`, phase: 'requests', t: r.t, label: 'HEADERS', sub: `stream ${r.sid} · GET ${r.path} · END_STREAM`, key: first,
      title: `Request on stream ${r.sid}: GET ${r.path}`,
      explain: first
        ? 'The first request opens stream 1. HTTP/1.1\'s request line becomes pseudo-headers (`:method`, `:scheme`, `:authority`, `:path`) and everything is HPACK-compressed. `:path /index.html` is static-table entry #5, so it costs one byte.'
        : `A new request on brand-new stream ${r.sid} — same connection, without waiting for any response. HPACK's dynamic table now remembers :authority, accept-encoding, accept-language and the ${UA.length}-byte user-agent from stream 1, so each costs a single byte.`,
      why: first
        ? 'The client did not wait for the server\'s SETTINGS — requests may follow the preface immediately, saving a round trip. GET has no body, so END_STREAM is set and stream 1 is half-closed from the client\'s side.'
        : 'This is multiplexing. HTTP/1.1 would need a second TCP+TLS connection (another 2 RTT) or would wait for response 1 to finish.',
      apply: st => { st.streams[r.sid] = { path: r.path, state: 'half-closed (local)', got: 0, total: 0, held: 0 }; } }),
    1, http2.F.END_STREAM | http2.F.END_HEADERS, r.sid,
    w => hpC.encode(w, [[':method', 'GET'], [':scheme', 'https'], [':authority', HOST], [':path', r.path], ['accept', r.accept], ['accept-encoding', 'gzip, deflate, br, zstd'], ['accept-language', 'en-US,en;q=0.9'], ['user-agent', UA]]));
  }

  // ── Server preface + multiplexed responses
  frameEvent(S({ id: 'server-settings', phase: 'responses', t: 100.8, label: 'SETTINGS', sub: 'stream 0 · max 128 streams',
    title: 'Server SETTINGS — the server preface',
    explain: 'The server\'s first frame must be SETTINGS. It allows up to 128 concurrent streams from this client and declares its own receive window and maximum frame size.',
    why: 'The client already sent three requests without seeing these limits — it may assume protocol defaults until this frame arrives.',
    apply: st => { st.sset = 'received'; } }), 4, 0, 0, http2.settingsPayload([[3, 128], [4, 65536], [5, 16777215]]));
  frameEvent(S({ id: 'server-settings-ack', phase: 'responses', t: 100.9, label: 'SETTINGS', sub: 'ACK · stream 0',
    title: 'Server acknowledges the client\'s SETTINGS',
    explain: 'An empty SETTINGS frame with the ACK flag tells the client its settings (64 KiB HPACK table, 6 MiB windows, push disabled) are now in force.',
    why: 'Only after this ACK may the server\'s HPACK encoder use the larger 64 KiB table.',
    apply: st => { st.cset = 'acknowledged'; } }), 4, http2.F.ACK, 0);

  const RESP = {
    3: { kind: 'js', ctype: 'text/javascript; charset=utf-8', size: 9600, cache: 'public, max-age=31536000, immutable' },
    1: { kind: 'html', ctype: 'text/html; charset=utf-8', size: 18244, cache: 'no-cache' },
    5: { kind: 'css', ctype: 'text/css; charset=utf-8', size: 2310, cache: 'public, max-age=31536000, immutable' },
  };
  const responseHeaders = (sid, t) => {
    const r = RESP[sid];
    return frameEvent(S({ id: `response-${sid}`, phase: 'responses', t, label: 'HEADERS', sub: `stream ${sid} · :status 200 · ${r.ctype.split(';')[0]}`,
      title: `Response headers on stream ${sid}`,
      explain: sid === 3
        ? 'Responses may come back in any order. app.js was ready first, so stream 3 answers before stream 1. `:status 200` is static-table entry #8 — one byte.'
        : `Response headers for stream ${sid}. The server's own HPACK encoder learned \`date\` and \`server\` from the stream-3 response, so they now cost one byte each.`,
      why: 'HPACK state is per direction: the client→server and server→client dynamic tables are completely independent.',
      apply: st => Object.assign(st.streams[sid], { status: '200', ctype: r.ctype.split(';')[0], total: r.size }) }),
    1, http2.F.END_HEADERS, sid,
    w => hpS.encode(w, [[':status', '200'], ['content-type', r.ctype], ['content-length', String(r.size)], ['cache-control', r.cache], ['date', 'Mon, 02 Nov 2026 14:03:27 GMT'], ['server', 'nginx']]));
  };
  const offset = { 1: 0, 3: 0, 5: 0 };
  const data = (sid, n, end, t, id) => {
    const r = RESP[sid]; const chunk = body(r.kind, r.size).slice(offset[sid], offset[sid] + n); offset[sid] += n;
    return frameEvent(S({ id, phase: 'responses', t, label: 'DATA', sub: `stream ${sid} · ${fmt(n)} B${end ? ' · END_STREAM' : ''}`,
      title: `Body bytes for stream ${sid}${end ? ' (final)' : ''}`,
      explain: `${fmt(n)} bytes of ${{ html: 'HTML', js: 'JavaScript', css: 'CSS' }[r.kind]} tagged with stream ${sid}. ${end ? `END_STREAM marks the end of the response; stream ${sid} is now closed.` : 'More DATA for this stream follows later, with other streams\' frames in between.'}`,
      why: 'Every DATA payload byte is charged against both this stream\'s window (6,291,456 to start) and the connection window (15,728,640).',
      apply: st => { const s = st.streams[sid]; s.got += n; st.connWin -= n; if (end) s.state = 'closed'; } }),
    0, end ? http2.F.END_STREAM : 0, sid, w => { w.raw('Data', chunk, `${fmt(n)} bytes`, 'Opaque application bytes — here, part of the response body.'); });
  };
  responseHeaders(3, 101.0);
  data(3, 6000, false, 101.1, 'data3-a');
  responseHeaders(1, 101.2);
  const big = data(1, 12288, false, 101.3, 'data1-a');
  const r5 = responseHeaders(5, 101.4);
  const d5 = data(5, 2310, true, 101.5, 'data5-a');
  const d3 = data(3, 3600, true, 101.6, 'data3-b');
  const d1 = data(1, 5956, true, 101.7, 'data1-b');

  const ackSettings = () => frameEvent(C({ id: 'client-settings-ack', phase: 'responses', t: 121, label: 'SETTINGS', sub: 'ACK · stream 0',
    title: 'Client acknowledges the server\'s SETTINGS',
    explain: 'The server preface arrived at 120.8 ms; the client ACKs it. Both sides now operate under each other\'s declared limits.',
    why: loss ? 'This frame travels client → server, a separate byte stream, so the loss in the other direction does not block it.' : 'Connection bookkeeping finishes in parallel with — not before — the actual requests.',
    apply: st => { st.sset = 'acknowledged'; } }), 4, http2.F.ACK, 0);

  if (!loss) ackSettings();
  else {
    ackSettings();
    big.fate = 'lost';
    big.fateNote = `Segment 1 of ${big.wire.segs} carrying this TLS record (TCP seq ${fmt(big.wire.seq - SISN)}–${fmt(big.wire.seq - SISN + MSS)}) is dropped by a router. The other ${big.wire.segs - 1} segments arrive.`;
    big.sub = 'stream 1 · 12,288 B · 1 segment lost';
    for (const e of [big, r5, d5, d3, d1]) {
      if (e !== big) { e.fate = 'held'; e.fateNote = `These bytes reached the client's kernel, but TCP delivers bytes strictly in order. They wait behind the missing segment of stream 1's DATA frame — even though this frame belongs to stream ${e.stream}.`; }
      const real = e.apply; const size = e.label === 'DATA' ? e.payloadLength : 0;
      e.apply = st => { st.pending.push(real); st.heldBytes += e.wire.rec; st.streams[e.stream].held += size; };
    }
    const holeL = big.wire.seq, holeR = holeL + MSS, highest = sSeq;
    add({ id: 'dup-acks', phase: 'loss', from: 'client', to: 'server', t: 122, arrive: 142, label: 'ACK ×3 (dup) + SACK', sub: `ack ${fmt(holeL - SISN)} · have ${fmt(holeR - SISN)}–${fmt(highest - SISN)}`, tone: 'red', line: 'dashed', tags: tcpTags,
      title: 'Duplicate ACKs report the hole',
      explain: 'Segments after the gap keep arriving, but TCP can only acknowledge bytes in order. The client repeats the same ACK number — the start of the missing segment — while its SACK option reports which later bytes it already holds.',
      why: 'Three duplicate ACKs trigger *fast retransmit*, so the sender does not wait for a full retransmission timeout (≥ 200 ms).',
      views: [tcp.segment({ srcPort: CLIENT.port, dstPort: 443, seq: cSeq, ack: holeL, isn: { local: CISN, peer: SISN }, flags: tcp.FLAGS.ACK, window: 501, windowScale: 128, checksum: 0x0a77, options: { timestamps: [tsC(122), tsS(101)], sack: [[holeR, highest]] }, note: 'One of three identical duplicate ACKs.' })] });
    add({ id: 'retransmit', phase: 'loss', from: 'server', to: 'client', t: 142, arrive: 162, label: 'Retransmission', sub: `seq ${fmt(holeL - SISN)} · ${fmt(MSS)} B · releases 5 frames`, tone: 'red', line: 'dashed', key: true, tags: tcpTags,
      title: 'Fast retransmit — and everything is released at once',
      explain: `The server resends only the missing ${fmt(MSS)} bytes. When they arrive, the client's TCP stack finally has a contiguous byte stream and hands all the buffered bytes to TLS and HTTP/2 in one burst.`,
      why: 'Stream 5\'s response was complete at 121.5 ms but unusable until 162 ms, though none of its bytes were lost. That is **TCP head-of-line blocking**, and HTTP/2 multiplexing cannot escape it. HTTP/3 runs over QUIC, where loss on one stream does not stall the others.',
      views: [tcp.segment({ srcPort: 443, dstPort: CLIENT.port, seq: holeL, ack: cSeq, isn: { local: SISN, peer: CISN }, flags: tcp.FLAGS.ACK | tcp.FLAGS.PSH, window: 509, windowScale: 512, checksum: 0x7e12, options: { timestamps: [tsS(142), tsC(122)] }, payloadLength: MSS, payloadNote: 'Identical to the bytes of the lost segment.' })],
      apply: st => { st.pending.forEach(f => f(st)); st.pending = []; st.heldBytes = 0; for (const s of Object.values(st.streams)) s.held = 0; } });
  }

  // ── Keepalive and shutdown
  const ping = prng(8, 81);
  frameEvent(C({ id: 'ping', phase: 'close', t: 2000, label: 'PING', sub: 'stream 0 · 8 opaque bytes',
    title: 'PING — is the connection still alive?',
    explain: 'Either side may send PING with 8 arbitrary bytes; the peer must echo them back with the ACK flag, at high priority. Browsers use this to measure RTT and to detect dead connections.',
    why: 'Long-lived connections are the point of HTTP/2: one warm connection is reused for every later request to this origin.' }),
  6, 0, 0, w => w.raw('Opaque data', ping, '8 bytes', 'Any value — typically a timestamp or counter so the sender can match the reply.'));
  frameEvent(S({ id: 'ping-ack', phase: 'close', t: 2020, label: 'PING', sub: 'ACK · same 8 bytes echoed',
    title: 'PING ACK', explain: 'The server echoes the exact same 8 bytes with the ACK flag. The client measures RTT = 40 ms.',
    why: 'Compare the opaque bytes with the previous PING — identical by rule.', apply: st => { st.rtt = '40 ms (PING)'; } }),
  6, http2.F.ACK, 0, w => w.raw('Opaque data', ping, '8 bytes (echo)', 'Must equal the payload of the PING being acknowledged.'));
  frameEvent(S({ id: 'goaway', phase: 'close', t: 65000, label: 'GOAWAY', sub: 'last stream 5 · NO_ERROR · idle',
    title: 'GOAWAY — graceful shutdown',
    explain: 'After a period of inactivity the server closes politely. `last_stream_id = 5` promises that streams 1–5 were processed; any higher-numbered stream would have to be retried on a new connection.',
    why: 'GOAWAY lets servers restart or rebalance without failing in-flight requests — clients know exactly what is safe to retry.',
    apply: st => { st.h2 = 'GOAWAY received'; } }),
  7, 0, 0, w => { w.u32('Last stream ID', 5, '5', 'Highest client-initiated stream the server processed or may still process.'); w.u32('Error code', 0, '0x0 NO_ERROR', 'A graceful close, not a failure.'); w.raw('Additional debug data', ascii('idle timeout'), '"idle timeout"', 'Optional free-form diagnostic text.'); });

  E.sort((a, b) => a.t - b.t);

  const delivered = loss ? 162 : Math.max(...E.filter(e => e.phase === 'responses' && e.from === 'server').map(e => e.arrive));
  const cssReady = loss ? 162 : d5.arrive;
  const wireBytes = ch.bytes.length + sh.bytes.length + ccs.bytes.length + E.reduce((a, e) => a + (e.wire?.rec ?? 0), 0);
  // Protocol terms belong to this connection, not to a global dictionary.
  const terms = [
    ['tcp', 'TCP', 'A reliable, ordered byte-stream transport. Missing bytes delay delivery of later bytes even when they contain another HTTP/2 stream.', 4],
    ['tls', 'TLS 1.3', 'The security protocol protecting this connection with authentication and encryption. Handshake bytes and encrypted records are synthetic in this model.', 2],
    ['alpn', 'ALPN', 'Application-Layer Protocol Negotiation selects an application protocol during TLS. The value h2 selects HTTP/2 here.', 3],
    ['http2', 'HTTP/2', 'A framing of HTTP semantics that allows concurrent request/response streams on one connection. It does not remove TCP ordering delays.', 0],
    ['stream', 'Stream', 'An independent bidirectional exchange of HTTP/2 frames identified by a stream ID. Stream zero carries connection control, not a request.', 0],
    ['frame', 'Frame', 'The basic HTTP/2 message unit: a nine-byte header followed by a typed payload. Its stream ID associates it with an exchange or connection control.', 0],
    ['hpack', 'HPACK', 'HTTP/2 field compression uses indexed entries and literals with a shared decoding context per direction. It compresses headers, not response bodies.', 1],
    ['flow-control', 'Flow-control window', 'The remaining DATA allowance, tracked for the connection and individual streams. WINDOW_UPDATE increases the allowance; it is separate from TCP flow control.', 0],
    ['head-of-line', 'Head-of-line blocking', 'Later received TCP bytes wait for a missing earlier segment before delivery. Several HTTP/2 streams can therefore stall behind one gap.', 4],
  ].map(([id, name, definition, source]) => ({ id, name, definition, category: 'Connection anatomy', sourceRefs: [source] }));
  const intros = {
    syn: '[[term:tcp|TCP]] supplies a reliable ordered byte stream. The browser starts its handshake before any HTTP request; a missing byte later can hold up several requests.',
    'client-hello': '[[term:tls|TLS]] protects the connection. [[term:alpn|ALPN]] offers application protocols; h2 means [[term:http2|HTTP/2]]. The ClientHello is still visible before encryption begins.',
    'encrypted-extensions': 'The server selects h2 through [[term:alpn|ALPN]]. Encrypted handshake messages confirm the settings; the synthetic record view shows their wire envelope.',
    preface: '[[term:http2|HTTP/2]] splits exchanges into [[term:frame|frames]]. A [[term:stream|stream]] identifies one exchange, letting several requests share this connection.',
    'client-settings': 'A [[term:frame|frame]] has a nine-byte header plus its payload. SETTINGS uses stream zero for connection control, including the allowed header-table size.',
    'client-window-update': 'A [[term:flow-control|flow-control window]] limits DATA bytes. This connection-level update increases the allowance; it does not acknowledge a response.',
    'request-1': '[[term:hpack|HPACK]] compresses HTTP headers using literals and indexed table entries. Request [[term:stream|streams]] 1, 3 and 5 can run concurrently; response bodies are not HPACK compressed.',
    'dup-acks': '[[term:head-of-line|Head-of-line blocking]] means later TCP bytes wait behind a gap. Other streams have arrived at TCP but cannot yet reach HTTP/2.',
    retransmit: 'The missing segment is retransmitted. Filling the TCP gap releases held frames across streams; [[term:http2|HTTP/2]] multiplexing did not bypass TCP ordering.',
  };
  const annotate = nodes => { for (const f of nodes) { const termId = { 'Stream identifier': 'stream', Length: 'frame', 'Header block fragment': 'hpack', 'Window size increment': 'flow-control' }[f.name]; if (termId) f.termId = termId; if (f.children) annotate(f.children); } };
  for (const e of E) {
    const termId = e.phase === 'tcp' ? 'tcp' : e.phase === 'tls' ? 'tls' : e.phase === 'loss' || e.fate ? 'head-of-line' : 'frame';
    const usages = [{ termId, purpose: e.fate ? 'Distinguish network arrival from application delivery.' : 'Locate this event in the connection.', example: `${e.label} at ${e.t} ms${e.arrive === undefined ? '' : `; arrival ${e.arrive} ms`}.` }];
    if (e.stream !== undefined) usages.push({ termId: 'stream', purpose: e.stream ? 'Associate frames with this exchange.' : 'Connection control has no request stream.', example: `stream ${e.stream}; ${e.views[0].bytes.length} frame bytes.` });
    if (e.tables?.length) usages.push({ termId: 'hpack', purpose: 'Read the actual compression table after this header block.', example: `${e.tables[0].rows.length} displayed table rows.` });
    if (e.id === 'client-hello' || e.id === 'encrypted-extensions') usages.push({ termId: 'alpn', example: e.id === 'client-hello' ? 'Offered: h2, http/1.1.' : 'Selected: h2.' });
    if (e.id === 'preface' || e.id === 'retransmit') usages.push({ termId: 'http2', example: 'Request streams 1, 3 and 5 share one connection.' });
    if (e.label === 'WINDOW_UPDATE') usages.push({ termId: 'flow-control', example: e.sub });
    e.learning = { ...(intros[e.id] ? { summary: intros[e.id] } : {}), changes: [e.fate === 'lost' ? `This segment is lost; later TCP bytes wait for recovery.` : e.fate === 'held' ? `These received bytes remain held behind the TCP gap; HTTP/2 state has not advanced for this frame.` : e.id === 'retransmit' ? `Retransmitting ${MSS} bytes releases the held frames and their pending state updates.` : e.stream !== undefined ? `${e.from} sends ${e.label} on stream ${e.stream}: ${e.views[0].bytes.length} frame bytes, including a nine-byte header.` : `${e.from} sends ${e.label}; ${e.views.reduce((n, v) => n + v.bytes.length, 0)} bytes are available for inspection.`], terms: usages };
    // A Length in a TLS record is not an HTTP/2 frame length. Restrict
    // semantic field bindings to the actual decrypted frame view.
    for (const v of e.views) if (v.title === 'HTTP/2 frame (decrypted)') annotate(v.root.children);
  }
  return {
    teaching: { terms, participants: [
      { id: 'browser', name: 'Your browser', role: 'HTTP client', purpose: 'Loads the page, JavaScript and CSS using three [[term:stream|streams]] on one protected connection.', technicalName: `${CLIENT.ip}:${CLIENT.port}`, binding: { kind: 'protocol', actorId: 'client' } },
      { id: 'web-server', name: 'Example web server', role: 'HTTP server', purpose: 'Negotiates [[term:http2|HTTP/2]], interleaves responses and shares connection-level limits with the browser.', technicalName: `${SERVER.ip}:${SERVER.port}`, binding: { kind: 'protocol', actorId: 'server' } },
    ] },
    actors: [{ id: 'client', label: 'Client · browser', detail: `${CLIENT.ip}:${CLIENT.port}` }, { id: 'server', label: `Server · ${HOST}`, detail: `${SERVER.ip}:${SERVER.port}` }],
    phases: [
      { id: 'tcp', label: 'TCP handshake', blurb: 'reliable byte stream · 1 RTT' },
      { id: 'tls', label: 'TLS 1.3 handshake', blurb: 'keys + ALPN picks "h2" · 1 RTT', tone: 'violet' },
      { id: 'requests', label: 'Client preface + 3 requests', blurb: 'sent back-to-back, no waiting', tone: 'teal' },
      { id: 'responses', label: 'Multiplexed responses', blurb: 'frames from 3 streams interleave', tone: 'teal' },
      { id: 'loss', label: 'Loss recovery', blurb: 'TCP head-of-line blocking', tone: 'red' },
      { id: 'close', label: 'Keepalive + shutdown', blurb: 'PING, GOAWAY' },
    ],
    events: E,
    stats: [
      { label: 'TCP open', value: '40 ms', note: '1 RTT' },
      { label: 'TLS ready', value: '80 ms', note: '2 RTT' },
      { label: 'Requests sent', value: '81.4–81.6 ms', note: '3 streams, 1 connection' },
      { label: 'style.css usable', value: `${cssReady} ms`, note: loss ? 'blocked by another stream\'s loss' : 'stream 5 complete', tone: loss ? 'red' : undefined },
      { label: 'All responses', value: `${delivered} ms`, note: loss ? `+${(162 - 121.7).toFixed(1)} ms from one lost segment` : '≈ 3 RTT', tone: loss ? 'red' : undefined },
      { label: 'Bytes on the wire', value: fmt(wireBytes), note: 'excluding pure ACKs' },
    ],
    legend: [{ label: 'TCP', tone: 'slate' }, { label: 'TLS', tone: 'violet' }, { label: 'HTTP/2 connection (stream 0)', tone: 'teal' }, { label: 'Stream 1', tone: 'blue' }, { label: 'Stream 3', tone: 'orange' }, { label: 'Stream 5', tone: 'green' }],
    state: {
      init: () => ({ tcp: 'closed', tls: '—', cipher: '—', alpn: '—', h2: '—', cset: '—', sset: '—', connWin: 65535, rtt: '—', streams: {}, pending: [], heldBytes: 0 }),
      panel: st => ({
        facts: [
          { label: 'TCP', value: st.tcp }, { label: 'TLS', value: st.tls }, { label: 'Cipher', value: st.cipher }, { label: 'ALPN', value: st.alpn, tone: st.alpn === 'h2' ? 'teal' : undefined },
          { label: 'Client SETTINGS', value: st.cset }, { label: 'Server SETTINGS', value: st.sset }, { label: 'Conn. receive window', value: `${fmt(st.connWin)} B` }, { label: 'RTT', value: st.rtt },
        ],
        tracks: [1, 3, 5].map(id => {
          const s = st.streams[id];
          if (!s) return { label: `Stream ${id}`, detail: '—', status: 'idle', tone: STREAM_TONE[id] };
          return { label: `Stream ${id}`, detail: `GET ${s.path}${s.status ? ` → ${s.status} ${s.ctype}` : ''}`, status: s.state, statusTone: s.state === 'closed' ? 'green' : 'blue', tone: STREAM_TONE[id], progress: { value: s.got, total: s.total, held: s.held } };
        }),
        alert: st.heldBytes ? { tone: 'amber', text: `⏸ ${fmt(st.heldBytes)} bytes are sitting in the client's TCP receive buffer, waiting for one missing segment.` } : undefined,
      }),
    },
  };
}

/** Shared cuts use actual transport arrival, including retransmission at 162 ms. */
export const cuts={'before-gap':121.2,'later-arrivals':142,'recovered':162};
export const controls=[control('loss','Lost TCP segment',['none','stream1-segment1']),control('moment','Connection moment',Object.keys(cuts),'steps')];
export const initial={loss:'stream1-segment1',moment:'later-arrivals'};
export function model(lib,scenario='baseline',options={}){
 const raw=build({lib,scenario}),m=replay(raw,options);
 const at=options.cut??Infinity;
 const reached=raw.events.filter(e=>e.from==='server'&&e.wire&&(options.arrival?(e.arrive??e.t)<=at:m.events.some(x=>x.id===e.id)));
 const hole=raw.events.find(e=>e.id==='data1-a');
 const gap=scenario==='loss'&&reached.includes(hole)&&m.snapshot.heldBytes>0;
 const clearRecords=m.events.filter(e=>e.id==='server-hello'||e.id==='ccs').reduce((n,e)=>n+e.views[0].bytes.length,0);
 const transmitted=clearRecords+reached.reduce((n,e)=>n+e.wire.rec,0);
 m.transport={received:transmitted-(gap?1448:0),held:Math.max(0,m.snapshot.heldBytes-(gap?1448:0)),deliverable:transmitted-m.snapshot.heldBytes,gapBytes:gap?1448:0,missingRange:gap?[hole.wire.seq,hole.wire.seq+1448]:null,cut:Number.isFinite(at)?at:null};
 return m;
}
export function exploreModel(lib,input){checked(input,{loss:['none','stream1-segment1'],moment:Object.keys(cuts)});return model(lib,input.loss==='none'?'baseline':'loss',{arrival:true,cut:cuts[input.moment]});}
