// Media in the store (r13-s6 requirements 1 and 2, early check (a)–(c)): records in the main database, their references
// derived from the documents in the same transaction, bytes ONLY in their own database `boardy-assets` (ArrayBuffer with MIME),
// the export and import of records without bytes, and a medium through the sync: the record travels in the log, its bytes never.
// Real Dexie over fake-indexeddb; every test uses its own database names.

import { describe, expect, it } from 'vitest';

import type { Asset, Document } from '../../src/core/domain/types';
import { assetIdOf, assetLink } from '../../src/core/media/assets';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle } from '../../src/core/store/repository';
import { runSync } from '../../src/core/sync/engine';
import { checkOp, diffToOps } from '../../src/core/sync/ops';
import { emptySyncData } from '../../src/core/sync/schema';
import { packHlc, tickHlc, zeroHlc } from '../../src/core/sync/hlc';
import { MemoryTransport } from '../../src/core/sync/transport';
import { createAssetStore } from '../../src/platform/assets/assetStore.web';

let n = 0;
const T = Date.UTC(2026, 9, 28, 9, 0, 0);

/** Bytes that stand for a stored JPEG (their hash is the id). */
const PHOTO_BYTES = new Uint8Array(Array.from({ length: 50_000 }, (_, i) => (i * 31 + 7) % 256));
const PHOTO = assetIdOf(PHOTO_BYTES);

const asset = (over: Partial<Asset> = {}): Asset => ({
  id: PHOTO,
  kind: 'image',
  mime: 'image/jpeg',
  bytes: PHOTO_BYTES.byteLength,
  width: 2048,
  height: 1536,
  preview: { mime: 'image/jpeg', bytes: 4000, width: 512, height: 384 },
  origin: { source: 'paste', originalBytes: 3_000_000, originalMime: 'image/heic' },
  createdAt: T,
  updatedAt: T,
  ...over,
});
const doc = (id: string, markdown: string): Document => ({ id, title: '', markdown, kind: 'document', createdAt: T, updatedAt: T });

