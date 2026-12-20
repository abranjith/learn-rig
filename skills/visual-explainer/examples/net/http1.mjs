// HTTP/1.1 message builder (RFC 9112). Text protocol: one tree row per line, so the hex
// dump's ASCII column reads like the real message.
import { Writer, ascii, fmt } from '../../lib/bytes.mjs';

/**
 * message({ startLine, startDesc, headers: [[name, value, desc?]], body?: string, bodyDesc? })
 * Returns an inspector view.
 */
export function message(o) {
  const w = Writer();
  const kind = /^HTTP\//.test(o.startLine) ? 'Status line' : 'Request line';
  w.raw(kind, ascii(o.startLine + '\r\n'), o.startLine, o.startDesc ?? (kind === 'Request line' ? 'Method, target and protocol version.' : 'Protocol version, status code and reason phrase.'));
  w.group('Header fields', `${o.headers.length} fields`, () => {
    for (const [name, value, desc] of o.headers) w.raw(name, ascii(`${name}: ${value}\r\n`), value, desc);
  }, 'Each header is a "name: value" line ending in CRLF. Field names are case-insensitive.');
  w.raw('End of headers', ascii('\r\n'), 'CRLF', 'An empty line separates headers from the body.');
  if (o.body != null) w.raw('Body', ascii(o.body), `${fmt(ascii(o.body).length)} bytes`, o.bodyDesc ?? 'Message content.');
  return w.view(o.title ?? 'HTTP/1.1 message', o.note);
}

export const request = (method, target, headers, extra = {}) => message({ startLine: `${method} ${target} HTTP/1.1`, headers, ...extra });
export const response = (status, reason, headers, extra = {}) => message({ startLine: `HTTP/1.1 ${status} ${reason}`, headers, ...extra });
