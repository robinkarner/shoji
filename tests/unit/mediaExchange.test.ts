// Media in the package, the import, the pinboard and the cleanup (r13-s6 requirements 5, 7, 8; R13-S6-B1). Checked: the export
// lays the stored bytes under assets/<id>.<ending> (stored, their SHA-256 in the manifest), the records into daten.json, an image
// card into the .canvas as a file node at its aspect; the import takes back records and bytes – a file whose content is not its
// id is named and left out –, merges records by id, keeps an image card's target in „Als Kopie“; a Markdown folder's pictures
// that its notes point at (`![](pfad)` relative, from the root, by name, `![[bild.png|300]]`; not in code) are found and their
// references replaced; the cleanup keeps what is in use and removes bytes unused for 30 days; the image card's rules (target,
// size, aspect); the balanced toolbar rows.

import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { CARD_SIZES, IMAGE_FALLBACK_ASPECT, imageAspect, imageCardHeight } from '../../src/core/canvas/autoSize';
import { canvasCardId, cardTarget, DEFAULT_CANVAS_ID, docCardCounts, isDocCard, splitCanvasCardId } from '../../src/core/canvas/cardRules';
import { KIND_LABEL } from '../../src/core/canvas/selection';
import { APP_NAME } from '../../src/core/domain/appName';
import { DEFAULT_SETTINGS, type Asset, type CanvasCard } from '../../src/core/domain/types';
import { validateCanvasCard } from '../../src/core/domain/validate';
import { buildPackage, buildPackageFiles, type PackageInput } from '../../src/core/exchange/exportPackage';
import { assetFilesOf, readImport } from '../../src/core/exchange/importPackage';
import { copyBundle, folderImagesInUse, planImport, sourceNotes } from '../../src/core/exchange/importModes';
import { planMarkdownFolder } from '../../src/core/exchange/markdownFolder';
import { balancedRowWidth } from '../../src/core/layout/toolbarRows';
import { assetIdOf, assetLink } from '../../src/core/media/assets';
import { ASSET_ORPHAN_MS, assetIdsMentioned, mediaUsageText, parseOrphanMarks, planAssetCleanup } from '../../src/core/media/cleanup';
import { folderImageRefs, replaceFolderImages } from '../../src/core/media/folderImages';
import { collectPackageBytes, PACKAGE_FETCH_PARALLEL } from '../../src/core/media/packageBytes';
import { mergeImportBundle } from '../../src/core/store/importMerge';
import type { ExportBundle } from '../../src/core/store/repository';
import { buildSeed } from '../../src/core/store/seed';
import { packHlc, tickHlc, zeroHlc } from '../../src/core/sync/hlc';
import { checkOp } from '../../src/core/sync/ops';
import { isRecordId } from '../../src/core/sync/schema';
import { utf8Encode } from '../../src/core/sync/sha256';

const T = Date.UTC(2026, 9, 28, 9, 0, 0);
const DAY = 86_400_000;

const bytesOf = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);
const PHOTO = bytesOf(30_000);
const PHOTO_ID = assetIdOf(PHOTO);
const LOGO = bytesOf(2_000, 5);
const LOGO_ID = assetIdOf(LOGO);

const asset = (id: string, over: Partial<Asset> = {}): Asset => ({
  id,
  kind: 'image',
  mime: 'image/jpeg',
  bytes: 30_000,
  width: 2048,
  height: 1536,
  preview: { mime: 'image/jpeg', bytes: 4000, width: 512, height: 384 },
  origin: { source: 'paste' },
  createdAt: T,
  updatedAt: T,
  ...over,
});

const imageCard = (assetId: string, over: Partial<CanvasCard> = {}): CanvasCard => ({
  id: canvasCardId(DEFAULT_CANVAS_ID, 'image', assetId),
  canvasId: DEFAULT_CANVAS_ID,
  kind: 'image',
  refId: assetId,
  x: 0,
  y: 0,
  width: 320,
  z: 'a0',
  collapsed: false,
  createdAt: T,
  updatedAt: T,
  ...over,
});

