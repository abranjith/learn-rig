// TCP segment header builder (RFC 9293). Produces an inspector view with exact byte layout.
import { Writer, fmt, hex } from '../../lib/bytes.mjs';

export const FLAGS = Object.freeze({ FIN: 0x01, SYN: 0x02, RST: 0x04, PSH: 0x08, ACK: 0x10, URG: 0x20, ECE: 0x40, CWR: 0x80 });

/**
 * segment({ srcPort, dstPort, seq, ack, isn: {local, peer}, flags, window, windowScale,
 *           checksum, options: { mss, sackPermitted, timestamps:[val,echo], windowShift, sack:[[l,r],...] },
 *           payloadLength })
 * seq/ack are absolute; isn.local/isn.peer are used to show Wireshark-style relative numbers.
 */
export function segment(o) {
  const w = Writer();
  const opts = [];
  const u32b = v => [v >>> 24, v >>> 16, v >>> 8, v].map(b => b & 255);
  const nop = () => opts.push(['NOP', 'padding', [1], 'Kind 1. One-byte padding so the next option is 4-byte aligned.']);
  const op = o.options ?? {};
  const rel = (v, base) => base == null ? '' : ` (rel ${fmt((v - base) >>> 0)})`;
  if (op.mss) opts.push(['Maximum segment size', `${fmt(op.mss)} bytes`, [2, 4, op.mss >> 8, op.mss & 255], 'Kind 2. Largest payload this side accepts per segment. 1460 = 1500-byte Ethernet MTU − 20 (IPv4) − 20 (TCP).']);
  if (op.sackPermitted) opts.push(['SACK permitted', 'yes', [4, 2], 'Kind 4. The receiver may report out-of-order blocks it already holds, so only the missing bytes get resent.']);
  if (op.timestamps) {
    if (!op.mss) { nop(); nop(); }
    const [tv, te] = op.timestamps;
    opts.push(['Timestamps', `TSval ${fmt(tv)}, TSecr ${fmt(te)}`, [8, 10, ...u32b(tv), ...u32b(te)], 'Kind 8. RTT measurement and protection against wrapped sequence numbers (PAWS). Costs 12 bytes in every segment.']);
  }
  if (op.windowShift != null) { nop(); opts.push(['Window scale', `shift ${op.windowShift} (×${2 ** op.windowShift})`, [3, 3, op.windowShift], 'Kind 3. Later window fields are multiplied by 2^shift, allowing windows far beyond 64 KiB. Only valid in SYN segments.']); }
  if (op.sack?.length) {
    nop(); nop();
    const b = op.sack.flatMap(([l, r]) => [...u32b(l), ...u32b(r)]);
    const txt = op.sack.map(([l, r]) => `${fmt((l - (o.isn?.peer ?? 0)) >>> 0)}–${fmt((r - (o.isn?.peer ?? 0)) >>> 0)}`).join(', ');
    opts.push(['SACK blocks', `${txt}${o.isn?.peer != null ? ' (rel)' : ''}`, [5, 2 + 8 * op.sack.length, ...b], 'Kind 5. "I already have these byte ranges" — tells the sender precisely where the hole is.']);
  }
  let olen = opts.reduce((a, x) => a + x[2].length, 0);
  while (olen % 4) { opts.push(['EOL / padding', '0', [0], 'Pads options to a 32-bit boundary.']); olen++; }
  const doff = (20 + olen) / 4;
  const flagNames = Object.entries(FLAGS).filter(([, b]) => o.flags & b).map(([n]) => n).reverse().join(', ');
  const isSyn = (o.flags & FLAGS.SYN) !== 0;
  w.group('TCP header', `${20 + olen} bytes`, () => {
    w.u16('Source port', o.srcPort, String(o.srcPort), o.srcPort === 443 ? 'Server side: the HTTPS port.' : 'Ephemeral port chosen by the client OS for this connection.');
    w.u16('Destination port', o.dstPort, o.dstPort === 443 ? '443 (https)' : String(o.dstPort), 'Port 443 is HTTPS. There is no separate port for HTTP/2 — the version is negotiated inside TLS.');
    w.u32('Sequence number', o.seq >>> 0, `${fmt(o.seq >>> 0)}${rel(o.seq, o.isn?.local)}`, 'Byte offset of this segment\'s first byte. Starts at a random ISN to make spoofing hard; tools show it relative to the ISN.');
    w.u32('Acknowledgment number', (o.ack ?? 0) >>> 0, o.flags & FLAGS.ACK ? `${fmt(o.ack >>> 0)}${rel(o.ack, o.isn?.peer)}` : '0', 'Next byte expected from the peer; acknowledges everything before it. Meaningful only when ACK is set.');
    w.u8('Data offset', doff << 4, `${doff} words = ${doff * 4} bytes`, 'Header length in 32-bit words (upper 4 bits). Options make the header longer than the 20-byte minimum.');
    w.u8('Flags', o.flags, `${hex(o.flags)} ${flagNames}`, 'Control bits. SYN = synchronize sequence numbers, ACK = acknowledgment valid, PSH = deliver promptly, FIN = done sending, RST = abort.');
    w.u16('Window', o.window, isSyn || !o.windowScale ? `${fmt(o.window)} bytes${isSyn ? ' (never scaled in SYN)' : ''}` : `${o.window} × ${o.windowScale} = ${fmt(o.window * o.windowScale)} bytes`, 'Receive window: how many more bytes the sender of this segment can accept. Transport-level flow control.');
    w.u16('Checksum', o.checksum ?? 0, `${hex(o.checksum ?? 0, 4)} (unverified)`, 'Covers header, payload and an IP pseudo-header. Synthetic in this illustration.');
    w.u16('Urgent pointer', 0, '0', 'Practically unused.');
    if (opts.length) w.group('Options', `${olen} bytes`, () => opts.forEach(([n, v, b, d]) => w.raw(n, b, v, d)), 'Options negotiate features that did not fit the original header.');
  });
  if (o.payloadLength) w.note('Payload', `${fmt(o.payloadLength)} bytes (not shown)`, o.payloadNote ?? 'Application bytes carried by this segment.');
  return w.view('TCP segment header', o.note);
}
