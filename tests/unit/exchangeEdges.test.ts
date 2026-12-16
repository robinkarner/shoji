// Edges of export and import as a package (r13-s5): damaged packages and daten.json, version fields, „Als Kopie“ with
// compartments, time ranges and pinboards of a column, placeholders on a pinboard, head forms of other apps, ZIP details.

import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import { APP_NAME } from '../../src/core/domain/appName';
import { type Canvas, type CanvasCard, type Column, DEFAULT_SETTINGS, type Document, type Item, type TimeRange } from '../../src/core/domain/types';
import { buildPackageFiles, canvasFileText, documentFileText, PACKAGE_FORMAT, readmeText } from '../../src/core/exchange/exportPackage';
import { LEGACY_PACKAGE_FORMAT } from '../../src/core/domain/legacyNames';
import { frontString, splitFrontMatter } from '../../src/core/exchange/frontMatter';
import { checkManifest, readImport, readPackage, wantedZipEntry } from '../../src/core/exchange/importPackage';
import { copyBundle, importOutcomeText, planImport, replaceStats, sourceNotes, sourceSummary } from '../../src/core/exchange/importModes';
import { planMarkdownFolder } from '../../src/core/exchange/markdownFolder';
import { baseName, folderOf, insidePath, safeFileName, uniquePath, utf8Length } from '../../src/core/exchange/paths';
import { RECOVERED_COLUMN_ID } from '../../src/core/domain/columns';
import { ARCHIVE_NAME_MAX_BYTES } from '../../src/core/domain/limits';
import { isZip, readZip, writeZip } from '../../src/core/exchange/zip';
import { datasetEditDiff, datasetViolations } from '../../src/core/store/datasetEdit';
import type { ExportBundle } from '../../src/core/store/repository';
import { utf8Encode } from '../../src/core/sync/sha256';

const T = Date.UTC(2026, 9, 27, 9, 0, 0);
const enc = (s: string) => utf8Encode(s);
const col = (id: string, name: string, slots?: Column['slots']): Column => ({ id, name, colorKey: 'blue', order: 0, createdAt: T, updatedAt: T, ...(slots ? { slots } : {}) });
const range = (id: string, from: string, to: string): TimeRange => ({ id, name: id, from, to, order: 0 });
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: '2026-W44', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
const doc = (id: string, over: Partial<Document> = {}): Document => ({ id, title: id, markdown: id, kind: 'document', createdAt: T, updatedAt: T, ...over });
const canvas = (id: string, over: Partial<Canvas> = {}): Canvas => ({ id, title: id, order: 0, createdAt: T, updatedAt: T, ...over });
const card = (canvasId: string, kind: CanvasCard['kind'], refId: string, over: Partial<CanvasCard> = {}): CanvasCard => ({
  id: `${canvasId}~${kind === 'item' ? 'item' : 'doc'}~${refId}`,
  canvasId,
  kind,
  refId,
  x: 0,
  y: 0,
  width: 240,
  z: 'a0',
  collapsed: false,
  createdAt: T,
  updatedAt: T,
  ...over,
});
const bundle = (over: Partial<ExportBundle>): ExportBundle => ({ version: 1, exportedAt: T, columns: [], timeRanges: [], settings: DEFAULT_SETTINGS, items: [], documents: [], itemDocuments: [], canvases: [], canvasCards: [], assets: [], labels: [], recurrences: [], recurrenceDays: [], canvasEdges: [], ...over });
const input = (b: ExportBundle) => ({ bundle: b, exportedAt: T, app: { name: APP_NAME, version: '1' }, exportedLabel: 'x' });
const files = (b: ExportBundle) => buildPackageFiles(input(b)).files;
const replaceFile = (list: ReturnType<typeof files>, path: string, text: string | undefined) =>
  text === undefined ? list.filter((f) => f.path !== path) : list.map((f) => (f.path === path ? { ...f, bytes: enc(text) } : f));

