import {replay,checked,control} from '../network-support.mjs';
// A voice call: RTP provides media timing; UDP transports independent datagrams.
const AUDIO = { clock: 8000, frameMs: 20, count: 5, seq: 31240, timestamp: 2984000, ssrc: 0x4a17c208 };
const NET = { start: 1, delay: 25, playout: 60, lateDelay: 90 };
const SRC = { ip: '192.0.2.10', port: 49170 };
const DST = { ip: '198.51.100.20', port: 5004 };
const SAMPLES = AUDIO.clock * AUDIO.frameMs / 1000;

export const meta = {
  kit: 'protocol', id: 'udp',
  title: 'UDP in a voice call: keep the conversation moving',
  summary: `Follow ${AUDIO.count} short audio packets from Maya to Noah. Inspect UDP's header, then see what the calling app does when a packet is lost or misses its playback deadline.`,
  audience: 'Networking beginners who know that apps send packets between IP addresses.',
  misconception: 'UDP guarantees fast delivery, puts packets in order, or automatically resends missing audio.',
  scenarios: [
    { id: 'smooth', label: 'Clear call', description: 'How does a short piece of speech become independent UDP datagrams?' },
    { id: 'loss', label: 'One packet lost', description: 'Can later audio play when an earlier packet never arrives?', tone: 'red', focus: 'play-2' },
    { id: 'late', label: 'Reordered and too late', description: 'What happens when a packet arrives after newer packets and its playback deadline?', tone: 'amber', focus: 'receive-2' },
  ],
  intro: {
    heading: 'Why a call can glitch without stopping',
    body: `Imagine Maya saying hello to Noah. The app sends one ${AUDIO.frameMs} ms audio chunk at a time. UDP carries each chunk independently; RTP inside the payload identifies its place in the conversation. Noah's app uses a short buffer and a playback clock.`,
    bullets: [
      'Click an arrow to inspect Source Port, Destination Port, Length and Checksum.',
      'Follow receiver notes to see arrival, buffering and playback as separate actions.',
      'Compare lost audio with audio that reaches the app too late to be useful.',
    ],
  },
  assumptions: [
    'A fictional, already-established, one-way RTP/AVP voice session over IPv4; addresses are documentation fixtures. Signaling, DNS, NAT traversal, RTCP and the reverse audio direction are outside this short excerpt.',
    `PCMU mono at ${AUDIO.clock} Hz: ${SAMPLES} one-byte samples per ${AUDIO.frameMs} ms chunk. Seeded codewords are synthetic fixtures, not recorded speech; this page does not play sound.`,
    'Plain RTP makes fields inspectable. Encryption/authentication such as SRTP and its setup are omitted; this is not a production call-security design.',
    `Time zero follows capture of the first chunk. Packets leave every ${AUDIO.frameMs} ms; ordinary one-way delay is ${NET.delay} ms. Packet 2 is dropped in loss, or delayed ${NET.lateDelay} ms in late. Other delays are fixed.`,
    `Playback is scheduled ${NET.playout} ms after each chunk is sent, using a shared illustrative clock. This fixed buffer, late discard and silence substitution are chosen app policies, not requirements of UDP or RTP.`,
    'No application retransmission, FEC, duplicate packets, corruption, congestion or fragmentation is modeled. Real media apps can add recovery and congestion control; UDP itself supplies neither.',
    'UDP checksum is computed over the IPv4 pseudo-header, UDP header and RTP payload. IPv4 and link headers are outside the byte view and byte totals; the pseudo-header is checksum input, not transmitted UDP bytes.',
    'RTP sequence number, timestamp and SSRC start at fixed teaching values; real implementations choose randomized initial identifiers. The excerpt starts mid-talkspurt, so the marker bit remains zero.',
    'Send arrows update only sender counts. Local receiver events update arrival and playback state at their actual times; a missing-packet deadline does not tell the sender whether a datagram was lost or delayed.',
  ],
  sources: [
    { title: 'RFC 768 — UDP fields, checksum and delivery semantics', url: 'https://www.rfc-editor.org/rfc/rfc768.html' },
    { title: 'RFC 3550 §§2.1, 5.1 — RTP audio, sequence numbers and timestamps', url: 'https://www.rfc-editor.org/rfc/rfc3550.html#section-5.1' },
    { title: 'RFC 3551 §§4.5.14, 6 — PCMU sample format, payload type 0 and 8000 Hz clock', url: 'https://www.rfc-editor.org/rfc/rfc3551.html#section-4.5.14' },
  ],
};

