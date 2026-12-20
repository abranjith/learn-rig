// TLS 1.3 record and handshake builders (RFC 8446, ALPN RFC 7301).
// Keys, randoms, ciphertext and signatures are deterministic synthetic bytes.
import { Writer, ascii, prng, fmt, hex } from '../../lib/bytes.mjs';

export const SUITES = { 0x1301: 'TLS_AES_128_GCM_SHA256', 0x1302: 'TLS_AES_256_GCM_SHA384', 0x1303: 'TLS_CHACHA20_POLY1305_SHA256' };
export const GROUPS = { 0x001d: 'x25519', 0x0017: 'secp256r1', 0x0018: 'secp384r1' };
export const SIGALGS = { 0x0403: 'ecdsa_secp256r1_sha256', 0x0804: 'rsa_pss_rsae_sha256', 0x0401: 'rsa_pkcs1_sha256' };
export const AEAD_TAG = 16;

export function extension(w, type, name, fn, desc) {
  return w.group(`Extension: ${name}`, '', () => { w.u16('Type', type, `${hex(type, 4)} ${name}`); w.len('Length', 2, null, fn); }, desc);
}

/** ClientHello in a plaintext record. o: { host, alpn:['h2','http/1.1'], suites, groups, sigalgs, seed } */
export function clientHello(o) {
  const seed = o.seed ?? 11;
  const w = Writer();
  w.group('TLS record', '', () => {
    w.u8('Content type', 0x16, '0x16 handshake', 'Record type 22 = handshake. Not encrypted yet: no keys exist.');
    w.u16('Legacy record version', 0x0301, '0x0301 (TLS 1.0)', 'Frozen, ignored value. Clients write 1.0 in the first record so ancient middleboxes don\'t choke.');
    w.len('Length', 2, 'Handshake message', () => {
      w.u8('Handshake type', 1, '1 ClientHello');
      w.len('Length', 3, 'ClientHello', () => {
        w.u16('Legacy version', 0x0303, '0x0303 (TLS 1.2)', 'Frozen at TLS 1.2 forever; the real offer is in supported_versions.');
        w.raw('Random', prng(32, seed), '32 random bytes', 'Fresh randomness mixed into every derived key; prevents replaying old handshakes.');
        w.len('Session ID length', 1, null, () => w.raw('Legacy session ID', prng(32, seed + 1), '32 bytes', 'Unused by TLS 1.3, but sent ("middlebox compatibility mode") so the handshake resembles a TLS 1.2 resumption.'));
        w.len('Cipher suites length', 2, 'Cipher suites', () => (o.suites ?? [0x1301, 0x1302, 0x1303]).forEach(s => w.u16('Cipher suite', s, `${hex(s, 4)} ${SUITES[s]}`, 'AEAD cipher + hash for the key schedule. TLS 1.3 suites no longer name the key exchange or signature algorithm.')));
        w.len('Compression methods length', 1, null, () => w.u8('Compression method', 0, '0 null', 'TLS 1.3 forbids compression (CRIME attack).'));
        w.len('Extensions length', 2, 'Extensions', () => {
          extension(w, 0x0000, 'server_name', () => w.len('List length', 2, null, () => { w.u8('Name type', 0, '0 host_name'); w.len('Name length', 2, null, () => w.raw('Host name', ascii(o.host), o.host, 'SNI lets one IP serve many sites and pick the right certificate. Sent in clear text.')); }), 'Server Name Indication.');
          extension(w, 0x000a, 'supported_groups', () => w.len('List length', 2, null, () => (o.groups ?? [0x001d, 0x0017]).forEach(g => w.u16('Group', g, `${hex(g, 4)} ${GROUPS[g]}`))), 'Key-exchange groups, in preference order.');
          extension(w, 0x000d, 'signature_algorithms', () => w.len('List length', 2, null, () => (o.sigalgs ?? [0x0403, 0x0804, 0x0401]).forEach(a => w.u16('Algorithm', a, `${hex(a, 4)} ${SIGALGS[a]}`))), 'Signatures the client can verify.');
          if (o.alpn?.length) extension(w, 0x0010, 'application_layer_protocol_negotiation', () => w.len('List length', 2, null, () => o.alpn.forEach((p, i) =>
            w.len('Protocol length', 1, null, () => w.raw('Protocol', ascii(p), `"${p}"`, i === 0 ? `"${p}" is the client's first choice. This string is the entire HTTP version negotiation — no extra round trip, no Upgrade header.` : `Fallback if the server does not speak ${o.alpn[0]}.`)))), 'ALPN: application protocols the client can speak, most preferred first.');
          extension(w, 0x002b, 'supported_versions', () => w.len('List length', 1, null, () => w.u16('Version', 0x0304, '0x0304 TLS 1.3')), 'The real version negotiation; its presence makes this a TLS 1.3 ClientHello.');
          extension(w, 0x0033, 'key_share', () => w.len('Client shares length', 2, null, () => { w.u16('Group', 0x001d, '0x001d x25519'); w.len('Key exchange length', 2, null, () => w.raw('Public key', prng(32, seed + 2), '32 bytes', 'Ephemeral X25519 public key, sent speculatively. This guess is what makes TLS 1.3 a one-round-trip handshake.')); }), 'Speculative Diffie-Hellman key share.');
          extension(w, 0x002d, 'psk_key_exchange_modes', () => w.len('List length', 1, null, () => w.u8('Mode', 1, '1 psk_dhe_ke')), 'Allows later session resumption with forward secrecy.');
        });
      });
    });
  });
  return w.view('TLS record (plaintext)', 'Visible to anyone on the path: no keys exist yet.');
}