/** The seed with a document that shows two pictures and an image card on „Allgemein“. */
function sample(): ExportBundle {
  const seed = buildSeed({ seed: 7, weeks: 2, startOffset: -1, cols: 3, perCell: 1, currentWeek: '2026-W44', now: T });
  const photo = asset(PHOTO_ID);
  const logo = asset(LOGO_ID, { mime: 'image/png', bytes: 2000, width: 300, height: 120, preview: undefined, alt: 'Firmenlogo' });
  return {
    version: 1,
    exportedAt: T,
    ...seed,
    documents: [...seed.documents, { id: 'doc-bild', title: 'Mit Bild', markdown: `Oben\n\n${assetLink(PHOTO_ID, 'image/jpeg', 'Tafel')}\n\n${assetLink(LOGO_ID, 'image/png', 'Logo')}\n`, kind: 'document', createdAt: T, updatedAt: T }],
    canvasCards: [...seed.canvasCards, imageCard(LOGO_ID, { x: 800, y: 40 })],
    assets: [logo, photo].sort((a, b) => (a.id < b.id ? -1 : 1)),
    settings: { ...DEFAULT_SETTINGS },
  };
}

const input = (bundle: ExportBundle, over: Partial<PackageInput> = {}): PackageInput => ({
  bundle,
  exportedAt: T,
  app: { name: APP_NAME, version: '1.0.0' },
  exportedLabel: '28.10.2026, 10:00',
  ...over,
});

describe('export and import with media (requirement 7)', () => {
  it('assets/<id>.<ending> stored with their hash in the manifest, records in daten.json, the image card a file node at its aspect; the import takes them back', () => {
    const bundle = sample();
    const assetBytes = new Map([
      [PHOTO_ID, PHOTO],
      [LOGO_ID, LOGO],
    ]);
    const { files, manifest } = buildPackageFiles(input(bundle, { assetBytes }));
    const photoFile = files.find((f) => f.path === `assets/${PHOTO_ID}.jpg`)!;
    expect(photoFile.stored).toBe(true);
    expect(photoFile.bytes).toEqual(PHOTO);
    expect(manifest.files[`assets/${PHOTO_ID}.jpg`]).toBe(PHOTO_ID.slice('sha256-'.length));
    expect(manifest.counts.assets).toBe(2);
    const data = JSON.parse(new TextDecoder().decode(files.find((f) => f.path === 'daten.json')!.bytes)) as { assets: Asset[] };
    expect(data.assets.map((a) => a.id).sort()).toEqual([LOGO_ID, PHOTO_ID].sort());
    expect(JSON.stringify(data)).not.toContain('data:');
    const canvasFile = files.find((f) => f.path.startsWith('pinnwaende/'))!;
    const nodes = (JSON.parse(new TextDecoder().decode(canvasFile.bytes)) as { nodes: { id: string; type: string; file?: string; height: number }[] }).nodes;
    expect(nodes.find((n) => n.id === canvasCardId(DEFAULT_CANVAS_ID, 'image', LOGO_ID))).toMatchObject({ type: 'file', file: `assets/${LOGO_ID}.png`, height: 128 });
    expect(files.find((f) => f.path === 'README.txt') && new TextDecoder().decode(files.find((f) => f.path === 'README.txt')!.bytes)).toContain('assets/');

    // the import: the records from daten.json, the bytes checked against their ids
    const zip = buildPackage(input(bundle, { assetBytes }));
    const source = readImport([{ name: 'paket.zip', bytes: zip }]);
    if (source.kind !== 'package') throw new Error('kein Paket');
    expect(source.bundle.assets).toEqual(bundle.assets);
    const expected: [string, string][] = [
      [LOGO_ID, 'image/png'],
      [PHOTO_ID, 'image/jpeg'],
    ];
    expect(source.assetFiles.map((f) => [f.id, f.mime])).toEqual(expected.sort((x, y) => (x[0] < y[0] ? -1 : 1)));
    expect(source.bundle.canvasCards.some((c) => c.kind === 'image')).toBe(true);
    expect(source.changedFiles).toEqual([]);
  });

  it('a media file whose bytes are not its id is named and never taken; a picture only another device has is not in the package', () => {
    const bundle = sample();
    const { files } = buildPackageFiles(input(bundle, { assetBytes: new Map([[PHOTO_ID, PHOTO]]) }));
    expect(files.some((f) => f.path.startsWith(`assets/${LOGO_ID}`))).toBe(false);
    const swapped = files.map((f) => (f.path === `assets/${PHOTO_ID}.jpg` ? { ...f, bytes: LOGO } : f));
    const zip = zipSync(Object.fromEntries(swapped.map((f) => [f.path, f.bytes])));
    const source = readImport([{ name: 'p.zip', bytes: zip }]);
    if (source.kind !== 'package') throw new Error('kein Paket');
    expect(source.assetFiles).toEqual([]);
    expect(source.changedFiles).toEqual([`assets/${PHOTO_ID}.jpg`]);
    expect(assetFilesOf(new Map([[`assets/${PHOTO_ID}.xyz`, PHOTO]])).mismatched).toEqual([`assets/${PHOTO_ID}.xyz`]);
  });

  it('merge by id (the younger alt text wins), „Als Kopie“ keeps an image card on its picture, „Ersetzen“ counts media', () => {
    const local = sample();
    const incoming = { ...sample(), assets: [asset(PHOTO_ID, { alt: 'neu', updatedAt: T + 10 }), asset(assetIdOf(bytesOf(9, 2)))] };
    const merged = mergeImportBundle(local, incoming, () => 'x');
    expect(merged.bundle.assets.find((a) => a.id === PHOTO_ID)?.alt).toBe('neu');
    expect(merged.bundle.assets).toHaveLength(3);
    let n = 0;
    const copy = copyBundle(sample(), local, () => `n${n++}`);
    const card = copy.canvasCards.find((c) => c.kind === 'image')!;
    expect(card.refId).toBe(LOGO_ID);
    expect(card.id).toBe(canvasCardId(card.canvasId, 'image', LOGO_ID));
    const replaced = planImport(local, { kind: 'backup', bundle: { ...local, assets: [] } }, 'replace', { newId: () => 'x', label: () => '', now: T });
    expect(replaced.stats.removed).toBe(2);
  });
});

