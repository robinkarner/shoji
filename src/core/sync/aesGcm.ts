// AES-256-GCM for the sync format v2 (r13-s1 requirement 6): the core builds the CipherPort on a small primitive port – the
// platform does only "encrypt/decrypt these bytes with this key, IV and AAD" (src/platform/sync/crypto.ts over expo-crypto,
// WebCrypto in the browser; Vitest uses Node's WebCrypto directly). IV 12 bytes from the port's random source, tag 16 bytes.
// Sealed text = base64(IV ‖ ciphertext ‖ tag).

import { base64Decode, base64Encode, concatBytes, utf8Decode } from './bytes';
import type { CipherPort } from './cipher';
import { utf8Encode } from './sha256';

export const AES_KEY_BYTES = 32;
export const GCM_IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;

/** What the platform provides: randomness and AES-256-GCM over raw key bytes. */
export interface SyncCryptoPort {
  /** Cryptographically strong random bytes. */
  randomBytes(length: number): Uint8Array;
  /** AES-256-GCM; returns ciphertext ‖ tag (16 bytes). */
  aesGcmEncrypt(key: Uint8Array, iv: Uint8Array, plain: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  /** Counterpart of aesGcmEncrypt (input ciphertext ‖ tag); throws on a wrong key, wrong AAD or changed bytes. */
  aesGcmDecrypt(key: Uint8Array, iv: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
}

export async function sealBytes(port: SyncCryptoPort, key: Uint8Array, plain: Uint8Array, aad: string): Promise<string> {
  const iv = port.randomBytes(GCM_IV_BYTES);
  if (iv.length !== GCM_IV_BYTES) throw new Error('Zufallsquelle liefert keine 12 Byte');
  const sealed = await port.aesGcmEncrypt(key, iv, plain, utf8Encode(aad));
  return base64Encode(concatBytes(iv, sealed));
}

/** Throws when the text is not a sealed value or does not open with this key and AAD. */
export async function openBytes(port: SyncCryptoPort, key: Uint8Array, sealed: string, aad: string): Promise<Uint8Array> {
  const bytes = base64Decode(sealed);
  if (!bytes || bytes.length < GCM_IV_BYTES + GCM_TAG_BYTES) throw new Error('Chiffrat ist ungültig');
  return port.aesGcmDecrypt(key, bytes.subarray(0, GCM_IV_BYTES), bytes.subarray(GCM_IV_BYTES), utf8Encode(aad));
}

/** The workspace key: 32 random bytes and an 8-byte id (hex) that the envelopes and the manifest name. */
export interface WorkspaceKey {
  keyId: string;
  key: Uint8Array;
}

export const KEY_ID_RE = /^[0-9a-f]{16}$/;

/** CipherPort of a workspace: seals and opens text (UTF-8) with its key; envelopes carry `workspaceId` and `keyId`. */
export function createCipher(port: SyncCryptoPort, workspaceId: string, wk: WorkspaceKey): CipherPort {
  if (wk.key.length !== AES_KEY_BYTES || !KEY_ID_RE.test(wk.keyId)) throw new Error('Schlüssel ist ungültig');
  const key = wk.key.slice();
  return {
    workspaceId,
    keyId: wk.keyId,
    seal: (plain, aad) => sealBytes(port, key, utf8Encode(plain), aad),
    open: async (sealed, aad) => utf8Decode(await openBytes(port, key, sealed, aad)),
  };
}
