// HMAC-SHA256 (RFC 2104) and HKDF-SHA256 (RFC 5869) in pure TypeScript on sha256.ts (r13-s1 requirement 7): the recovery key
// becomes the key that wraps the workspace key. Checked against the test vectors of RFC 4231 and RFC 5869
// (tests/unit/syncCrypto.test.ts).

import { concatBytes } from './bytes';
import { sha256Bytes } from './sha256';

const BLOCK = 64;
const HASH_LEN = 32;

export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const k = new Uint8Array(BLOCK);
  k.set(key.length > BLOCK ? sha256Bytes(key) : key);
  const inner = new Uint8Array(BLOCK);
  const outer = new Uint8Array(BLOCK);
  for (let i = 0; i < BLOCK; i++) {
    inner[i] = k[i] ^ 0x36;
    outer[i] = k[i] ^ 0x5c;
  }
  return sha256Bytes(concatBytes(outer, sha256Bytes(concatBytes(inner, data))));
}

/** HKDF-SHA256: extract (salt, input key) then expand (info) to `length` bytes, at most 255 · 32. */
export function hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 1 || length > 255 * HASH_LEN) throw new Error('HKDF: Länge ungültig');
  const prk = hmacSha256(salt.length ? salt : new Uint8Array(HASH_LEN), ikm);
  const out = new Uint8Array(length);
  let t: Uint8Array = new Uint8Array(0);
  for (let i = 0, at = 0; at < length; i++) {
    t = hmacSha256(prk, concatBytes(t, info, Uint8Array.of(i + 1)));
    out.set(t.subarray(0, Math.min(HASH_LEN, length - at)), at);
    at += HASH_LEN;
  }
  return out;
}