/** Every value of every table of a database: none is binary, none a long string (the place bytes would take). */
async function expectNoBytes(db: ReturnType<typeof createDb>): Promise<void> {
  const walk = (v: unknown, path: string): void => {
    expect(ArrayBuffer.isView(v) || v instanceof ArrayBuffer || (typeof Blob !== 'undefined' && v instanceof Blob), path).toBe(false);
    if (typeof v === 'string') expect(v.length, path).toBeLessThan(10_000);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  for (const t of db.tables) walk(await t.toArray(), t.name);
}

describe('media records and references in the repository (Dexie)', () => {
  it('a record is written through applyChangeSet and read back; the main database holds no byte of it', async () => {
    const db = createDb(`media-${n++}`);
    const repo = createRepository(db);
    await repo.applyChangeSet({ assets: [asset()] });
    expect(await repo.assets.get(PHOTO)).toEqual(asset());
    expect(await repo.assets.list()).toEqual([asset()]);
    await expectNoBytes(db);
    await repo.applyChangeSet({ deleteAssetIds: [PHOTO] });
    expect(await repo.assets.list()).toEqual([]);
  });

  it('the references follow every write of a document in its transaction: added, changed, removed with the document', async () => {
    const repo = createRepository(createDb(`media-refs-${n++}`));
    const other = `sha256-${'e'.repeat(64)}`;
    await repo.documents.put(doc('d1', `# Notiz\n${assetLink(PHOTO, 'image/jpeg', 'Tafel')}`));
    expect(await repo.assets.refs()).toEqual([{ ownerKind: 'document', ownerId: 'd1', assetId: PHOTO }]);
    // a text edit: the old reference goes, the new one comes; another document keeps its own
    await repo.applyChangeSet({ documents: [doc('d1', `![x](assets/${other}.png)`), doc('d2', assetLink(PHOTO, 'image/jpeg', 'y'))] });
    expect((await repo.assets.refs()).map((r) => `${r.ownerId}→${r.assetId.slice(7, 9)}`).sort()).toEqual(['d1→ee', `d2→${PHOTO.slice(7, 9)}`]);
    // the link removed from the text (undo of an insertion): no reference left for d1
    await repo.documents.put(doc('d1', 'ohne Bild'));
    expect((await repo.assets.refs()).map((r) => r.ownerId)).toEqual(['d2']);
    await repo.documents.delete('d2');
    expect(await repo.assets.refs()).toEqual([]);
  });

  it('export: records without bytes (no references, they are derived); import: records back, references rebuilt from the texts', async () => {
    const repo = createRepository(createDb(`media-export-${n++}`));
    await repo.applyChangeSet({ assets: [asset()], documents: [doc('d1', assetLink(PHOTO, 'image/jpeg', 'Tafel'))] });
    const json = await repo.exportJson();
    const bundle = JSON.parse(json) as Record<string, unknown>;
    expect(bundle.assets).toEqual([asset()]);
    expect(bundle).not.toHaveProperty('assetRefs');
    expect(json.length).toBeLessThan(5000); // 50 kB of bytes would never fit
    const target = createRepository(createDb(`media-import-${n++}`));
    await target.importJson(json);
    expect(await target.assets.list()).toEqual([asset()]);
    expect(await target.assets.refs()).toEqual([{ ownerKind: 'document', ownerId: 'd1', assetId: PHOTO }]);
  });

  it('the import check refuses a record that is no medium and reads an export without media as empty', () => {
    const base = { version: 1, columns: [], timeRanges: [], items: [], documents: [], itemDocuments: [] };
    expect(parseExportBundle(JSON.stringify(base)).assets).toEqual([]);
    expect(() => parseExportBundle(JSON.stringify({ ...base, assets: [{ ...asset(), id: 'bild-1' }] }))).toThrow('Medium „bild-1“: Id ist kein Inhalts-Hash');
    expect(() => parseExportBundle(JSON.stringify({ ...base, assets: 'x' }))).toThrow('keine Liste');
  });
});

describe('byte store in the web: its own database `boardy-assets` (requirement 2)', () => {
  it('bytes as ArrayBuffer with MIME, exactly these bytes (also from a view into a larger buffer); both variants; remove; inventory without reading bytes', async () => {
    const store = createAssetStore(`assets-${n++}`);
    const big = new Uint8Array(100);
    big.set([1, 2, 3, 4, 5], 40);
    const view = big.subarray(40, 45);
    await store.put(PHOTO, 'full', view, 'image/jpeg');
    await store.put(PHOTO, 'preview', new Uint8Array([9, 9]), 'image/jpeg');
    expect(await store.get(PHOTO, 'full')).toEqual({ bytes: new Uint8Array([1, 2, 3, 4, 5]), mime: 'image/jpeg' });
    expect((await store.get(PHOTO, 'full'))!.bytes.buffer.byteLength).toBe(5);
    expect([await store.has(PHOTO, 'full'), await store.has(PHOTO, 'preview'), await store.has(`sha256-${'0'.repeat(64)}`, 'full')]).toEqual([true, true, false]);
    expect(await store.inventory()).toEqual([
      { id: PHOTO, variant: 'full' },
      { id: PHOTO, variant: 'preview' },
    ]);
    await store.remove(PHOTO);
    expect(await store.get(PHOTO, 'full')).toBeUndefined();
    expect(await store.inventory()).toEqual([]);
  });

  it('the bytes lie in their own database, the main database only holds the record', async () => {
    const name = `bytes-apart-${n++}`;
    const db = createDb(name);
    const repo = createRepository(db);
    const store = createAssetStore(`${name}-assets`);
    await store.put(PHOTO, 'full', PHOTO_BYTES, 'image/jpeg');
    await repo.applyChangeSet({ assets: [asset()], documents: [doc('d1', assetLink(PHOTO, 'image/jpeg', 'Tafel'))] });
    await expectNoBytes(db);
    const raw = (await indexedDB.databases()).map((d) => d.name);
    expect(raw).toEqual(expect.arrayContaining([name, `${name}-assets`]));
    expect((await store.get(PHOTO, 'full'))!.bytes).toEqual(PHOTO_BYTES);
  });
});

describe('a medium through the sync: the record in the log, never its bytes (early check (c))', () => {
  it('device A adds a document with an image, device B gets the record; no log line holds bytes', async () => {
    const folder = new MemoryTransport();
    const hlc = packHlc(tickHlc(zeroHlc('dev-a'), T));
    const data = { ...emptySyncData(), assets: [asset()], documents: [doc('d1', assetLink(PHOTO, 'image/jpeg', 'Tafel'))] };
    const ops = diffToOps(emptySyncData(), data, hlc, 'dev-a');
    for (const op of ops) expect(checkOp(op), JSON.stringify(op)).toBeUndefined();
    const assetOp = ops.find((op) => op.entity === 'asset');
    expect(assetOp?.fields && Object.keys(assetOp.fields).sort()).toEqual(['alt', 'bytes', 'createdAt', 'height', 'kind', 'mime', 'origin', 'preview', 'updatedAt', 'width']);
    await runSync(folder, { hlc, outbox: ops }, 'dev-a', () => T);
    const b = await runSync(folder, { hlc: undefined, outbox: [] }, 'dev-b', () => T + 5);
    expect(b.invalid).toEqual([]);
    expect(b.data.assets).toEqual([asset()]);
    expect(b.data.documents.map((d) => d.markdown)).toEqual([assetLink(PHOTO, 'image/jpeg', 'Tafel')]);
    const lines = [...folder.logs.values(), ...folder.snapshots.values()].join('\n');
    expect(lines.length).toBeLessThan(10_000);
    expect(lines).not.toContain('data:');
  });

  it('a record with an id that is no content hash is refused by the op check', () => {
    const hlc = packHlc(tickHlc(zeroHlc('dev-a'), T));
    const [op] = diffToOps(emptySyncData(), { ...emptySyncData(), assets: [asset({ id: 'bild' })] }, hlc, 'dev-a');
    expect(checkOp(op)).toBeDefined();
  });
});
