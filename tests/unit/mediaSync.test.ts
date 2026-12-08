// Media bytes through the sync (r13-s6 requirement 6): sealed files `assets/<xx>/<name>.json` beside the log, never in it. Checked:
// the name is an HMAC of variant and id under a key derived from the workspace key (no plain hash in the target), deterministic
// for one workspace and different for another; the envelope opens only under its own name's AAD (workspace, key, medium,
// variant); a stored image whose hash is not its id is refused; the media phase uploads once (idempotent – a second device or a
// second run writes nothing), the other device loads the preview along and the stored image on demand; over MemoryTransport and
// the GitHub stand-in (nested folders, a file over 1 MB read raw), and „Cloud-Daten löschen“ removes the nested files.

import { describe, expect, it } from 'vitest';

import { assetIdOf } from '../../src/core/media/assets';
import { ASSET_SYNC_FILE_MAX_CHARS } from '../../src/core/domain/limits';
import { type WorkspaceKey } from '../../src/core/sync/aesGcm';
import {
  assetFileKey,
  createAssetCipher,
  downloadAssetFile,
  eagerVariant,
  type LocalAssetBytes,
  syncAssetFiles,
  uploadAssetFile,
} from '../../src/core/sync/assetFiles';
import { type HttpFetch, type HttpPort } from '../../src/core/sync/fileStore';
import { githubStore } from '../../src/core/sync/github';
import { deleteWorkspaceFiles, httpTransport } from '../../src/core/sync/httpTransport';
import { assertAssetPath, MemoryTransport } from '../../src/core/sync/transport';
import { FakeGitHub } from '../fakes/githubFake';
import { coverageTimeout } from './coverageRun';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 9, 28, 9, 0, 0);
const crypto = webCryptoPort();
const key = (seed: number): WorkspaceKey => ({ keyId: seed.toString(16).padStart(16, '0'), key: Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + seed) & 0xff) });
const WS = 'ws-11111111-2222-4333-8444-555555555555';

const bytesOf = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);
const PHOTO = bytesOf(40_000);
const PHOTO_ID = assetIdOf(PHOTO);
const PREVIEW = bytesOf(3_000, 9);

/** A device's byte store in memory. */
function memoryBytes(initial: [string, Uint8Array][] = []): LocalAssetBytes & { map: Map<string, Uint8Array> } {
  const map = new Map(initial);
  return {
    map,
    has: async (ref) => map.has(assetFileKey(ref)),
    get: async (ref) => map.get(assetFileKey(ref)),
    put: async (ref, bytes) => {
      map.set(assetFileKey(ref), bytes);
    },
  };
}

const record = { id: PHOTO_ID, mime: 'image/jpeg', preview: { mime: 'image/jpeg' } };

function portFor(gh: FakeGitHub): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    const r = gh.handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (n: string) => r.headers[n.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => T };
}

