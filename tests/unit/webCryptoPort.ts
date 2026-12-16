// SyncCryptoPort over Node's WebCrypto (r13-s1 requirement 6: Vitest uses WebCrypto directly) – the same primitives
// expo-crypto's web module calls in the browser. `fixedRandom` makes runs reproducible where a test needs it.

import type { SyncCryptoPort } from '../../src/core/sync/aesGcm';

const subtle = globalThis.crypto.subtle;

async function importKey(key: Uint8Array): Promise<CryptoKey> {
  return subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export function webCryptoPort(random: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))): SyncCryptoPort {
  return {
    randomBytes: random,
    async aesGcmEncrypt(key, iv, plain, aad) {
      const out = await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 }, await importKey(key), plain as BufferSource);
      return new Uint8Array(out);
    },
    async aesGcmDecrypt(key, iv, sealed, aad) {
      const out = await subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 }, await importKey(key), sealed as BufferSource);
      return new Uint8Array(out);
    },
  };
}

/** Deterministic "random" bytes (a counter) – only for tests that compare exact outputs. */
export function counterRandom(start = 1): (n: number) => Uint8Array {
  let c = start;
  return (n) => Uint8Array.from({ length: n }, () => c++ & 0xff);
}
