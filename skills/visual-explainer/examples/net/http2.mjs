// HTTP/2 frame builders (RFC 9113).
import { Writer, ascii, fmt, hex } from '../../lib/bytes.mjs';

export const TYPES = { 0: 'DATA', 1: 'HEADERS', 2: 'PRIORITY', 3: 'RST_STREAM', 4: 'SETTINGS', 5: 'PUSH_PROMISE', 6: 'PING', 7: 'GOAWAY', 8: 'WINDOW_UPDATE', 9: 'CONTINUATION' };
export const T = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, +k]));
export const F = Object.freeze({ END_STREAM: 0x1, ACK: 0x1, END_HEADERS: 0x4, PADDED: 0x8, PRIORITY: 0x20 });
export const ERRORS = { 0: 'NO_ERROR', 1: 'PROTOCOL_ERROR', 2: 'INTERNAL_ERROR', 3: 'FLOW_CONTROL_ERROR', 7: 'REFUSED_STREAM', 8: 'CANCEL', 11: 'ENHANCE_YOUR_CALM' };
export const SETTINGS = { 1: 'HEADER_TABLE_SIZE', 2: 'ENABLE_PUSH', 3: 'MAX_CONCURRENT_STREAMS', 4: 'INITIAL_WINDOW_SIZE', 5: 'MAX_FRAME_SIZE', 6: 'MAX_HEADER_LIST_SIZE' };
const SETTING_DESC = {
  1: 'Max HPACK dynamic-table size the sender will use to *decode*, i.e. how much header state the peer may make it remember.',
  2: '0 = never send PUSH_PROMISE. Browsers have disabled server push.',
  3: 'Max streams the peer may have open toward the sender at once.',
  4: 'Starting flow-control window of every stream (bytes the peer may send before a WINDOW_UPDATE).',
  5: 'Largest frame payload the sender is willing to receive.',
  6: 'Advisory limit on the total uncompressed size of a header list.',
};
export const PREFACE = 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n';

export function flagNames(type, flags) {
  const n = [];
  if ((type === 0 || type === 1) && flags & 1) n.push('END_STREAM');
  if ((type === 4 || type === 6) && flags & 1) n.push('ACK');
  if ((type === 1 || type === 9) && flags & 4) n.push('END_HEADERS');
  if ((type === 0 || type === 1) && flags & 8) n.push('PADDED');
  if (type === 1 && flags & 0x20) n.push('PRIORITY');
  return n.join(' | ') || 'none';
}

/**
 * frame(type, flags, streamId, payloadFn) → { view, length, result }
 * payloadFn(w) writes the payload; its return value is passed back as `result` (e.g. HPACK stats).
 */
export function frame(type, flags, streamId, payloadFn = () => {}) {
  const w = Writer(); let result;
  w.group(`${TYPES[type]} frame`, '', () => {
    let lengthNode;
    w.group('Frame header', '9 bytes', () => {
      lengthNode = w.u24('Length', 0, '', 'Payload length (24 bits), excluding this 9-byte header. Must not exceed the receiver\'s SETTINGS_MAX_FRAME_SIZE (default 16,384).');
      w.u8('Type', type, `${hex(type)} ${TYPES[type]}`, 'Frame type. Unknown types are ignored, which is how HTTP/2 gets extended.');
      w.u8('Flags', flags, `${hex(flags)} ${flagNames(type, flags)}`, 'Type-specific flags. END_STREAM: sender is done with this stream. END_HEADERS: no CONTINUATION follows. ACK: acknowledges SETTINGS/PING.');
      w.u32('Stream identifier', streamId, streamId === 0 ? '0 (connection)' : String(streamId), 'Reserved bit + 31-bit stream ID. Stream 0 is the connection itself. Client-initiated streams are odd and strictly increasing.');
    });
    const payload = w.group('Payload', '', () => { result = payloadFn(w); });
    const L = payload.len;
    if (L > 16777215) throw new Error('HTTP/2 frame payload too large');
    w.bytes[lengthNode.start] = (L >> 16) & 255; w.bytes[lengthNode.start + 1] = (L >> 8) & 255; w.bytes[lengthNode.start + 2] = L & 255;
    lengthNode.value = fmt(L); payload.value = `${fmt(L)} bytes`;
  });
  return { view: w.view('HTTP/2 frame (decrypted)', 'On the wire these bytes travel inside an encrypted TLS record — see the layer stack.'), length: w.bytes.length, result };
}

export const settingsPayload = list => w => list.forEach(([id, v]) =>
  w.group(SETTINGS[id], fmt(v), () => { w.u16('Identifier', id, `${hex(id, 4)} ${SETTINGS[id]}`); w.u32('Value', v, fmt(v)); }, SETTING_DESC[id]));

export function preface() {
  const w = Writer();
  w.raw('Connection preface', ascii(PREFACE), '"PRI * HTTP/2.0\\r\\n\\r\\nSM\\r\\n\\r\\n"', 'Fixed 24 bytes. It parses as an HTTP/1.x request with the bogus method "PRI", so an HTTP/1.1 server fails loudly instead of misreading binary frames.');
  return { view: w.view('Connection preface (decrypted)'), length: 24 };
}