export default function build({ scenario, lib, packet2Delay, playout }) {
  const NET = { start: 1, delay: 25, playout: playout ?? 60, lateDelay: packet2Delay ?? 90 };
  const { Writer, prng, fmt, hex } = lib.bytes;
  const E = [];
  const add = e => E.push(e);

  // RFC 768 Internet checksum, including the IP pseudo-header. A computed zero
  // is represented as 0xffff, because a transmitted zero means "no checksum".
  function checksum(bytes) {
    let sum = 0;
    for (let i = 0; i < bytes.length; i += 2) sum += (bytes[i] << 8) | (bytes[i + 1] ?? 0);
    while (sum >>> 16) sum = (sum & 0xffff) + (sum >>> 16);
    return (~sum & 0xffff) || 0xffff;
  }

  const packets = Array.from({ length: AUDIO.count }, (_, i) => {
    const seq = (AUDIO.seq + i) & 0xffff;
    const timestamp = (AUDIO.timestamp + i * SAMPLES) >>> 0;
    const send = NET.start + i * AUDIO.frameMs;
    const deadline = send + NET.playout;
    const lost = scenario === 'loss' && i === 1;
    const arrival = send + (scenario === 'late' && i === 1 ? NET.lateDelay : NET.delay);
    const rtp = Writer();
    rtp.group('RTP fixed header', 'RTP/AVP', w => {
      w.u8('V / P / X / CC', 0x80, 'V=2, P=0, X=0, CC=0', 'Packed bits: version, padding flag, extension flag and CSRC count.');
      w.u8('M / PT', 0, 'M=0, PT=0 (PCMU)', 'Marker bit and 7-bit payload type; PCMU has static payload type 0 in RTP/AVP.');
      w.u16('Sequence number', seq, String(seq), 'RTP increments this per packet so the receiver can detect gaps and reorder arrivals; it is not a UDP field.');
      w.u32('Timestamp', timestamp, fmt(timestamp), `Sampling instant of the first sample; advances by ${SAMPLES} ticks per chunk at ${AUDIO.clock} Hz.`);
      w.u32('SSRC', AUDIO.ssrc, hex(AUDIO.ssrc, 8), 'Synchronization source identifier for this audio source.');
    }, 'Fixed header; this excerpt has no CSRC list, extension or padding.');
    const rtpHeaderSize = rtp.pos;
    rtp.raw('PCMU payload', prng(SAMPLES, seq), `${SAMPLES} samples = ${AUDIO.frameMs} ms`, 'One 8-bit G.711 mu-law codeword per sample; these deterministic bytes are synthetic audio.');

    const udpHeaderSize = 4 * 2;
    const length = udpHeaderSize + rtp.bytes.length;
    const pseudo = Writer();
    pseudo.raw('Source address', SRC.ip.split('.').map(Number), SRC.ip, 'IPv4 source address used in the UDP checksum calculation.');
    pseudo.raw('Destination address', DST.ip.split('.').map(Number), DST.ip, 'IPv4 destination address used in the UDP checksum calculation.');
    pseudo.u8('Zero', 0, '0', 'Reserved zero octet in the pseudo-header.');
    pseudo.u8('Protocol', 17, '17 (UDP)', 'IP protocol number identifying UDP.');
    pseudo.u16('UDP length', length, `${length} bytes`, 'Same header-plus-payload length as the UDP Length field.');

    const udp = Writer();
    udp.group('UDP header', `${udpHeaderSize} bytes`, w => {
      w.u16('Source Port', SRC.port, String(SRC.port), 'Sending application port on Maya\'s host.');
      w.u16('Destination Port', DST.port, String(DST.port), 'Receiving socket port on Noah\'s host; IP selects the host, this port selects the endpoint.');
      w.u16('Length', length, `${length} bytes`, `Entire UDP datagram: ${udpHeaderSize}-byte header plus ${rtp.bytes.length}-byte RTP packet.`);
      w.u16('Checksum', 0, '', 'One\'s-complement checksum over the IPv4 pseudo-header, UDP header and all payload bytes; detects corruption, does not repair loss.');
    }, 'Exactly four fields; no sequence number, acknowledgment number or playback timestamp.');
    udp.raw('Data', rtp.bytes, `${rtp.bytes.length} bytes of RTP`, 'UDP treats these as opaque application data; expand the separate RTP view to decode them.');
    const sum = checksum([...pseudo.bytes, ...udp.bytes]);
    const checksumNode = udp.root.children[0].children[3];
    udp.bytes[checksumNode.start] = sum >>> 8;
    udp.bytes[checksumNode.start + 1] = sum & 0xff;
    checksumNode.value = hex(sum, 4);
    return { i, seq, timestamp, send, deadline, arrival, lost, length, udpHeaderSize, rtpHeaderSize,
      views: [
        udp.view(`UDP datagram ${i + 1}`, `Complete transmitted UDP bytes, including RTP; checksum ${hex(sum, 4)} is computed, not a placeholder.`),
        rtp.view('Inside UDP Data: RTP + PCMU', 'The calling app interprets these bytes. RTP adds ordering and media timing metadata; it does not guarantee delivery.'),
        pseudo.view('IPv4 pseudo-header (checksum input)', 'Not part of the transmitted UDP datagram. The checksum also covers the UDP bytes, with Checksum zeroed during calculation.'),
      ],
    };
  });

  add({ id: 'ready', phase: 'ready', from: 'maya', t: 0, label: 'Call already established',
    sub: `PCMU · ${AUDIO.clock} Hz · ${AUDIO.frameMs} ms chunks`, tone: 'slate',
    title: 'Maya speaks; the app packages small chunks',
    explain: `The apps have already agreed on PCMU and their addresses. Each ${AUDIO.frameMs} ms chunk contains ${SAMPLES} samples. We follow ${AUDIO.count} chunks, or ${AUDIO.count * AUDIO.frameMs} ms of captured audio.`,
    why: 'UDP requires no transport handshake before sending a datagram. A usable voice call still needs application setup; that setup happened before this excerpt.',
  });

  for (const p of packets) {
    const n = p.i + 1;
    const late = !p.lost && p.arrival > p.deadline;
    add({ id: `send-${n}`, phase: 'media', from: 'maya', to: 'noah', t: p.send, arrive: p.arrival,
      label: `UDP · audio ${n}`, sub: `RTP seq ${p.seq} · ${p.length} B${p.lost ? ' · lost' : late ? ' · delayed' : ''}`,
      tone: p.lost ? 'red' : late ? 'amber' : 'blue', key: n === 1 || p.lost || late,
      fate: p.lost ? 'lost' : 'delivered',
      fateNote: p.lost ? `An illustrative network drop removes this entire datagram. No receiver event occurs. Its playback deadline is ${p.deadline} ms.` : undefined,
      title: `Audio ${n}: one independent datagram leaves Maya`,
      explain: `At ${p.send} ms, ${SRC.ip}:${SRC.port} sends ${p.length} UDP bytes to ${DST.ip}:${DST.port}. Inside: a ${p.rtpHeaderSize}-byte RTP header and ${SAMPLES} PCMU bytes. RTP seq ${p.seq} identifies this chunk; timestamp ${fmt(p.timestamp)} places it on the media clock.`,
      why: p.lost
        ? 'The sender continues its packet schedule without a UDP acknowledgment. UDP does not automatically retransmit this lost audio.'
        : late
          ? `This packet takes ${p.arrival - p.send} ms to arrive, missing the app's ${p.deadline} ms deadline. UDP promises no maximum delay.`
          : `UDP preserves the datagram boundary but supplies no delivery or ordering guarantee. The app, not UDP, schedules playback at ${p.deadline} ms.`,
      tags: [{ label: 'UDP transport', tone: 'blue' }, { label: 'RTP payload', tone: 'violet' }],
      layers: [
        { label: 'IPv4 (outside byte view)', detail: `${SRC.ip} → ${DST.ip} · Protocol 17`, tone: 'slate' },
        { label: 'UDP', detail: `${SRC.port} → ${DST.port} · ${p.udpHeaderSize}-byte header`, tone: 'blue' },
        { label: 'RTP/AVP', detail: `PT 0 · seq ${p.seq} · timestamp ${p.timestamp}`, tone: 'violet' },
        { label: 'PCMU', detail: `${SAMPLES} bytes · ${AUDIO.frameMs} ms mono audio`, tone: 'violet' },
      ],
      tables: [{ title: 'Lengths and playback', columns: ['Item', 'Value'], rows: [
        ['Audio payload', `${SAMPLES} B`], ['RTP header', `${p.rtpHeaderSize} B`],
        ['UDP Data', `${p.length - p.udpHeaderSize} B`], ['UDP header', `${p.udpHeaderSize} B`],
        ['UDP Length', `${p.length} B`], ['App playback deadline', `${p.deadline} ms`],
      ] }], views: p.views,
      apply: st => { st.sent++; st.bytes += p.length; st.notice = `Audio ${n} sent. Arrival is tracked separately at Noah.`; },
    });

    if (!p.lost) add({ id: `receive-${n}`, phase: 'media', from: 'noah', t: p.arrival,
      label: late ? 'Discard late audio' : 'Buffer received audio',
      sub: `RTP seq ${p.seq} · ${p.arrival} ms arrival`, tone: late ? 'amber' : 'violet', key: late || ((packets[1].lost || packets[1].arrival > p.arrival) && n === 3),
      title: late ? `Audio ${n} arrived, but its turn has passed` : `Noah's app receives audio ${n}`,
      explain: late
        ? `UDP delivers RTP seq ${p.seq} at ${p.arrival} ms, ${p.arrival - p.deadline} ms after its ${p.deadline} ms playback deadline. Noah's app already substituted silence for that chunk, so it discards this old audio.`
        : `At ${p.arrival} ms, UDP hands the complete ${p.length - p.udpHeaderSize}-byte payload to Noah's socket on port ${DST.port}. The app reads RTP seq ${p.seq} and buffers the chunk until ${p.deadline} ms.`,
      why: late
        ? 'Arrival is not the same as useful delivery. Late discard is the calling app\'s decision; UDP has already delivered the datagram successfully.'
        : (packets[1].lost || packets[1].arrival > p.arrival) && n === 3
          ? `Seq ${packets[1].seq} is still absent, yet UDP delivers seq ${p.seq}. The app can buffer later audio independently and use it at its own deadline.`
          : 'RTP sequence numbers and timestamps let the application organize audio. UDP does not reorder these packets or play the sound.',
      apply: st => {
        st.received++; st.order.push(p.seq);
        if (late) { st.late++; st.notice = `Late seq ${p.seq} discarded by the app.`; }
        else { st.buffer.push(p.seq); st.buffer.sort((a, b) => a - b); st.notice = `Seq ${p.seq} buffered until ${p.deadline} ms.`; }
      },
    });

    const usable = !p.lost && !late;
    add({ id: `play-${n}`, phase: 'media', from: 'noah', t: p.deadline,
      label: usable ? `Play audio ${n}` : 'Conceal missing audio',
      sub: `${p.deadline} ms deadline · ${AUDIO.frameMs} ms slot`, tone: usable ? 'green' : 'red', key: !usable || ((packets[1].lost || packets[1].arrival > p.deadline) && n === 3),
      title: usable ? `The playback clock uses audio ${n}` : `Audio ${n} is missing at its deadline`,
      explain: usable
        ? `At ${p.deadline} ms, the app takes RTP seq ${p.seq} from its buffer and plays its ${AUDIO.frameMs} ms slot. ${(packets[1].lost || packets[1].arrival > p.deadline) && n === 3 ? `The absent earlier chunk did not move this deadline.` : `The timestamp advanced ${p.i * SAMPLES} ticks from the first chunk.`}`
        : `At ${p.deadline} ms, seq ${p.seq} is absent. This app substitutes ${AUDIO.frameMs} ms of silence, then keeps the playback clock moving. The receiver cannot yet distinguish loss from delay.`,
      why: usable
        ? 'Independent delivery lets later audio continue, although missing chunks can still make the conversation sound broken. UDP does not guarantee call quality.'
        : 'The app trades a brief audio gap for a steady schedule. A larger buffer could absorb more delay but would make the conversation less immediate; UDP chooses neither policy.',
      apply: st => {
        if (usable) {
          const index = st.buffer.indexOf(p.seq);
          if (index < 0) throw new Error(`Playback before receipt of seq ${p.seq}`);
          st.buffer.splice(index, 1); st.played++;
        } else st.concealed++;
        st.elapsed += AUDIO.frameMs;
        st.notice = usable ? `Audio ${n} plays on schedule.` : `Missing seq ${p.seq}: ${AUDIO.frameMs} ms of silence substituted.`;
      },
    });
  }

  const delivered = packets.filter(p => !p.lost);
  const timely = delivered.filter(p => p.arrival <= p.deadline);
  const missingMs = (packets.length - timely.length) * AUDIO.frameMs;
  const end = packets.at(-1).deadline + AUDIO.frameMs;
  add({ id: 'takeaway', phase: 'takeaway', from: 'noah', t: end, label: 'Keep the conversation moving',
    sub: `${timely.length}/${packets.length} original chunks played · ${missingMs} ms concealed`, tone: 'slate', key: true,
    title: 'UDP transports; the voice app decides what to do next',
    explain: `By ${end} ms, the app has completed ${AUDIO.count * AUDIO.frameMs} ms of playback: ${timely.length * AUDIO.frameMs} ms from original chunks and ${missingMs} ms of substituted silence. ${delivered.length} datagrams reached the socket. No UDP acknowledgment or automatic retry occurred.`,
    why: 'UDP offers small, independent messages without built-in reliability. Applications can add deadlines, buffering, recovery or even reliable transport on top; those behaviors do not come from UDP itself.',
    apply: st => { st.notice = 'Finished. Switch scenarios to compare arrival with useful playback.'; },
  });

  const terms = [
    ['datagram', 'UDP datagram', 'An independent message with an eight-byte UDP header and application data. UDP does not guarantee delivery, order or automatic retries.', 0],
    ['port', 'Port', 'A numeric transport endpoint on a host. IP identifies the host; the destination port identifies the receiving application endpoint.', 0],
    ['length', 'UDP Length', 'The datagram size in bytes, including the eight-byte UDP header and all payload bytes. IP and link headers are outside this count.', 0],
    ['checksum', 'UDP Checksum', 'A corruption check over the IP pseudo-header, UDP header and payload. The pseudo-header is checksum input, not additional transmitted UDP bytes. It does not repair loss.', 0],
    ['rtp', 'RTP', 'Real-time Transport Protocol adds media-source, sequence and sampling-time metadata inside the UDP payload. It supplies neither guaranteed arrival nor a playback policy.', 1],
    ['sequence', 'RTP sequence number', 'A packet counter incremented for each RTP data packet. The receiver uses it to detect gaps and restore ordering; UDP itself has no sequence field.', 1],
    ['timestamp', 'RTP timestamp', 'The sampling instant of the first payload sample in media-clock ticks. It advances with audio samples, not with the network arrival clock.', 1],
    ['ssrc', 'SSRC', 'A synchronization-source identifier naming the RTP source. It lets a receiver distinguish sources within an RTP session.', 1],
    ['pcmu', 'PCMU', 'G.711 mu-law audio carried as one eight-bit codeword per sample. RTP/AVP payload type zero identifies mono PCMU at an 8000 Hz clock.', 2],
    ['buffer', 'Playback buffer', 'Application storage holding received audio until its scheduled slot. This scene uses a fixed delay; UDP does not choose its size or ordering policy.', 1],
    ['deadline', 'Playback deadline', 'The application’s scheduled time to use an audio chunk. Here missing chunks become silence and later arrivals are discarded; these are chosen application policies.', 1],
  ].map(([id, name, definition, source]) => ({ id, name, definition, category: 'Voice transport', sourceRefs: [source] }));
  const fieldTerms = { 'Source Port': 'port', 'Destination Port': 'port', Length: 'length', Checksum: 'checksum', 'Sequence number': 'sequence', Timestamp: 'timestamp', SSRC: 'ssrc', 'M / PT': 'pcmu', 'PCMU payload': 'pcmu', Data: 'rtp' };
  const annotate = nodes => { for (const f of nodes) { if (fieldTerms[f.name]) f.termId = fieldTerms[f.name]; if (f.children) annotate(f.children); } };
  for (const p of packets) for (const view of p.views) annotate(view.root.children);
  for (const e of E) {
    if (e.id === 'ready') {
      e.learning = { summary: `A [[term:datagram|UDP datagram]] is an independent message, without guaranteed delivery. [[term:rtp|RTP]] inside it identifies audio timing; [[term:pcmu|PCMU]] encodes ${SAMPLES} samples per ${AUDIO.frameMs} ms chunk.`, changes: ['The established call is ready; no captured datagram has been sent.'], terms: [{ termId: 'datagram', example: `${AUDIO.count} independent messages.` }, { termId: 'rtp', purpose: 'The app interprets media metadata inside UDP.' }, { termId: 'pcmu', example: `${AUDIO.clock} samples/s × ${AUDIO.frameMs} ms / 1000 = ${SAMPLES} bytes.` }] };
    } else if (e.id === 'takeaway') {
      e.learning = { summary: 'Delivery and useful playback differ. UDP transports messages; the app sets the [[term:deadline|deadline]], keeps a buffer and chooses how to conceal missing audio.', changes: [`${delivered.length} messages arrived; ${timely.length} original chunks played and ${missingMs} ms became silence.`], terms: [{ termId: 'deadline', example: `${AUDIO.count * AUDIO.frameMs} ms total audio; ${missingMs} ms concealed.` }] };
    } else {
      const p = packets[Number(e.id.split('-')[1]) - 1];
      const late = p.arrival > p.deadline, usable = !p.lost && !late;
      if (e.id.startsWith('send-')) e.learning = {
        summary: `The app sends a [[term:datagram|datagram]]: ${p.udpHeaderSize} UDP header bytes plus ${p.length - p.udpHeaderSize} payload bytes. [[term:port|Ports]] select endpoints; [[term:checksum|checksum]] detects corruption, not loss.`,
        changes: [`Sender count increases by one and sent bytes by ${p.length}; sending alone does not update receiver playback.`],
        terms: [{ termId: 'datagram', example: `${p.length} bytes at ${p.send} ms.` }, { termId: 'port', example: `${SRC.port} → ${DST.port}.` }, { termId: 'length', example: `${p.udpHeaderSize} + ${p.length - p.udpHeaderSize} = ${p.length} bytes.` }, { termId: 'checksum', example: p.views[0].root.children[0].children[3].value }, { termId: 'sequence', example: `${p.seq}; packet ${p.i + 1}.` }, { termId: 'timestamp', example: `${p.timestamp} ticks; +${p.i * SAMPLES} from the first chunk.` }, { termId: 'ssrc', example: hex(AUDIO.ssrc, 8) }],
      };
      else if (e.id.startsWith('receive-')) e.learning = {
        summary: late ? 'UDP has delivered this message, but the app’s [[term:deadline|deadline]] has passed. The app discards old audio instead of rewinding playback.' : 'A [[term:buffer|playback buffer]] holds received audio until its turn. [[term:sequence|RTP sequence numbers]] identify order; UDP does not wait for an earlier packet.',
        changes: [late ? `Received count rises, but seq ${p.seq} is discarded ${p.arrival - p.deadline} ms after its deadline.` : `Seq ${p.seq} joins the app buffer at ${p.arrival} ms, waiting ${p.deadline - p.arrival} ms for playback.`],
        terms: [{ termId: 'buffer', example: `Arrival ${p.arrival} ms; slot ${p.deadline} ms.` }, { termId: 'sequence', example: `${p.seq}; send ${p.send} ms, arrival ${p.arrival} ms.` }, { termId: 'deadline', example: `${p.send} + ${NET.playout} = ${p.deadline} ms.` }],
      };
      else e.learning = {
        summary: usable ? `The [[term:deadline|playback deadline]] is this chunk’s scheduled turn. The app consumes ${AUDIO.frameMs} ms of buffered audio without moving later deadlines.` : `The [[term:deadline|deadline]] arrives without this chunk. The app substitutes ${AUDIO.frameMs} ms of silence; it cannot yet distinguish loss from delay.`,
        changes: [usable ? `Seq ${p.seq} leaves the buffer and original playback increases by one chunk.` : `Concealed audio increases by ${AUDIO.frameMs} ms; the playback clock continues.`],
        terms: [{ termId: 'deadline', example: `${p.deadline} ms; ${AUDIO.frameMs} ms audio slot.` }, { termId: 'timestamp', example: `${p.timestamp} media ticks; ${(p.timestamp - AUDIO.timestamp) / AUDIO.clock * 1000} ms from the first sample.` }],
      };
    }
  }
  // Stable source order already has receive before play for the same packet.
  // At equal clocks, process every receive before application playback.
  E.sort((a, b) => a.t - b.t || (a.id.startsWith('receive-') ? -1 : 0) - (b.id.startsWith('receive-') ? -1 : 0));
  return {
    teaching: { terms, participants: [
      { id: 'maya', name: 'Maya’s calling app', role: 'Audio sender', purpose: `Encodes speech into ${AUDIO.frameMs} ms chunks and sends independent [[term:datagram|UDP datagrams]].`, technicalName: `${SRC.ip}:${SRC.port}`, binding: { kind: 'protocol', actorId: 'maya' } },
      { id: 'noah', name: 'Noah’s calling app', role: 'Receiver and playback scheduler', purpose: 'Reads [[term:rtp|RTP]] metadata, buffers timely audio and chooses silence or late discard at application deadlines.', technicalName: `${DST.ip}:${DST.port}`, binding: { kind: 'protocol', actorId: 'noah' } },
    ] },
    actors: [
      { id: 'maya', label: 'Maya · calling app', detail: `${SRC.ip}:${SRC.port}` },
      { id: 'noah', label: 'Noah · calling app', detail: `${DST.ip}:${DST.port}` },
    ],
    phases: [
      { id: 'ready', label: 'An established call', blurb: 'Session setup already complete', tone: 'slate' },
      { id: 'media', label: 'Send, receive, play', blurb: 'Independent datagrams meet application deadlines', tone: 'blue' },
      { id: 'takeaway', label: 'What UDP leaves to the app', blurb: 'Compare complete delivery with useful audio', tone: 'slate' },
    ],
    timeUnit: 'ms', events: E,
    stats: [
      { label: 'Chunk duration', value: `${AUDIO.frameMs} ms`, note: `${SAMPLES} PCMU bytes per chunk` },
      { label: 'UDP header', value: `${packets[0].udpHeaderSize} B`, note: 'Four fields, no ordering or ACK field' },
      { label: 'UDP bytes sent', value: `${fmt(packets.reduce((n, p) => n + p.length, 0))} B`, note: 'Includes RTP + audio; excludes IP/link' },
      { label: 'Datagrams received', value: `${delivered.length}/${packets.length}`, tone: delivered.length < packets.length ? 'red' : 'blue' },
      { label: 'Original chunks played', value: `${timely.length}/${packets.length}`, tone: 'green' },
      { label: 'Audio concealed', value: `${missingMs} ms`, note: 'App substitutes silence for missing audio', tone: missingMs ? 'red' : 'green' },
    ],
    legend: [
      { label: 'UDP datagram', tone: 'blue' }, { label: 'RTP / app buffer', tone: 'violet' },
      { label: 'Original audio played', tone: 'green' }, { label: 'Lost / missing audio', tone: 'red' },
      { label: 'Delayed / late discard', tone: 'amber' }, { label: 'Context / takeaway', tone: 'slate' },
    ],
    state: {
      init: () => ({ sent: 0, bytes: 0, received: 0, order: [], buffer: [], played: 0, concealed: 0, late: 0, elapsed: 0, notice: 'Ready to send the first captured audio chunk.' }),
      panel: st => ({
        facts: [
          { label: 'Datagrams sent', value: st.sent }, { label: 'UDP bytes sent', value: `${st.bytes} B` },
          { label: 'Datagrams received', value: st.received }, { label: 'RTP arrival order', value: st.order.join(' → ') || 'None yet' },
          { label: 'App buffer (RTP seq)', value: st.buffer.join(', ') || 'Empty', tone: 'violet' },
          { label: 'Original chunks played', value: st.played, tone: 'green' },
          { label: 'Silence substituted', value: `${st.concealed * AUDIO.frameMs} ms`, tone: st.concealed ? 'red' : 'slate' },
          { label: 'Late chunks discarded', value: st.late, tone: st.late ? 'amber' : 'slate' },
        ],
        tracks: [{ label: 'Audio slots processed', detail: `${st.elapsed} / ${AUDIO.count * AUDIO.frameMs} ms of audio`,
          status: st.elapsed === AUDIO.count * AUDIO.frameMs ? 'complete' : 'in progress', tone: 'green',
          progress: { value: st.elapsed, total: AUDIO.count * AUDIO.frameMs } }],
        alert: { tone: st.concealed ? 'red' : 'slate', text: st.notice },
      }),
    },
  };
}

export const controls=[control('packet2Delay','Packet 2 delay (ms)',['25','60','90']),control('playout','Application buffer (ms)',['40','60','100'])];
export const initial={packet2Delay:'90',playout:'60'};
export function model(lib,scenario='smooth',options={}){
 const raw=build({lib,scenario,...options}),m=replay(raw,options);
 const packets=raw.events.filter(e=>e.id.startsWith('send-')).map(e=>{const i=Number(e.id.split('-')[1]);return {id:e.id,i,send:e.t,arrival:e.arrive,deadline:e.t+(options.playout??60),lost:e.fate==='lost',views:e.views};});
 m.packets=packets;return m;
}
export function exploreModel(lib,input){checked(input,{packet2Delay:['25','60','90'],playout:['40','60','100']});return model(lib,'late',{packet2Delay:Number(input.packet2Delay),playout:Number(input.playout)});}