describe('names and envelopes of media files', () => {
  it('the name is an HMAC (no plain hash), deterministic per workspace, other in another workspace; full and preview differ', () => {
    const c = createAssetCipher(crypto, WS, key(1));
    const full = c.pathOf(PHOTO_ID, 'full');
    expect(assertAssetPath(full)).toEqual([full.slice(0, 9), full.slice(10)]);
    expect(full).toMatch(/^assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/);
    expect(full.slice(7, 9)).toBe(full.slice(10, 12)); // the folder is the name's first two digits
    expect(full).not.toContain(PHOTO_ID.slice(7));
    expect(createAssetCipher(crypto, WS, key(1)).pathOf(PHOTO_ID, 'full')).toBe(full);
    expect(c.pathOf(PHOTO_ID, 'preview')).not.toBe(full);
    expect(createAssetCipher(crypto, 'ws-other', key(1)).pathOf(PHOTO_ID, 'full')).not.toBe(full);
    expect(createAssetCipher(crypto, WS, key(2)).pathOf(PHOTO_ID, 'full')).not.toBe(full);
  });

  it('sealed and opened; the envelope holds neither the id nor the bytes; it does not open as another medium, variant, workspace or key', async () => {
    const c = createAssetCipher(crypto, WS, key(1));
    const sealed = await c.seal(PHOTO, PHOTO_ID, 'full');
    const env = JSON.parse(sealed) as Record<string, unknown>;
    expect(Object.keys(env).sort()).toEqual(['enc', 'kid', 'v', 'ws']);
    expect(sealed).not.toContain(PHOTO_ID);
    expect(await c.open(sealed, PHOTO_ID, 'full')).toEqual(PHOTO);
    await expect(c.open(sealed, PHOTO_ID, 'preview')).rejects.toThrow();
    await expect(c.open(sealed, assetIdOf(PREVIEW), 'full')).rejects.toThrow();
    await expect(createAssetCipher(crypto, 'ws-other', key(1)).open(sealed, PHOTO_ID, 'full')).rejects.toThrow('anderen Arbeitsbereich');
    await expect(createAssetCipher(crypto, WS, key(2)).open(sealed, PHOTO_ID, 'full')).rejects.toThrow('anderen Schlüssel');
    await expect(c.open('kein json', PHOTO_ID, 'full')).rejects.toThrow('kein Umschlag');
  });

  it('a stored image whose bytes are not its id is refused (a preview has no such id: the AAD guards it)', async () => {
    const c = createAssetCipher(crypto, WS, key(1));
    const fakeId = assetIdOf(PREVIEW);
    const sealed = await c.seal(PHOTO, fakeId, 'full');
    await expect(c.open(sealed, fakeId, 'full')).rejects.toThrow('passt nicht zu ihrer Id');
    const preview = await c.seal(PREVIEW, PHOTO_ID, 'preview');
    expect(await c.open(preview, PHOTO_ID, 'preview')).toEqual(PREVIEW);
  });
});