/** ServerHello in a plaintext record. o: { suite, sessionIdSeed (echo client's), seed } */
export function serverHello(o = {}) {
  const seed = o.seed ?? 21;
  const suite = o.suite ?? 0x1301;
  const w = Writer();
  w.group('TLS record', '', () => {
    w.u8('Content type', 0x16, '0x16 handshake');
    w.u16('Legacy record version', 0x0303, '0x0303');
    w.len('Length', 2, 'Handshake message', () => {
      w.u8('Handshake type', 2, '2 ServerHello');
      w.len('Length', 3, 'ServerHello', () => {
        w.u16('Legacy version', 0x0303, '0x0303 (TLS 1.2)', 'Frozen; the real version is in supported_versions.');
        w.raw('Random', prng(32, seed), '32 random bytes');
        w.len('Session ID length', 1, null, () => w.raw('Legacy session ID echo', prng(32, (o.clientSeed ?? 11) + 1), '32 bytes (echo)', 'Echoes the client\'s value — part of the middlebox-compatibility disguise.'));
        w.u16('Cipher suite', suite, `${hex(suite, 4)} ${SUITES[suite]}`, 'The server picks one of the client\'s offers.');
        w.u8('Compression method', 0, '0 null');
        w.len('Extensions length', 2, 'Extensions', () => {
          extension(w, 0x002b, 'supported_versions', () => w.u16('Selected version', 0x0304, '0x0304 TLS 1.3'), 'Confirms TLS 1.3.');
          extension(w, 0x0033, 'key_share', () => { w.u16('Group', 0x001d, '0x001d x25519'); w.len('Key exchange length', 2, null, () => w.raw('Public key', prng(32, seed + 1), '32 bytes', 'Server\'s ephemeral public key. Combined with the client\'s, both sides compute the same secret without ever sending it.')); });
        });
      });
    });
  });
  return w.view('TLS record (plaintext)', 'Still cleartext. Every message after this one is encrypted.');
}

export function changeCipherSpec() {
  const w = Writer();
  w.group('TLS record', '', () => { w.u8('Content type', 0x14, '0x14 change_cipher_spec', 'Meaningless in TLS 1.3; present only for middlebox compatibility.'); w.u16('Legacy record version', 0x0303, '0x0303'); w.len('Length', 2, null, () => w.u8('Value', 1, '1')); });
  return w.view('TLS record (plaintext)');
}

/** A handshake message as seen after decryption. fn(w) writes the body. */
export function handshake(type, name, fn, note) {
  const w = Writer();
  w.group(`Handshake: ${name}`, '', () => { w.u8('Handshake type', type, `${type} ${name}`); w.len('Length', 3, null, fn); });
  return w.view('Decrypted handshake message', note ?? 'Visible only with the session keys (e.g. browser SSLKEYLOGFILE + Wireshark).');
}

/** The on-the-wire encrypted record for `innerLength` plaintext bytes (+1 hidden content-type byte + AEAD tag). */
export function encryptedRecord(innerLength, seed, what = 'payload') {
  const w = Writer();
  w.group('TLS record', '', () => {
    w.u8('Content type', 0x17, '0x17 application_data', 'Every encrypted TLS 1.3 record claims to be application_data; the real type is hidden inside, so observers can\'t tell handshake from HTTP.');
    w.u16('Legacy record version', 0x0303, '0x0303');
    w.len('Length', 2, null, () => {
      w.raw('Encrypted content', prng(innerLength + 1, seed), `${fmt(innerLength + 1)} bytes`, `AEAD ciphertext of the ${what} plus one hidden content-type byte. Indistinguishable from noise.`);
      w.raw('Authentication tag', prng(AEAD_TAG, seed + 7), `${AEAD_TAG} bytes`, 'AEAD tag. Any bit flipped in transit makes decryption fail.');
    });
  });
  return w.view('On the wire: encrypted TLS record', 'What a packet capture sees without the session keys.');
}

/** Bytes a TLS record occupies on the wire for `innerLength` bytes of protected plaintext. */
export const recordSize = innerLength => 5 + innerLength + 1 + AEAD_TAG;
