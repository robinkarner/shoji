// Media bytes in the sync target (r13-s6 requirement 6, ADR 0016 point 4): never in the log – each stored image and each preview
// is a file of its own, sealed with the workspace key: `assets/<xx>/<name>.json` with name = HMAC-SHA256 of „<variant>:<id>“
// under a key derived from the workspace key (HKDF, info ASSET_NAME_INFO) – the provider cannot tell which picture a file is
// (a plain hash would let it recognise known files) – and <xx> its first two hex digits (no folder with thousands of files). The
// file is an envelope `{ v: 2, ws, kid, enc }`; the AAD binds it to workspace, key, medium and variant
// (`bsync2-asset:<ws>:<kid>:<id>:<variant>`), so a file moved to another name or workspace does not open. The name depends on
// the content only: uploading is idempotent (written once, „there already“ on every further try, by any device). The stored
// image is checked after opening: its SHA-256 must be its id. Pure TypeScript over the crypto port of the platform.

import { assetIdOf } from '../media/assets';
import { AES_KEY_BYTES, KEY_ID_RE, openBytes, sealBytes, type SyncCryptoPort, type WorkspaceKey } from './aesGcm';
import { canonicalJson, isPlainObject } from './canonical';
import { AAD_PREFIX, ENVELOPE_VERSION } from './cipher';
import { isFileStoreError } from './fileStore';
import { hkdfSha256, hmacSha256 } from './hkdf';
import { toHex, utf8Encode } from './sha256';
import { ASSETS_DIR } from './transport';

/** The stored image or its preview. */
export type AssetFileVariant = 'full' | 'preview';

/** HKDF info of the key that names media files (a stored name: tests/unit/storedNames.test.ts). */
export const ASSET_NAME_INFO = 'bsync2 asset name';

/** Seals and opens the media files of one workspace and names them. */
export interface AssetCipher {
  readonly workspaceId: string;
  readonly keyId: string;
  /** `assets/<xx>/<name>.json` of a medium's variant. */
  pathOf(id: string, variant: AssetFileVariant): string;
  seal(bytes: Uint8Array, id: string, variant: AssetFileVariant): Promise<string>;
  /** The bytes, or throws (wrong key, wrong file, changed bytes, a stored image whose hash is not its id). */
  open(text: string, id: string, variant: AssetFileVariant): Promise<Uint8Array>;
}

function assetAad(workspaceId: string, keyId: string, id: string, variant: AssetFileVariant): string {
  return `${AAD_PREFIX.asset}:${workspaceId}:${keyId}:${id}:${variant}`;
}

/** The cipher of a workspace's media files (the same key as its log, a key of its own for the names). */
export function createAssetCipher(port: SyncCryptoPort, workspaceId: string, wk: WorkspaceKey): AssetCipher {
  if (wk.key.length !== AES_KEY_BYTES || !KEY_ID_RE.test(wk.keyId)) throw new Error('Schlüssel ist ungültig');
  const key = wk.key.slice();
  const nameKey = hkdfSha256(key, utf8Encode(workspaceId), utf8Encode(ASSET_NAME_INFO), 32);
  return {
    workspaceId,
    keyId: wk.keyId,
    pathOf(id, variant) {
      const name = toHex(hmacSha256(nameKey, utf8Encode(`${variant}:${id}`)));
      return `${ASSETS_DIR}/${name.slice(0, 2)}/${name}.json`;
    },
    async seal(bytes, id, variant) {
      const enc = await sealBytes(port, key, bytes, assetAad(workspaceId, wk.keyId, id, variant));
      return canonicalJson({ v: ENVELOPE_VERSION, ws: workspaceId, kid: wk.keyId, enc });
    },
    async open(text, id, variant) {
      let env: unknown;
      try {
        env = JSON.parse(text);
      } catch {
        throw new Error('Mediendatei ist kein Umschlag');
      }
      if (!isPlainObject(env) || env.v !== ENVELOPE_VERSION || typeof env.enc !== 'string') throw new Error('Mediendatei ist kein Umschlag');
      if (env.ws !== workspaceId) throw new Error('Mediendatei stammt aus einem anderen Arbeitsbereich');
      if (env.kid !== wk.keyId) throw new Error('Mediendatei ist mit einem anderen Schlüssel verschlüsselt');
      const bytes = await openBytes(port, key, env.enc, assetAad(workspaceId, wk.keyId, id, variant));
      if (variant === 'full' && assetIdOf(bytes) !== id) throw new Error('Mediendatei passt nicht zu ihrer Id');
      return bytes;
    },
  };
}

/** What the media files need of a transport (SyncTransport.readAsset / writeAsset). */
export interface AssetFileTransport {
  readAsset(path: string): Promise<string | undefined>;
  /** Only when missing: true = written, false = there already. */
  writeAsset(path: string, text: string): Promise<boolean>;
}

/** A medium's variant this device has or wants: id, variant and the key of the device-local list of uploaded files. */
export interface AssetFileRef {
  id: string;
  variant: AssetFileVariant;
}