describe('the media phase over MemoryTransport', () => {
  it('device A uploads both variants once; a second run and device B write nothing; B loads the preview, the stored image on demand', async () => {
    const t = new MemoryTransport();
    const c = createAssetCipher(crypto, WS, key(1));
    const a = memoryBytes([
      [`full:${PHOTO_ID}`, PHOTO],
      [`preview:${PHOTO_ID}`, PREVIEW],
    ]);
    const first = await syncAssetFiles({ records: [record], transport: t, cipher: c, uploaded: new Set(), local: a, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(first.uploaded.sort()).toEqual([`full:${PHOTO_ID}`, `preview:${PHOTO_ID}`]);
    expect([...t.files.keys()].filter((p) => p.startsWith('assets/')).sort()).toEqual([c.pathOf(PHOTO_ID, 'full'), c.pathOf(PHOTO_ID, 'preview')].sort());
    // nothing of the picture in the log or a snapshot: only sealed files under assets/
    expect([...t.logs.values(), ...t.snapshots.values()].join('')).toBe('');
    const before = new Map(t.files);
    // a second run with the list of uploaded files: no request at all
    const again = await syncAssetFiles({ records: [record], transport: t, cipher: c, uploaded: new Set(first.uploaded), local: a, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(again).toEqual({ uploaded: [], downloaded: [], missing: [], failed: [] });
    // device B: has nothing, loads the preview along; the stored image comes when it is opened
    const b = memoryBytes();
    const onB = await syncAssetFiles({ records: [record], transport: t, cipher: c, uploaded: new Set(), local: b, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(onB.downloaded).toEqual([eagerVariant(record)]);
    expect(b.map.get(`preview:${PHOTO_ID}`)).toEqual(PREVIEW);
    expect(b.map.has(`full:${PHOTO_ID}`)).toBe(false);
    expect(await downloadAssetFile(t, c, { id: PHOTO_ID, variant: 'full' })).toEqual(PHOTO);
    // the same upload again by B (same bytes, same name): „there already“, the file unchanged
    expect(await uploadAssetFile(t, c, { id: PHOTO_ID, variant: 'full' }, PHOTO, ASSET_SYNC_FILE_MAX_CHARS)).toBe('exists');
    expect(t.files).toEqual(before);
  });

  it('a medium no device has uploaded yet is missing (asked again next run); a file over the limit is not written; a foreign file is not stored', async () => {
    const t = new MemoryTransport();
    const c = createAssetCipher(crypto, WS, key(1));
    const b = memoryBytes();
    const r = await syncAssetFiles({ records: [record], transport: t, cipher: c, uploaded: new Set(), local: b, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(r.missing).toEqual([{ id: PHOTO_ID, variant: 'preview' }]);
    const big = memoryBytes([[`full:${PHOTO_ID}`, PHOTO]]);
    const tooLarge = await syncAssetFiles({ records: [{ id: PHOTO_ID, mime: 'image/jpeg' }], transport: t, cipher: c, uploaded: new Set(), local: big, maxChars: 1000 });
    expect(tooLarge.failed.map((f) => f.message)).toEqual(['Datei für den Sync zu groß']);
    expect([...t.files.keys()].some((p) => p.startsWith('assets/'))).toBe(false);
    // a file sealed in another workspace under this name: named, never stored
    t.files.set(c.pathOf(PHOTO_ID, 'preview'), await createAssetCipher(crypto, 'ws-other', key(1)).seal(PREVIEW, PHOTO_ID, 'preview'));
    const foreign = await syncAssetFiles({ records: [record], transport: t, cipher: c, uploaded: new Set(), local: b, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(foreign.failed).toHaveLength(1);
    expect(b.map.size).toBe(0);
  });

  it('a transport path that is not a media file is refused', async () => {
    const t = new MemoryTransport();
    await expect(t.writeAsset('assets/sha256-x.jpg', 'x')).rejects.toThrow('keine Mediendatei');
    await expect(t.readAsset('log/a.jsonl')).rejects.toThrow('keine Mediendatei');
  });
});

describe('the media phase over the GitHub stand-in (requirement 9)', () => {
  it('nested folders, idempotent upload, the other device reads it (over 1 MB raw); deleting the workspace removes the nested files', async () => {
    const gh = new FakeGitHub();
    gh.put('README.md', 'Mein Repo');
    const store = githubStore({ owner: gh.owner, repo: gh.repo, dir: 'daten', token: gh.token, author: 'Chrome · Windows' }, portFor(gh));
    const c = createAssetCipher(crypto, WS, key(1));
    // a stored image of 1.2 MB: its sealed file is over GitHub's 1 MB of JSON content – read raw
    const large = bytesOf(1_200_000, 3);
    const largeId = assetIdOf(large);
    const a = memoryBytes([
      [`full:${PHOTO_ID}`, PHOTO],
      [`preview:${PHOTO_ID}`, PREVIEW],
      [`full:${largeId}`, large],
    ]);
    const records = [record, { id: largeId, mime: 'image/png' }];
    const up = await syncAssetFiles({ records, transport: httpTransport(store), cipher: c, uploaded: new Set(), local: a, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(up.uploaded).toHaveLength(3);
    const paths = [...gh.files.keys()].filter((p) => p.startsWith('daten/assets/'));
    expect(paths).toHaveLength(3);
    for (const p of paths) expect(p).toMatch(/^daten\/assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/);
    expect(JSON.stringify([...gh.files])).not.toContain(PHOTO_ID);
    // again from another transport (device B), same bytes: GitHub answers „exists“ – no new commit
    const commits = gh.commits.length;
    expect(await uploadAssetFile(httpTransport(store), c, { id: PHOTO_ID, variant: 'full' }, PHOTO, ASSET_SYNC_FILE_MAX_CHARS)).toBe('exists');
    expect(gh.commits.length).toBe(commits);
    // device B loads both eager variants (the large one has no preview: its stored image), the large one through the raw type
    const b = memoryBytes();
    const down = await syncAssetFiles({ records, transport: httpTransport(store), cipher: c, uploaded: new Set(), local: b, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(down.downloaded).toHaveLength(2);
    expect(b.map.get(`full:${largeId}`)).toEqual(large);
    expect(gh.log.some((l) => l.startsWith('GET') && l.includes('/daten/assets/') && l.endsWith('?raw'))).toBe(true);
    // „Trennen und Cloud-Daten löschen“: the nested media files go too, the foreign file stays
    gh.put('daten/manifest.json', '{}');
    await deleteWorkspaceFiles(store);
    expect([...gh.files.keys()]).toEqual(['README.md']);
    // the default limit (30 s since 2026-11-19), longer only while coverage is collected (R13-W3-B1)
  }, coverageTimeout(30_000));
});
