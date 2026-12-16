// AES-256-GCM and randomness for the sync (r13-s1 requirement 6): the primitive port of the core (SyncCryptoPort) over
// expo-crypto – natively CryptoKit (iOS) and javax.crypto (Android), in the browser WebCrypto (expo-crypto's web module).
// IV 12 bytes (given by the core), tag 16 bytes; aesGcmEncrypt returns ciphertext ‖ tag. Imported keys are cached per key
// buffer, so one run does not import the same key for every line.

import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from 'expo-crypto';

import { GCM_TAG_BYTES, type SyncCryptoPort } from '@/core/sync/aesGcm';

const imported = new WeakMap<Uint8Array, Promise<AESEncryptionKey>>();

function importKey(key: Uint8Array): Promise<AESEncryptionKey> {
  let k = imported.get(key);
  if (!k) {
    k = AESEncryptionKey.import(key);
    imported.set(key, k);
  }
  return k;
}

export const expoCryptoPort: SyncCryptoPort = {
  randomBytes: (length) => getRandomBytes(length),
  async aesGcmEncrypt(key, iv, plain, aad) {
    const sealed = await aesEncryptAsync(plain, await importKey(key), { nonce: { bytes: iv }, tagLength: GCM_TAG_BYTES, additionalData: aad });
    return (await sealed.ciphertext({ includeTag: true, encoding: 'bytes' })) as Uint8Array;
  },
  async aesGcmDecrypt(key, iv, sealed, aad) {
    const data = AESSealedData.fromParts(iv, sealed, GCM_TAG_BYTES);
    return aesDecryptAsync(data, await importKey(key), { additionalData: aad, output: 'bytes' });
  },
};
