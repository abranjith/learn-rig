// Network wire-format pack used by the networking examples (http2, cdn-cache, oauth2).
// Not part of the core `lib`: it shows how a domain can add exact-data builders on top of lib.bytes.
import * as tcp from './tcp.mjs';
import * as tls13 from './tls13.mjs';
import * as hpack from './hpack.mjs';
import * as http2 from './http2.mjs';
import * as http1 from './http1.mjs';

export { tcp, tls13, hpack, http2, http1 };
export const net = Object.freeze({ tcp, tls13, hpack, http2, http1 });
export default net;