describe('pictures of a Markdown folder (requirement 7)', () => {
  const images = ['Anhänge/foto 1.jpg', 'Anhänge/logo.png', 'Projekte/skizze.png', 'unbenutzt.png'];

  it('relative to the note, from the root and by name; embeds with a size; not in code; web and data: links are not files', () => {
    const md = [
      '![Foto](../Anhänge/foto%201.jpg)',
      '![[logo.png|300]] und ![[Anhänge/logo.png|Mit Text]]',
      '![](skizze.png)',
      '`![](skizze.png)` im Code',
      '```',
      '![[logo.png]]',
      '```',
      '![Web](https://example.org/a.png) ![x](fehlt.png)',
    ].join('\n');
    const refs = folderImageRefs(md, 'Projekte/Plan.md', images);
    expect(refs.map((r) => [r.path, r.alt])).toEqual([
      ['Anhänge/foto 1.jpg', 'Foto'],
      ['Anhänge/logo.png', ''],
      ['Anhänge/logo.png', 'Mit Text'],
      ['Projekte/skizze.png', ''],
    ]);
    expect(replaceFolderImages(md, refs, (r) => (r.path.endsWith('.jpg') ? '![Foto](assets/x.jpg)' : undefined)).split('\n')[0]).toBe('![Foto](assets/x.jpg)');
  });

  it('the plan hands on the image files and the documents\' paths; the summary names what is taken, an SVG and what no note points at', () => {
    const files = [
      { name: 'Tresor/Notiz.md', bytes: utf8Encode('# Notiz\n\n![[logo.png]]\n![a](Anhänge/foto%201.jpg)') },
      { name: 'Tresor/Leer.md', bytes: utf8Encode('nichts') },
      ...images.map((p) => ({ name: `Tresor/${p}`, bytes: new Uint8Array([1]) })),
      { name: 'Tresor/zeichen.svg', bytes: new Uint8Array([1]) },
      { name: 'Tresor/Mit Svg.md', bytes: utf8Encode('![[zeichen.svg]]') },
    ];
    const plan = planMarkdownFolder(files);
    expect(plan.documentPaths).toEqual(['Leer.md', 'Mit Svg.md', 'Notiz.md']);
    expect(plan.imageFiles.map((f) => f.path)).toEqual(['Anhänge/foto 1.jpg', 'Anhänge/logo.png', 'Projekte/skizze.png', 'unbenutzt.png', 'zeichen.svg']);
    expect(folderImagesInUse(plan)).toEqual(['Anhänge/foto 1.jpg', 'Anhänge/logo.png', 'zeichen.svg']);
    expect(sourceNotes({ kind: 'markdown', plan, skippedEntries: [] })).toEqual([
      '2 Bilder werden übernommen',
      '1 SVG-Bild bleibt als Verweis (SVG wird noch nicht unterstützt)',
      '2 Bilder ohne Verweis aus einer Notiz ausgelassen',
    ]);
  });
});

