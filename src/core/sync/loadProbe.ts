// The load test of the probe (r13-sip, P-SIP-2, GER-7): does the sync's JavaScript hold up under Hermes at Robin's size? Only core
// functions, no Swift: a synthetic stock of LOAD_ITEMS items with notes sealed as a snapshot (encodeSnapshot, sealSnapshot),
// written, read, opened and compared; two images of LOAD_IMAGE_BYTES over the media path (each variant sealed, the limit
// ASSET_SYNC_FILE_MAX_CHARS) written and read; SHA-256 over one image; fflate packing and unpacking about LOAD_ZIP_BYTES. Written
// is only to the page's `files` (the probe's own subfolder `shoji-probe/<id>/`, else memory), which the test removes again. Bytes
// come from a fixed pseudo-random sequence (xorshift32 with a seed), never from the crypto port's randomBytes (at most 1024 bytes;
// the port gives only the 12-byte IVs). The result names per part its time, whether it worked and its size – no contents.

import type { Column, Item } from '../domain/types';
import { ASSET_SYNC_FILE_MAX_CHARS } from '../domain/limits';
import { readZip, writeZip } from '../exchange/zip';
import { assetIdOf } from '../media/assets';
import { AES_KEY_BYTES, createCipher, type SyncCryptoPort } from './aesGcm';
import { type AssetFileRef, createAssetCipher, downloadAssetFile, uploadAssetFile } from './assetFiles';
import { decodeSnapshot, sealSnapshot } from './cipher';
import { folderCodeOf } from './folderStore';
import { packHlc } from './hlc';
import { createLogLine } from './logCodec';
import { mergeLines } from './merge';
import { stateToOps } from './ops';
import { emptySyncData } from './schema';
import { sha256Bytes } from './sha256';
import { encodeSnapshot, sameSnapshotState } from './snapshot';

/** Robin's stock (P-SIP-2): 1074 items, with notes. */
export const LOAD_ITEMS = 1074;
export const LOAD_IMAGE_BYTES = 2 * 1024 * 1024;
export const LOAD_PREVIEW_BYTES = 200 * 1024;
export const LOAD_ZIP_BYTES = 3 * 1024 * 1024;
const SEED = 0x5eed1074;
/** A fixed time for the ZIP entries (a ZIP's date lies between 1980 and 2099). */
const ZIP_MTIME = Date.UTC(2026, 0, 1);

export type LoadPart = 'stock' | 'seal' | 'write' | 'read' | 'open' | 'sha256' | 'mediaWrite' | 'mediaRead' | 'zip' | 'unzip';
export const LOAD_PARTS: readonly LoadPart[] = ['stock', 'seal', 'write', 'read', 'open', 'sha256', 'mediaWrite', 'mediaRead', 'zip', 'unzip'];
export const LOAD_PART_LABEL: Record<LoadPart, string> = {
  stock: `Bestand ${LOAD_ITEMS} Elemente aufbauen`,
  seal: 'Snapshot versiegeln',
  write: 'Snapshot schreiben',
  read: 'Snapshot lesen',
  open: 'Snapshot öffnen und vergleichen',
  sha256: 'SHA-256 über ein Bild',
  mediaWrite: 'Bilder versiegeln und schreiben',
  mediaRead: 'Bilder lesen und öffnen',
  zip: 'fflate packen',
  unzip: 'fflate entpacken',
};

export interface LoadPartResult {
  part: LoadPart;
  ok: boolean;
  ms: number;
  /** Bytes (or characters of a text) the part handled. */
  size?: number;
  /** Message of the error, or 'mismatch', 'skipped'. Never contents. */
  error?: string;
}

export interface LoadResult {
  where: 'folder' | 'memory';
  /** Memory although a probe folder was held (R13-SIP-B3): 'manifest', 'sync-data' (G1 refuses it now) or the listing's code. */
  memoryReason?: string;
  startedAt: number;
  endedAt: number;
  parts: LoadPartResult[];
  /** undefined = removed again; else the message. */
  cleanup?: string;
}

/** Where the test writes: the probe's own subfolder (the page maps names into it) or memory. */
export interface LoadFiles {
  write(name: string, text: string): Promise<void>;
  read(name: string): Promise<string | undefined>;
  remove(name: string): Promise<void>;
}

export interface LoadSizes {
  items: number;
  imageBytes: number;
  previewBytes: number;
  zipBytes: number;
}

export interface LoadDeps {
  crypto: SyncCryptoPort;
  now(): number;
  deviceId: string;
  /** The probe folder's own subfolder; without it memory. */
  files?: LoadFiles;
  /** Why there are no `files` although a probe folder is held (folderProbe heldProbeFiles); into the result. */
  memoryReason?: string;
  /** Lets the page paint between the parts. */
  pause?(): Promise<void>;
  onPart?(part: LoadPart): void;
  /** Tests only: smaller sizes. */
  sizes?: Partial<LoadSizes>;
}