describe('Paket lesen: beschädigt oder anders', () => {
  const base = bundle({ columns: [col('c1', 'Eins')], items: [item('i1')], documents: [doc('d1')] });

  it('fehlendes Manifest, fehlende daten.json, kein Objekt, kein JSON, Dokument ohne Datei', () => {
    const list = files(base);
    expect(() => readPackage(replaceFile(list, 'manifest.json', undefined))).toThrow('manifest.json fehlt');
    expect(() => readPackage(replaceFile(list, 'daten.json', undefined))).toThrow('daten.json fehlt');
    expect(() => readPackage(replaceFile(list, 'daten.json', '[1]'))).toThrow('daten.json enthält kein Objekt');
    expect(() => readPackage(replaceFile(list, 'daten.json', '{kaputt'))).toThrow('„daten.json“ ist kein gültiges JSON');
    const noFile = JSON.stringify({ ...JSON.parse(new TextDecoder().decode(list.find((f) => f.path === 'daten.json')?.bytes)), documents: [{ id: 'd1', title: 'D', kind: 'document', createdAt: T, updatedAt: T }] });
    expect(() => readPackage(replaceFile(list, 'daten.json', noFile))).toThrow('Dokument „D“ nennt keine Datei');
  });

  it('kaputte Listen und Datensätze nennt die Prüfung des Bestands', () => {
    const list = files(base);
    const data = (patch: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(new TextDecoder().decode(list.find((f) => f.path === 'daten.json')?.bytes)), ...patch });
    expect(() => readPackage(replaceFile(list, 'daten.json', data({ items: 'keine Liste' })))).toThrow('Feld „items“ fehlt oder ist keine Liste');
    expect(() => readPackage(replaceFile(list, 'daten.json', data({ items: [7] })))).toThrow('Element ohne Id');
    expect(() => readPackage(replaceFile(list, 'daten.json', data({ documents: [null] })))).toThrow('Dokument ohne Id oder Text');
    expect(() => readPackage(replaceFile(list, 'daten.json', data({ documents: 'x' })))).toThrow('Feld „documents“ fehlt oder ist keine Liste');
    // a package without settings and with a manifest without file sums still reads
    const plain = replaceFile(replaceFile(list, 'daten.json', data({ settings: undefined })), 'manifest.json', JSON.stringify({ format: PACKAGE_FORMAT, formatVersion: 2, exportedAt: T }));
    const read = readPackage(plain);
    expect(read.exportedAt).toBe(T);
    expect(read.bundle.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('ein .md ohne Kopf liefert den ganzen Text; ein Kopf mit Windows-Zeilenenden ergibt \\n im Text', () => {
    const list = files(base);
    const path = list.find((f) => f.path.startsWith('dokumente/'))?.path ?? '';
    expect(readPackage(replaceFile(list, path, 'nur Text\nohne Kopf')).bundle.documents[0].markdown).toBe('nur Text\nohne Kopf');
    expect(readPackage(replaceFile(list, path, '---\r\nid: "d1"\r\n---\r\nZeile 1\r\nZeile 2')).bundle.documents[0].markdown).toBe('Zeile 1\nZeile 2');
  });

  it('Versionsfelder: fehlende minReaderVersion = Format selbst, ungültige Werte, Zeit als Zahl oder unlesbar', () => {
    // r13-rb1 (R6-E5): the same rules for the format of today and the one of packages exported before 1.0
    for (const format of [PACKAGE_FORMAT, LEGACY_PACKAGE_FORMAT]) {
      expect(checkManifest({ format, formatVersion: 2 })).toEqual({ formatVersion: 2, exportedAt: undefined });
      expect(() => checkManifest({ format, formatVersion: 3 })).toThrow('neueren Shoji-Version erstellt (Format 3)');
      expect(() => checkManifest({ format, formatVersion: 2, minReaderVersion: 'zwei' })).toThrow('Unbekannte Paket-Version: 2');
      expect(() => checkManifest({ format, formatVersion: 2.5 })).toThrow('Unbekannte Paket-Version: 2.5');
      expect(checkManifest({ format, formatVersion: 2, exportedAt: 5 }).exportedAt).toBe(5);
      expect(checkManifest({ format, formatVersion: 2, exportedAt: 'gestern' }).exportedAt).toBeUndefined();
    }
    expect(() => checkManifest(null)).toThrow('Kein Shoji-Paket');
    expect(() => checkManifest({ format: `${PACKAGE_FORMAT}-x`, formatVersion: 2 })).toThrow('Kein Shoji-Paket: manifest.json nennt ein anderes Format');
  });

  it('readImport: nichts gewählt, ZIP ohne Paket und ohne Markdown, keine Markdown-Datei, Sicherung ohne Zeit', () => {
    expect(() => readImport([])).toThrow('Keine Datei gewählt');
    expect(() => readImport([{ name: 'x.zip', bytes: zipSync({ 'bild.png': new Uint8Array([1]) }) }])).toThrow('weder ein Shoji-Paket noch eine Markdown-Datei');
    expect(() => readImport([{ name: 'a.png', bytes: new Uint8Array([1]) }, { name: 'b.pdf', bytes: new Uint8Array([2]) }])).toThrow('Keine Markdown-Datei gewählt');
    const source = readImport([{ name: 'alt.JSON', bytes: enc(JSON.stringify({ ...base, exportedAt: 0 })) }]);
    expect(source).toMatchObject({ kind: 'backup', exportedAt: undefined });
    expect(sourceNotes(source)).toEqual([]);
    const zip = readImport([{ name: 'x.zip', bytes: zipSync({ 'a.md': enc('# A'), '../b.md': enc('# B') }) }]);
    expect(sourceNotes(zip)).toEqual(['1 Eintrag des ZIP ausgelassen (unsicherer Pfad)']);
  });
});

describe('Export: Abbilder', () => {
  it('Pinnwand-Datei: erledigtes Element, gelöschte Ziele, eingeklappt und feste Höhe; Kopf mit Farbe und ohne Art', () => {
    const items = new Map([['i1', item('i1', { title: 'Fertig', doneAt: T })]]);
    const text = canvasFileText(
      [card('cv', 'item', 'i1', { z: 'a1' }), card('cv', 'item', 'weg', { z: 'a2', collapsed: true }), card('cv', 'document', 'fort', { z: 'a3', height: 99 })],
      new Map(),
      items,
    );
    const nodes = (JSON.parse(text) as { nodes: { text?: string; height: number }[] }).nodes;
    expect(nodes.map((n) => [n.text, n.height])).toEqual([
      ['- [x] Fertig', 60],
      ['(Element gelöscht)', 40],
      ['(Dokument gelöscht)', 99],
    ]);
    const note = documentFileText({ id: 'n', title: '', markdown: 'Notiz', colorKey: 'pink', createdAt: T, updatedAt: T }, []);
    expect(note).toContain('art: "dokument"\nfarbe: "pink"\n');
    expect(readmeText('heute', { columns: 1, timeRanges: 0, items: 1, documents: 1, itemDocuments: 0, canvases: 1, canvasCards: 0, assets: 0, labels: 0, recurrences: 0, recurrenceDays: 0, canvasEdges: 0 })).toContain('Inhalt: 1 Spalte, 1 Element, 1 Dokument, 1 Pinnwand.');
  });

  it('Pinnwand ohne Titel und ein Dokument mit Zeichen-Id', () => {
    const list = files(bundle({ canvases: [canvas('cv', { title: '  ' })], documents: [doc('§§§', { title: 'X' })] }));
    expect(list.map((f) => f.path)).toEqual(expect.arrayContaining(['pinnwaende/Pinnwand.canvas', 'dokumente/X-x.md']));
  });
});

describe('Als Kopie und Ersetzen: Randfälle', () => {
  it('Fächer einer gleichnamigen Spalte nach Bezeichnung, Zeitbereich ohne Gegenstück neu, Pinnwand einer Spalte, Karte ohne Ziel', () => {
    const local = bundle({
      columns: [col('c1', 'Arbeit', [{ id: 's-local', label: 'Montag' }])],
      timeRanges: [range('r-local', '08:00', '12:00')],
      canvases: [canvas(DEFAULT_CANVAS_ID)],
    });
    const incoming = bundle({
      columns: [col('x1', ' arbeit ', [{ id: 's-in', label: 'montag' }, { id: 's-other', label: 'Freitag' }]), col('x2', 'Neu')],
      timeRanges: [range('xr1', '08:00', '12:00'), range('xr2', '13:00', '14:00')],
      items: [
        item('a', { columnId: 'x1', slotId: 's-in', timeRangeId: 'xr1', date: '2026-10-26' }),
        item('b', { columnId: 'x1', slotId: 's-other' }),
        item('c', { columnId: 'x2', timeRangeId: 'xr2', date: '2026-10-27' }),
        item('d', { columnId: 'x1', timeRangeId: 'unbekannt', date: '2026-10-27' }),
      ],
      documents: [doc('dd')],
      itemDocuments: [
        { itemId: 'a', documentId: 'dd', sort: 0 },
        { itemId: 'fehlt', documentId: 'dd', sort: 1 },
      ],
      canvases: [canvas(DEFAULT_CANVAS_ID, { title: 'Fremd' }), canvas('cv2', { columnId: 'x2' }), canvas('cv3', { columnId: 'fehlt' })],
      canvasCards: [card('cv2', 'document', 'dd'), card('cv2', 'item', 'verschwunden'), card('gibt-es-nicht', 'item', 'a')],
    });
    let n = 0;
    const copy = copyBundle(incoming, local, () => `n${++n}`);
    expect(copy.columns.map((c) => [c.name, c.order])).toEqual([['Neu', 1]]);
    expect(copy.timeRanges.map((t) => [t.from, t.order])).toEqual([['13:00', 1]]);
    const [a, b, c, d] = copy.items;
    expect([a.columnId, a.slotId, a.timeRangeId]).toEqual(['c1', 's-local', 'r-local']);
    expect(b.slotId).toBeUndefined();
    expect(c.columnId).toBe(copy.columns[0].id);
    expect(d.timeRangeId).toBeUndefined();
    expect(copy.itemDocuments).toHaveLength(1);
    expect(copy.canvases.map((cv) => cv.columnId)).toEqual([copy.columns[0].id, undefined]);
    expect(copy.canvasCards).toHaveLength(2);
    expect(copy.canvasCards[1].refId).not.toBe('verschwunden');
    // without a default pinboard here, the file's comes along
    expect(copyBundle(incoming, bundle({}), () => `m${++n}`).canvases.some((cv) => cv.id === DEFAULT_CANVAS_ID)).toBe(true);
  });

  it('Ersetzen behält „Allgemein“, wenn die Datei keine Pinnwand hat; Zählung mit geänderten Datensätzen', () => {
    const local = bundle({ canvases: [canvas(DEFAULT_CANVAS_ID)], columns: [col('c1', 'Eins')], items: [item('i1')] });
    const incoming = bundle({ columns: [col('c1', 'Umbenannt')], items: [item('i1'), item('i2')] });
    const { bundle: next, stats } = planImport(local, { kind: 'backup', bundle: incoming }, 'replace', { newId: () => 'x', label: () => '', now: T });
    expect(next.canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(stats).toEqual({ added: 1, updated: 1, copies: 0, skipped: 0, removed: 0 });
    expect(importOutcomeText({ ...stats, removed: 2, skipped: 1, copies: 2 })).toBe('Import · 1 neu · 1 aktualisiert · 2 entfernt · 2 Konfliktkopien · 1 ausgelassen');
    expect(replaceStats(local, local)).toEqual({ added: 0, updated: 0, copies: 0, skipped: 0, removed: 0 });
    expect(sourceSummary({ kind: 'package', bundle: incoming, formatVersion: 2, skippedFields: [], changedFiles: [], skippedEntries: [], assetFiles: [] })).toBe('Paket (Format 2): 1 Spalte, 2 Elemente, 0 Dokumente, 0 Pinnwände');
  });
});

describe('Markdown-Ordner, Pfade, ZIP, YAML: Randfälle', () => {
  it('Ordner: lose Dateien ohne gemeinsamen Ordner bleiben, Pfade sortiert', () => {
    const plan = planMarkdownFolder([
      { name: 'b.md', bytes: enc('B') },
      { name: 'a/x.md', bytes: enc('X') },
      { name: 'a.md', bytes: enc('A') },
    ]);
    expect(plan.documents.map((d) => d.title)).toEqual(['a', 'x (a)', 'b']);
  });

  it('Pfade und Namen', () => {
    expect(insidePath('./')).toBeUndefined();
    expect(insidePath('.')).toBeUndefined();
    expect(uniquePath('', 'README', new Set(['readme']))).toBe('README (2)');
    expect(baseName('a/b/c.md')).toBe('c.md');
    expect(folderOf('c.md')).toBe('');
    expect(safeFileName('...', '', '')).toBe('_');
  });

  it('ZIP: unsichere Pfade beim Schreiben, doppelte Pfade, Ordner-Einträge, unbekannte Kompression, gespeicherte Dateien, leeres Archiv', () => {
    expect(() => writeZip([{ path: '../x', bytes: enc('x') }], T)).toThrow('Unsicherer Pfad im Paket');
    expect(() => writeZip([{ path: 'a', bytes: enc('x') }, { path: 'a', bytes: enc('y') }], T)).toThrow('Pfad doppelt im Paket');
    const stored = writeZip([{ path: 'bild.png', bytes: new Uint8Array([1, 2, 3]), stored: true }], T);
    expect(readZip(stored).files[0].bytes).toEqual(new Uint8Array([1, 2, 3]));
    const withFolder = zipSync({ 'ordner/': new Uint8Array(0), 'ordner/a.md': enc('a'), 'Ordner\\b.md': enc('b') });
    expect(readZip(withFolder).files.map((f) => f.path)).toEqual(['ordner/a.md', 'Ordner/b.md']);
    // compression method 99 (e.g. AES) in the central directory → skipped and named
    const odd = zipSync({ 'a.md': [enc('a'), { level: 0 }] });
    const view = new DataView(odd.buffer);
    const central = odd.findIndex((_, i) => view.getUint32(i, true) === 0x02014b50);
    view.setUint16(central + 10, 99, true);
    expect(readZip(odd)).toEqual({ files: [], skipped: ['a.md'], unread: [] });
    expect(isZip(zipSync({}))).toBe(true);
    expect(readZip(zipSync({})).files).toEqual([]);
    expect(isZip(new Uint8Array([0x50, 0x4b, 9, 9]))).toBe(false);
  });

  it('YAML: weitere Formen anderer Programme', () => {
    const head = splitFrontMatter(
      [
        '﻿---',
        '"quoted key": 1.5',
        "'other': ~",
        'off: False',
        'empty: ',
        '# comment',
        '  stray: indented',
        'leer-liste: []',
        'liste-mit-null:',
        '  - ~',
        '  - x',
        'gefaltet: >',
        '  a',
        '  b',
        'anker: &a wert',
        'kaputt: "offen',
        "halb: 'offen",
        'plain: wert # Kommentar',
        'flow: [a, ~, "c"] # Kommentar',
        '...',
        'Rumpf',
      ].join('\n'),
    );
    expect(head.data).toEqual({ 'quoted key': 1.5, other: null, off: false, empty: null, 'leer-liste': [], 'liste-mit-null': ['', 'x'], gefaltet: 'a b', kaputt: 'offen', halb: 'offen', plain: 'wert', flow: ['a', 'c'] });
    expect(head.skipped).toEqual(['anker']);
    expect(head.body).toBe('Rumpf');
    expect(splitFrontMatter('---\ntitle: x\n---').body).toBe('');
    expect(frontString({ a: ['x', 'y'], b: '  ', c: null }, 'a')).toBe('x, y');
    expect(frontString({ b: '  ' }, 'b')).toBeUndefined();
    expect(frontString({ c: null }, 'c')).toBeUndefined();
  });
});

describe('DatasetEdit: Randfälle', () => {
  it('ein leerer Eintrag ändert nichts; ein Element in einem Zeitbereich, den es dann nicht mehr gäbe', () => {
    const empty = datasetEditDiff({}, 'redo');
    expect(empty.changes).toBe(0);
    const items = { i: item('i', { timeRangeId: 'r', date: '2026-10-27' }) };
    expect(datasetViolations({ columns: [col('c1', 'A')], timeRanges: [range('r', '08:00', '09:00')], items }, { ...empty, timeRanges: { put: [], remove: ['r'] } })).toEqual([
      'Elemente liegen inzwischen in einem Zeitbereich, den es dann nicht mehr gäbe',
    ]);
    const settings = datasetEditDiff({ settings: { before: { hideDone: undefined }, after: { hideDone: true } } }, 'undo');
    expect(settings).toMatchObject({ settings: {}, changes: 0 });
  });
});

describe('Los S, final round (findings of S1b and S5)', () => {
  const deps = { newId: (() => {
    let n = 0;
    return () => `neu-${++n}`;
  })(), label: () => 'Import', now: T };
  const columns = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...col(`${prefix}${i}`, `${prefix} ${i}`), order: i }));

  it('R13-S1B-B2: „Zusammenführen“ and „Als Kopie“ stop beyond eight columns; nothing beyond stays as it was', () => {
    const local = bundle({ columns: columns('eigen', 6) });
    const incoming = bundle({ columns: columns('fremd', 6) });
    expect(() => planImport(local, { kind: 'backup', bundle: incoming }, 'merge', deps)).toThrow('Zusammen wären es 12 Spalten, höchstens 8 gehen');
    expect(() => planImport(local, { kind: 'backup', bundle: incoming }, 'copy', deps)).toThrow('Zusammen wären es 12 Spalten');
    // eight are fine; the same columns again add none; „Ersetzen“ takes the file as it is
    expect(planImport(local, { kind: 'backup', bundle: bundle({ columns: columns('fremd', 2) }) }, 'merge', deps).bundle.columns).toHaveLength(8);
    expect(planImport(local, { kind: 'backup', bundle: local }, 'copy', deps).bundle.columns).toHaveLength(6);
    expect(planImport(local, { kind: 'backup', bundle: incoming }, 'replace', deps).bundle.columns).toHaveLength(6);
    // a device already at nine (a recovery column) may merge a file that adds no column
    const nine = bundle({ columns: columns('eigen', 9) });
    expect(planImport(nine, { kind: 'backup', bundle: nine }, 'merge', deps).bundle.columns).toHaveLength(9);
  });

  it('R13-S1B-H1 (b): an empty recovery column nobody changed does not come in with a file; one with items or renamed does', () => {
    const recovery = { ...col(RECOVERED_COLUMN_ID, 'Wiederhergestellt'), createdAt: 0, updatedAt: 0, order: 1 };
    const local = bundle({ columns: [col('c1', 'Eins')], items: [item('i1')] });
    const empty = bundle({ columns: [col('c1', 'Eins'), recovery], items: [item('i1')] });
    for (const mode of ['merge', 'replace', 'copy'] as const) {
      expect(planImport(local, { kind: 'backup', bundle: empty }, mode, deps).bundle.columns.map((c) => c.id), mode).toEqual(['c1']);
    }
    const used = bundle({ columns: [col('c1', 'Eins'), recovery], items: [item('i1'), item('i2', { columnId: RECOVERED_COLUMN_ID })] });
    expect(planImport(local, { kind: 'backup', bundle: used }, 'merge', deps).bundle.columns.map((c) => c.id)).toEqual(['c1', RECOVERED_COLUMN_ID]);
    const renamed = bundle({ columns: [col('c1', 'Eins'), { ...recovery, name: 'Gerettet', updatedAt: T }] });
    expect(planImport(local, { kind: 'backup', bundle: renamed }, 'merge', deps).bundle.columns.map((c) => c.id)).toEqual(['c1', RECOVERED_COLUMN_ID]);
  });

  it('R13-S5-B4: a setting with an invalid value is left out (this device keeps its value) and named in the summary', () => {
    const list = files(bundle({ columns: [col('c1', 'Eins')] }));
    const data = JSON.parse(new TextDecoder().decode(list.find((f) => f.path === 'daten.json')?.bytes)) as Record<string, unknown>;
    const edited = replaceFile(list, 'daten.json', JSON.stringify({ ...data, settings: { ...(data.settings as object), snapMinutes: 7, maxSubColumns: 3, stdColumnWidth: 'breit' } }));
    const source = readImport([{ name: 'p.zip', bytes: writeZip(edited, T) }]);
    expect(sourceNotes(source)).toContain('2 Einstellungen mit ungültigem Wert ausgelassen: snapMinutes, stdColumnWidth');
    const local = bundle({ settings: { ...DEFAULT_SETTINGS, snapMinutes: 30, stdColumnWidth: 400 } });
    const next = planImport(local, source, 'replace', deps).bundle.settings;
    expect([next.snapMinutes, next.stdColumnWidth, next.maxSubColumns]).toEqual([30, 400, 3]);
    // a backup (JSON v1) the same
    expect(sourceNotes({ kind: 'backup', bundle: bundle({ settings: { ...DEFAULT_SETTINGS, hideDone: 'ja' as unknown as boolean } }) })).toEqual(['1 Einstellung mit ungültigem Wert ausgelassen: hideDone']);
  });

  it('R13-S5-B3: a name stays within 200 UTF-8 bytes, cut between two characters, the ending kept', () => {
    const emoji = '😀'.repeat(80);
    const name = safeFileName(emoji, '-abc123.md');
    expect(utf8Length(name)).toBeLessThanOrEqual(ARCHIVE_NAME_MAX_BYTES);
    expect(name.endsWith('-abc123.md')).toBe(true);
    expect(Array.from(name.slice(0, -'-abc123.md'.length)).every((ch) => ch === '😀')).toBe(true);
    // plain text: the character limit still counts first
    expect(Array.from(safeFileName('a'.repeat(300), '.md'))).toHaveLength(80);
    expect(utf8Length('aä€😀')).toBe(10);
  });

  it('R13-S5-B5: a foreign manifest.json makes no package; a damaged one beside daten.json is refused with its reason', () => {
    const vault = zipSync({ 'Tresor/manifest.json': enc('{"name":"Web-App","icons":[]}'), 'Tresor/Notiz.md': enc('# Notiz'), 'manifest.json': enc('{"version":1}') });
    const source = readImport([{ name: 't.zip', bytes: vault }]);
    expect(source.kind).toBe('markdown');
    const list = files(bundle({ columns: [col('c1', 'Eins')] }));
    expect(() => readImport([{ name: 'p.zip', bytes: writeZip(replaceFile(list, 'manifest.json', '{kaputt'), T) }])).toThrow('„manifest.json“ ist kein gültiges JSON');
  });

  it('R13-S5-B5: other files of a vault (PDF …) stay packed – counted, not against the 200 MB', () => {
    const zip = zipSync({ 'Notiz.md': enc('# Notiz'), 'Anhang.pdf': new Uint8Array(5000), 'Bild.png': new Uint8Array([1, 2]) });
    const read = readZip(zip, { entries: 10, bytes: 1000 }, wantedZipEntry);
    expect(read.unread).toEqual(['Anhang.pdf']);
    expect(read.files.map((f) => f.path).sort()).toEqual(['Bild.png', 'Notiz.md']);
    expect(() => readZip(zip, { entries: 10, bytes: 1000 })).toThrow('entpackt größer als');
    const source = readImport([{ name: 't.zip', bytes: zip }]);
    expect(source.kind === 'markdown' && source.plan.otherFiles).toBe(1);
    // a package keeps everything it reads (data, texts, pictures under assets/)
    expect(['daten.json', 'dokumente/a.md', 'pinnwaende/A.canvas', 'kalender.ics', 'assets/abc.webp', 'x/assets/abc.bin'].every(wantedZipEntry)).toBe(true);
  });
});