describe('cleanup of media on this device (requirement 8)', () => {
  it('in use stays; unused is marked and removed only after 30 days; a mark for an id gone or used again falls', () => {
    const a = PHOTO_ID;
    const b = LOGO_ID;
    const c = assetIdOf(bytesOf(7, 3));
    const first = planAssetCleanup({ stored: [a, b, c, a], used: new Set([a]), orphanSince: {}, now: T });
    expect(first).toEqual({ remove: [], orphanSince: { [b]: T, [c]: T } });
    const later = planAssetCleanup({ stored: [a, b, c], used: new Set([a, c]), orphanSince: first.orphanSince, now: T + ASSET_ORPHAN_MS - 1 });
    expect(later).toEqual({ remove: [], orphanSince: { [b]: T } });
    expect(planAssetCleanup({ stored: [a, b], used: new Set([a]), orphanSince: later.orphanSince, now: T + 30 * DAY })).toEqual({ remove: [b], orphanSince: {} });
    // a mark from the future (a clock set back) starts again now
    expect(planAssetCleanup({ stored: [b], used: new Set(), orphanSince: { [b]: T + 99 * DAY }, now: T }).orphanSince).toEqual({ [b]: T });
  });

  it('ids named in an undo entry count as in use; marks and the storage line read tolerantly', () => {
    const entry = JSON.stringify({ documents: [{ before: { markdown: `![x](assets/${PHOTO_ID}.jpg)` } }], other: LOGO_ID });
    expect(assetIdsMentioned(entry)).toEqual(new Set([PHOTO_ID, LOGO_ID]));
    expect(assetIdsMentioned('nichts')).toEqual(new Set());
    expect(parseOrphanMarks(undefined)).toEqual({});
    expect(parseOrphanMarks('kaputt')).toEqual({});
    expect(parseOrphanMarks('[1]')).toEqual({});
    expect(parseOrphanMarks(JSON.stringify({ a: 5, b: 'x' }))).toEqual({ a: 5 });
    expect(mediaUsageText(0, 0)).toBe('Keine Bilder auf diesem Gerät');
    expect(mediaUsageText(1, 640)).toBe('1 Bild · 1 kB');
    expect(mediaUsageText(3, 4_200_000)).toBe('3 Bilder · 4,2 MB');
    expect(mediaUsageText(120, 512_000_000)).toBe('120 Bilder · 512 MB');
  });
});