/** A fixed pseudo-random byte sequence (xorshift32): the same bytes for the same seed, on every device. */
export function pseudoRandomBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < length; i += 4) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    out[i] = x & 0xff;
    if (i + 1 < length) out[i + 1] = (x >>> 8) & 0xff;
    if (i + 2 < length) out[i + 2] = (x >>> 16) & 0xff;
    if (i + 3 < length) out[i + 3] = (x >>> 24) & 0xff;
  }
  return out;
}

const WORDS = ['Termin', 'Notiz', 'Woche', 'Plan', 'Aufgabe', 'Liste', 'morgen', 'später', 'kurz', 'lang', 'wichtig', 'offen', 'fertig', 'Idee'];

/** Text of `words` words chosen by the pseudo-random bytes (no real content). */
function syntheticText(bytes: Uint8Array, from: number, words: number): string {
  const out: string[] = [];
  for (let i = 0; i < words; i++) out.push(WORDS[bytes[(from + i) % bytes.length] % WORDS.length]);
  return out.join(' ');
}

/** The synthetic stock: one column, `count` items, each with a note (about 40 words). */
export function syntheticStock(count: number, at: number): { columns: Column[]; items: Item[] } {
  const bytes = pseudoRandomBytes(4096, SEED);
  const column: Column = { id: 'probe-c1', name: 'Probe', colorKey: 'blue', order: 0, createdAt: at, updatedAt: at };
  const items: Item[] = Array.from({ length: count }, (_, i) => ({
    id: `probe-i${i}`,
    title: syntheticText(bytes, i * 7, 4),
    note: syntheticText(bytes, i * 13, 40),
    columnId: column.id,
    week: '2026-W46',
    sortKey: `a${i.toString(36)}`,
    createdAt: at,
    updatedAt: at,
  }));
  return { columns: [column], items };
}

const sameBytes = (a: Uint8Array, b: Uint8Array | undefined) => !!b && a.length === b.length && a.every((x, i) => x === b[i]);
/** The folder module's code, else the error's kind and message (the data are synthetic; folder paths never get in). */
const messageOf = (e: unknown) => folderCodeOf(e) ?? (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 120);