/** Key of a variant in the device-local list of uploaded files. */
export const assetFileKey = (ref: AssetFileRef) => `${ref.variant}:${ref.id}`;

/** The variants a record has (the stored image always, the preview when it has one). */
export function assetVariants(asset: { id: string; preview?: unknown }): AssetFileRef[] {
  return asset.preview ? [{ id: asset.id, variant: 'full' }, { id: asset.id, variant: 'preview' }] : [{ id: asset.id, variant: 'full' }];
}

/** The variant a device loads along with a sync run (the preview; a medium without one is its own preview). */
export function eagerVariant(asset: { id: string; preview?: unknown }): AssetFileRef {
  return { id: asset.id, variant: asset.preview ? 'preview' : 'full' };
}

/** Upload one variant: sealed and written once (idempotent – a file there already is the same). */
export async function uploadAssetFile(t: AssetFileTransport, c: AssetCipher, ref: AssetFileRef, bytes: Uint8Array, maxChars: number): Promise<'written' | 'exists' | 'too-large'> {
  const text = await c.seal(bytes, ref.id, ref.variant);
  if (text.length > maxChars) return 'too-large';
  return (await t.writeAsset(c.pathOf(ref.id, ref.variant), text)) ? 'written' : 'exists';
}

/** Download one variant: its bytes, or undefined when the target does not have it (yet). Throws when it does not open. */
export async function downloadAssetFile(t: AssetFileTransport, c: AssetCipher, ref: AssetFileRef): Promise<Uint8Array | undefined> {
  const text = await t.readAsset(c.pathOf(ref.id, ref.variant));
  return text === undefined ? undefined : c.open(text, ref.id, ref.variant);
}

/** The bytes of this device (the platform's store, src/platform/assets). */
export interface LocalAssetBytes {
  has(ref: AssetFileRef): Promise<boolean>;
  get(ref: AssetFileRef): Promise<Uint8Array | undefined>;
  put(ref: AssetFileRef, bytes: Uint8Array, mime: string): Promise<void>;
}

/** A record as the media phase needs it. */
export interface AssetFileRecord {
  id: string;
  mime: string;
  preview?: { mime: string };
}

export interface AssetSyncResult {
  /** Keys (assetFileKey) the target has now – written by this run or found there already. */
  uploaded: string[];
  /** Variants loaded into this device's store. */
  downloaded: AssetFileRef[];
  /** Eager variants the target does not have yet (another device has not uploaded them). */
  missing: AssetFileRef[];
  /** Variants that failed (too large, does not open): the next run tries again. */
  failed: { ref: AssetFileRef; message: string }[];
}

/** Which MIME type a variant of a record is stored in. */
export const variantMime = (record: AssetFileRecord, variant: AssetFileVariant) => (variant === 'preview' ? (record.preview?.mime ?? record.mime) : record.mime);

/**
 * The media phase of a sync run (r13-s6 requirement 6), after the log: (1) every variant this device has and has not uploaded to
 * this workspace yet goes up (idempotent); (2) every record's eager variant this device lacks comes down (the preview; the
 * stored image of one with a preview only when it is opened – downloadAssetFile on demand). One file after another; an error of
 * the store (offline, rate limit) ends the phase and is thrown – what was done is in the result of the next run.
 */
export async function syncAssetFiles(input: {
  records: readonly AssetFileRecord[];
  transport: AssetFileTransport;
  cipher: AssetCipher;
  uploaded: ReadonlySet<string>;
  local: LocalAssetBytes;
  maxChars: number;
}): Promise<AssetSyncResult> {
  const { records, transport, cipher, local } = input;
  const result: AssetSyncResult = { uploaded: [], downloaded: [], missing: [], failed: [] };
  for (const record of records) {
    for (const ref of assetVariants(record)) {
      if (input.uploaded.has(assetFileKey(ref))) continue;
      const bytes = (await local.has(ref)) ? await local.get(ref) : undefined;
      if (!bytes) continue;
      const done = await uploadAssetFile(transport, cipher, ref, bytes, input.maxChars);
      if (done === 'too-large') result.failed.push({ ref, message: 'Datei für den Sync zu groß' });
      else result.uploaded.push(assetFileKey(ref));
    }
  }
  for (const record of records) {
    const ref = eagerVariant(record);
    if (await local.has(ref)) continue;
    let bytes: Uint8Array | undefined;
    try {
      bytes = await downloadAssetFile(transport, cipher, ref);
    } catch (e) {
      // the store failed (offline, rate limit, login): the phase ends; a file that does not open (another workspace's, changed
      // bytes) is never stored – named, the next run asks again
      if (isFileStoreError(e)) throw e;
      result.failed.push({ ref, message: e instanceof Error ? e.message : String(e) });
      continue;
    }
    if (!bytes) {
      result.missing.push(ref);
      continue;
    }
    await local.put(ref, bytes, variantMime(record, ref.variant));
    result.downloaded.push(ref);
  }
  return result;
}