describe('image cards (requirement 5)', () => {
  it('target „asset“ in the card id, a medium id as target; never counted as a document card; the label „Bild“', () => {
    const id = canvasCardId('canvas-allgemein', 'image', PHOTO_ID);
    expect(id).toBe(`canvas-allgemein~asset~${PHOTO_ID}`);
    expect(splitCanvasCardId(id)).toEqual({ canvasId: 'canvas-allgemein', target: 'asset', refId: PHOTO_ID });
    expect(cardTarget('image')).toBe('asset');
    expect([isDocCard('image'), isDocCard('note'), isDocCard('item')]).toEqual([false, true, false]);
    expect(docCardCounts([imageCard(PHOTO_ID)]).size).toBe(0);
    expect(KIND_LABEL.image).toBe('Bild');
    // sync: the id must name a medium; kind and target must agree
    expect(isRecordId('canvasCard', id)).toBe(true);
    expect(isRecordId('canvasCard', 'canvas-allgemein~asset~nicht-ein-hash')).toBe(false);
    const card = imageCard(PHOTO_ID);
    const hlc = packHlc(tickHlc(zeroHlc('dev-a'), T));
    const { id: _id, ...fields } = card;
    expect(checkOp({ entity: 'canvasCard', id: card.id, kind: 'put', fields, hlc, deviceId: 'dev-a' })).toBeUndefined();
    expect(checkOp({ entity: 'canvasCard', id: card.id, kind: 'put', fields: { ...fields, kind: 'note' }, hlc, deviceId: 'dev-a' })?.reason).toBe('FIELD_INVALID');
  });

  it('size: 320 wide by default (96–1280), the height from the aspect at every width, a missing size 3 : 4; validation knows the kind', () => {
    expect(CARD_SIZES.image).toEqual({ width: 320, minWidth: 96, maxWidth: 1280, minHeight: 32 });
    expect(imageAspect({ width: 2048, height: 1536 })).toBe(0.75);
    expect(imageAspect(undefined)).toBe(IMAGE_FALLBACK_ASPECT);
    expect(imageAspect({ width: 0, height: 5 })).toBe(IMAGE_FALLBACK_ASPECT);
    expect([imageCardHeight(320, 0.75), imageCardHeight(640, 0.75), imageCardHeight(400, 120 / 300), imageCardHeight(1280, 0.01), imageCardHeight(1280, 40)]).toEqual([240, 480, 160, 32, 4000]);
    const ok = validateCanvasCard(imageCard(PHOTO_ID), { canvasIds: new Set([DEFAULT_CANVAS_ID]), refExists: () => true });
    expect(ok).toEqual([]);
    const missing = validateCanvasCard(imageCard(PHOTO_ID), { canvasIds: new Set([DEFAULT_CANVAS_ID]), refExists: () => false });
    expect(missing.map((e) => e.message)).toEqual(['Bild der Karte existiert nicht']);
    expect(validateCanvasCard(imageCard(PHOTO_ID, { width: 80 }), { canvasIds: new Set([DEFAULT_CANVAS_ID]) }).map((e) => e.code)).toEqual(['CARD_SIZE']);
  });
});

describe('balanced toolbar rows (R13-S6-B1)', () => {
  it('seven 44-px chips in a 288-px panel: 4 + 3, never 6 + 1; one row when they fit; unknown width or one chip: no limit', () => {
    expect(balancedRowWidth(288, 7, 44, 4)).toBe(4 * 44 + 3 * 4);
    expect(balancedRowWidth(400, 7, 44, 4)).toBeUndefined();
    expect(balancedRowWidth(0, 7, 44, 4)).toBeUndefined();
    expect(balancedRowWidth(288, 1, 44, 4)).toBeUndefined();
    // three rows in a very narrow width: 3 + 2 + 2
    expect(balancedRowWidth(140, 7, 44, 4)).toBe(3 * 44 + 2 * 4);
    // compact chips (32 px) in 288: all seven fit
    expect(balancedRowWidth(288, 7, 32, 4)).toBeUndefined();
  });

  it('a pair that never wraps apart counts as one unit of two chips (R13-G16-B2)', () => {
    // nine chips by touch in the details (287 px), „Einrücken“ + „Ausrücken“ the fifth unit: 4 + 5 instead of 5 + 4 with the pair split
    const touchWithImage = [1, 1, 1, 1, 2, 1, 1, 1];
    expect(balancedRowWidth(287, touchWithImage, 44, 4)).toBe(5 * 44 + 4 * 4);
    // without the image chip: 4 + 4
    expect(balancedRowWidth(287, [1, 1, 1, 1, 2, 1, 1], 44, 4)).toBe(4 * 44 + 3 * 4);
    // all single chips: the same as the count
    expect(balancedRowWidth(288, [1, 1, 1, 1, 1, 1, 1], 44, 4)).toBe(balancedRowWidth(288, 7, 44, 4));
    expect(balancedRowWidth(140, [1, 1, 1, 1, 1, 1, 1], 44, 4)).toBe(balancedRowWidth(140, 7, 44, 4));
    // everything in one row: no limit
    expect(balancedRowWidth(500, touchWithImage, 44, 4)).toBeUndefined();
    // a pair wider than the panel sets the width (it overflows whatever the width)
    expect(balancedRowWidth(60, [1, 2, 1], 44, 4)).toBe(2 * 44 + 4);
    expect(balancedRowWidth(288, [], 44, 4)).toBeUndefined();
  });
});