/** Runs the load test. Never throws: failures are in the result. */
export async function runLoadProbe(deps: LoadDeps): Promise<LoadResult> {
  const { now } = deps;
  const sizes: LoadSizes = { items: LOAD_ITEMS, imageBytes: LOAD_IMAGE_BYTES, previewBytes: LOAD_PREVIEW_BYTES, zipBytes: LOAD_ZIP_BYTES, ...deps.sizes };
  const memory = new Map<string, string>();
  const files: LoadFiles = deps.files ?? {
    write: async (name, text) => void memory.set(name, text),
    read: async (name) => memory.get(name),
    remove: async (name) => void memory.delete(name),
  };
  const result: LoadResult = { where: deps.files ? 'folder' : 'memory', ...(!deps.files && deps.memoryReason ? { memoryReason: deps.memoryReason } : {}), startedAt: now(), endedAt: 0, parts: [] };
  const writtenNames: string[] = [];

  const part = async <T>(id: LoadPart, run: () => Promise<{ value: T; size?: number; error?: string }>, needs = true): Promise<T | undefined> => {
    if (!needs) {
      result.parts.push({ part: id, ok: false, ms: 0, error: 'skipped' });
      return undefined;
    }
    deps.onPart?.(id);
    await deps.pause?.();
    const t = now();
    try {
      const r = await run();
      result.parts.push({ part: id, ok: !r.error, ms: now() - t, ...(r.size !== undefined ? { size: r.size } : {}), ...(r.error ? { error: r.error } : {}) });
      return r.error ? undefined : r.value;
    } catch (e) {
      result.parts.push({ part: id, ok: false, ms: now() - t, error: messageOf(e) });
      return undefined;
    }
  };
  const put = async (name: string, text: string) => {
    await files.write(name, text);
    writtenNames.push(name);
  };

  // the key: pseudo-random too – only the IVs come from the port
  const workspaceKey = { keyId: '5eed10745eed1074', key: pseudoRandomBytes(AES_KEY_BYTES, SEED ^ 0xa5a5a5a5) };
  const workspaceId = 'probe-0000-4000-8000-000000000000';
  const hlc = packHlc({ wall: result.startedAt, counter: 0, node: deps.deviceId });

  const state = await part('stock', async () => {
    const data = { ...emptySyncData(), ...syntheticStock(sizes.items, result.startedAt) };
    const lines = stateToOps(data, hlc, deps.deviceId).map((op, i) => createLogLine(op, i + 1));
    return { value: mergeLines(undefined, lines), size: lines.length };
  });
  const cipher = createCipher(deps.crypto, workspaceId, workspaceKey);
  const sealed = await part(
    'seal',
    async () => {
      const text = await sealSnapshot(encodeSnapshot(state!, deps.deviceId, hlc), deps.deviceId, cipher);
      return { value: text, size: text.length };
    },
    state !== undefined,
  );
  const stored = await part(
    'write',
    async () => {
      await put('last-snapshot.json', sealed!);
      return { value: true, size: sealed!.length };
    },
    sealed !== undefined,
  );
  const back = await part(
    'read',
    async () => {
      const text = await files.read('last-snapshot.json');
      return { value: text, size: text?.length ?? 0, ...(text === sealed ? {} : { error: 'mismatch' }) };
    },
    stored === true,
  );
  await part(
    'open',
    async () => {
      const decoded = await decodeSnapshot(back!, 'probe', cipher);
      const same = decoded.ok && sameSnapshotState(decoded.snapshot.state, state!);
      return { value: true, ...(same ? {} : { error: decoded.ok ? 'mismatch' : decoded.entry.reason }) };
    },
    back !== undefined,
  );

  const images = [pseudoRandomBytes(sizes.imageBytes, SEED + 1), pseudoRandomBytes(sizes.imageBytes, SEED + 2)];
  const previews = [pseudoRandomBytes(sizes.previewBytes, SEED + 3), pseudoRandomBytes(sizes.previewBytes, SEED + 4)];
  await part('sha256', async () => ({ value: sha256Bytes(images[0]), size: images[0].length }));
  const ids = images.map((bytes) => assetIdOf(bytes));
  const assets = createAssetCipher(deps.crypto, workspaceId, workspaceKey);
  // the media files' paths (assets/<xx>/<name>.json) flattened into the test's own names
  const names = new Map<string, string>();
  const nameOf = (path: string) => {
    let name = names.get(path);
    if (!name) names.set(path, (name = `last-medium-${names.size + 1}.json`));
    return name;
  };
  const transport = {
    readAsset: (path: string) => files.read(nameOf(path)),
    writeAsset: async (path: string, text: string) => {
      await put(nameOf(path), text);
      return true;
    },
  };
  const refs: { ref: AssetFileRef; bytes: Uint8Array }[] = ids.flatMap((id, i) => [
    { ref: { id, variant: 'full' as const }, bytes: images[i] },
    { ref: { id, variant: 'preview' as const }, bytes: previews[i] },
  ]);
  const uploaded = await part('mediaWrite', async () => {
    let size = 0;
    for (const { ref, bytes } of refs) {
      const r = await uploadAssetFile(transport, assets, ref, bytes, ASSET_SYNC_FILE_MAX_CHARS);
      if (r !== 'written') return { value: false, error: r };
      size += bytes.length;
    }
    return { value: true, size };
  });
  await part(
    'mediaRead',
    async () => {
      let size = 0;
      for (const { ref, bytes } of refs) {
        const got = await downloadAssetFile(transport, assets, ref);
        if (!sameBytes(bytes, got)) return { value: false, error: 'mismatch' };
        size += bytes.length;
      }
      return { value: true, size };
    },
    uploaded === true,
  );

  // about LOAD_ZIP_BYTES: half incompressible, half text
  const textBytes = new TextEncoder().encode(syntheticText(pseudoRandomBytes(65_536, SEED + 5), 0, Math.ceil(sizes.zipBytes / 2 / 7)).slice(0, sizes.zipBytes / 2));
  const zipFiles = [
    { path: 'probe/zufall.bin', bytes: pseudoRandomBytes(sizes.zipBytes / 2, SEED + 6) },
    { path: 'probe/text.txt', bytes: textBytes },
  ];
  const zipped = await part('zip', async () => {
    const bytes = writeZip(zipFiles, ZIP_MTIME);
    return { value: bytes, size: zipFiles.reduce((n, f) => n + f.bytes.length, 0) };
  });
  await part(
    'unzip',
    async () => {
      const read = readZip(zipped!);
      const same = read.files.length === zipFiles.length && zipFiles.every((f) => sameBytes(f.bytes, read.files.find((r) => r.path === f.path)?.bytes));
      return { value: true, size: zipped!.length, ...(same ? {} : { error: 'mismatch' }) };
    },
    zipped !== undefined,
  );

  try {
    for (const name of writtenNames) await files.remove(name);
  } catch (e) {
    result.cleanup = messageOf(e);
  }
  return { ...result, endedAt: now() };
}