describe('the bytes of a package on a device that syncs (R13-S6-B7)', () => {
  const THIRD = bytesOf(5_000, 9);
  const THIRD_ID = assetIdOf(THIRD);
  const records = [asset(PHOTO_ID), asset(LOGO_ID, { mime: 'image/png' }), asset(THIRD_ID)];

  it('what is here goes in as it is; a stored image only the target holds is fetched first, with progress; the order follows the records', async () => {
    // this device has the photo; the target holds the logo and the third one (only their previews came with the sync)
    const store = new Map<string, Uint8Array>([[PHOTO_ID, PHOTO]]);
    const target = new Map<string, Uint8Array>([[LOGO_ID, LOGO], [THIRD_ID, THIRD]]);
    const progress: [number, number][] = [];
    const asked: string[] = [];
    const out = await collectPackageBytes(records, {
      read: async (id) => store.get(id),
      fetch: async (a) => {
        asked.push(`${a.id.slice(0, 12)}:${a.mime}`);
        // the third one answers first: the result keeps the order of the records anyway
        await new Promise((r) => setTimeout(r, a.id === LOGO_ID ? 5 : 0));
        const b = target.get(a.id);
        if (b) store.set(a.id, b);
        return !!b;
      },
      onFetch: (done, total) => progress.push([done, total]),
    });
    expect([...out.bytes.keys()]).toEqual([PHOTO_ID, LOGO_ID, THIRD_ID]);
    expect(out.bytes.get(LOGO_ID)).toBe(LOGO);
    expect(out.fetched).toBe(2);
    expect(out.missing).toEqual([]);
    // only the absent ones were asked for, each once, with their type
    expect(asked.sort()).toEqual([`${LOGO_ID.slice(0, 12)}:image/png`, `${THIRD_ID.slice(0, 12)}:image/jpeg`].sort());
    expect(progress).toEqual([[0, 2], [1, 2], [2, 2]]);
  });

  it('a picture neither here nor in the target stays out and is named; a failing fetch never throws; no target: nothing fetched, no progress', async () => {
    const store = new Map<string, Uint8Array>([[PHOTO_ID, PHOTO]]);
    const failing = await collectPackageBytes(records, {
      read: async (id) => store.get(id),
      fetch: async (a) => {
        if (a.id === LOGO_ID) throw new Error('offline');
        return false;
      },
    });
    expect([...failing.bytes.keys()]).toEqual([PHOTO_ID]);
    expect(failing.missing).toEqual([LOGO_ID, THIRD_ID]);
    expect(failing.fetched).toBe(0);
    const progress: number[] = [];
    const none = await collectPackageBytes(records, { read: async (id) => store.get(id), onFetch: (d) => progress.push(d) });
    expect(none.missing).toEqual([LOGO_ID, THIRD_ID]);
    expect(progress).toEqual([]);
    // everything here: no fetch, no progress
    const all = await collectPackageBytes([asset(PHOTO_ID)], { read: async (id) => store.get(id), fetch: async () => { throw new Error('never'); }, onFetch: (d) => progress.push(d) });
    expect(all.missing).toEqual([]);
    expect(progress).toEqual([]);
  });

  it('at most PACKAGE_FETCH_PARALLEL fetches at once', async () => {
    const many = Array.from({ length: 11 }, (_, i) => asset(assetIdOf(bytesOf(100 + i, i))));
    let running = 0;
    let most = 0;
    const out = await collectPackageBytes(many, {
      read: async () => undefined,
      fetch: async () => {
        running++;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 1));
        running--;
        return false;
      },
    });
    expect(PACKAGE_FETCH_PARALLEL).toBe(4);
    expect(most).toBe(PACKAGE_FETCH_PARALLEL);
    expect(out.missing).toHaveLength(11);
  });
});
