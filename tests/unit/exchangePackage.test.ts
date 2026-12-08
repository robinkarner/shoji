// Export and import as a package (r13-s5 requirements 1 to 4, 6): round trip export → import gives the same data set
// (canonically equal), JSON v1 stays readable, version rules, path safety, a small Obsidian vault as test data, conflict copy
// on merging, „Als Kopie“, „Ersetzen“, and the undo entry of an import (DatasetEdit).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { buildIcs } from '../../src/core/calendar/ics';
import { canvasEdgeId, DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import { facingSides, SIDE_NAMES } from '../../src/core/canvas/edges';
import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import { DEFAULT_SETTINGS, type Document } from '../../src/core/domain/types';
import { buildPackage, buildPackageFiles, documentPaths, PACKAGE_FORMAT, type PackageInput, packageFileName } from '../../src/core/exchange/exportPackage';
import { formatFrontMatter, splitFrontMatter } from '../../src/core/exchange/frontMatter';
import { checkManifest, readImport } from '../../src/core/exchange/importPackage';
import { copyBundle, importOutcomeText, planImport, sourceNotes, sourceSummary } from '../../src/core/exchange/importModes';
import { folderDocumentTitle } from '../../src/core/exchange/markdownFolder';
import { insidePath, safeFileName, uniquePath } from '../../src/core/exchange/paths';
import { type ArchiveFile, ArchiveError, readZip, repairedName, writeZip } from '../../src/core/exchange/zip';
import { LEGACY_PACKAGE_FORMAT } from '../../src/core/domain/legacyNames';
import { datasetEditDiff, datasetEditOf, datasetViolations } from '../../src/core/store/datasetEdit';
import type { ExportBundle } from '../../src/core/store/repository';
import { buildSeed } from '../../src/core/store/seed';
import { canonicalJson } from '../../src/core/sync/canonical';
import { diffSyncData } from '../../src/core/sync/materialize';
import { syncedSettingsOf } from '../../src/core/sync/schema';
import { utf8Encode } from '../../src/core/sync/sha256';

const T = Date.UTC(2026, 9, 27, 9, 0, 0);
const enc = (s: string) => utf8Encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** The seed plus documents that test the edges: a text that starts with its own head, odd titles, equal titles, a coloured note. */
function sample(): ExportBundle {
  const seed = buildSeed({ seed: 7, weeks: 3, startOffset: -1, cols: 4, perCell: 2, currentWeek: '2026-W44', now: T });
  const extra: Document[] = [
    { id: 'doc-head', title: 'Mit eigenem Kopf', markdown: '---\ntitle: fremd\n---\n# Inhalt\n\n---\nNach einer Linie.\n', kind: 'document', createdAt: T, updatedAt: T + 5 },
    { id: 'doc-odd', title: 'CON: a/b\\c? *Plan* <1>.', markdown: 'Text mit Umlauten äöü ß und 😀\n\n\tEingerückt\r\nWindows-Zeile', kind: 'document', createdAt: T, updatedAt: T },
    { id: 'doc-twin-1', title: 'Zwilling', markdown: 'eins', kind: 'document', createdAt: T, updatedAt: T },
    { id: 'doc-twin-1b', title: 'zwilling', markdown: 'zwei', kind: 'document', createdAt: T, updatedAt: T },
    { id: 'note-1', title: '', markdown: 'Notiz ohne eigenen Titel\nzweite Zeile', kind: 'note', colorKey: 'green', createdAt: T, updatedAt: T },
    { id: 'doc-empty', title: '', markdown: '', kind: 'document', createdAt: T, updatedAt: T },
  ];
  return {
    version: 1,
    exportedAt: T,
    ...seed,
    documents: [...seed.documents, ...extra],
    itemDocuments: [...seed.itemDocuments, { itemId: seed.items[0].id, documentId: 'doc-odd', sort: 9 }],
    settings: { ...DEFAULT_SETTINGS, hideDone: true, theme: 'deep', hiddenColumnIds: ['col-2'], seedQuery: 'x' },
  };
}

const input = (bundle: ExportBundle, over: Partial<PackageInput> = {}): PackageInput => ({
  bundle,
  exportedAt: T,
  app: { name: 'Shoji', version: '1.0.0' },
  exportedLabel: '27.10.2026, 10:00',
  ...over,
});

/** The package's files with fields of manifest.json replaced (r13-rb1: as another version of the app wrote it). */
function withManifest(files: readonly ArchiveFile[], patch: Record<string, unknown>): { files: ArchiveFile[] } {
  return { files: files.map((f) => (f.path === 'manifest.json' ? { ...f, bytes: enc(JSON.stringify({ ...JSON.parse(dec(f.bytes)), ...patch })) } : f)) };
}

const LISTS = ['columns', 'timeRanges', 'items', 'documents', 'itemDocuments', 'canvases', 'canvasCards'] as const;
const canonicalLists = (b: ExportBundle) => canonicalJson(Object.fromEntries(LISTS.map((k) => [k, b[k]])));
const zipOf = (bundle: ExportBundle) => ({ name: 'paket-2026-10-27.zip', bytes: buildPackage(input(bundle)) });

describe('Rundlauf Export v2 → Import (Anf. 2, 3, 6; grobes Kriterium a)', () => {
  it('ergibt denselben Bestand, kanonisch gleich; die wandernden Einstellungen reisen mit, gerätelokale nicht', () => {
    const original = sample();
    const source = readImport([zipOf(original)]);
    expect(source.kind).toBe('package');
    if (source.kind !== 'package') return;
    expect(canonicalLists(source.bundle)).toBe(canonicalLists(original));
    expect(syncedSettingsOf(source.bundle.settings)).toEqual(syncedSettingsOf(original.settings));
    expect(source.bundle.settings.theme).toBe(DEFAULT_SETTINGS.theme); // device-local: not in the package
    expect(source.bundle.settings.hiddenColumnIds).toEqual([]);
    expect(source.skippedFields).toEqual([]);
    expect(source.changedFiles).toEqual([]);
    // „Ersetzen“ with the package on another device brings exactly that data set
    const other: ExportBundle = { ...original, items: [], documents: [], itemDocuments: [], canvasCards: [] };
    const { bundle } = planImport(other, source, 'replace', { newId: () => 'x', label: () => '', now: T });
    expect(canonicalLists(bundle)).toBe(canonicalLists(original));
  });

  it('der Text steht nur in der .md-Datei; daten.json verweist auf den Pfad; kein Geheimnis und nichts Gerätelokales (Kriterium c)', () => {
    const { files, manifest } = buildPackageFiles(input(sample(), { workspaceId: 'ws-1' }));
    const byPath = new Map(files.map((f) => [f.path, dec(f.bytes)] as const));
    const data = JSON.parse(byPath.get('daten.json') ?? '') as { documents: { id: string; file: string; markdown?: string }[]; settings: Record<string, unknown> };
    expect(data.documents.every((d) => d.markdown === undefined && d.file.startsWith('dokumente/') && d.file.endsWith('.md'))).toBe(true);
    expect(Object.keys(data.settings).sort()).toEqual(Object.keys(syncedSettingsOf(DEFAULT_SETTINGS)).sort());
    const all = [...byPath.values()].join('\n');
    expect(all).not.toMatch(/hiddenColumnIds|seedQuery|"theme"|recovery|token|password/i);
    const head = byPath.get(data.documents.find((d) => d.id === 'doc-head')?.file ?? '') ?? '';
    expect(head.startsWith('---\nid: "doc-head"\ntitel: "Mit eigenem Kopf"\nart: "dokument"\n')).toBe(true);
    expect(head.endsWith('---\ntitle: fremd\n---\n# Inhalt\n\n---\nNach einer Linie.\n')).toBe(true);
    expect(manifest).toMatchObject({ format: PACKAGE_FORMAT, formatVersion: 2, minReaderVersion: 2, workspaceId: 'ws-1', exportedAt: '2026-10-27T09:00:00.000Z' });
    expect(Object.keys(manifest.files)).not.toContain('manifest.json');
    expect(files[0].path).toBe('manifest.json');
    expect(byPath.get('README.txt')).toMatch(/^Shoji – Export vom 27\.10\.2026, 10:00\n/);
    expect(byPath.get('README.txt')).toContain('Ohne Shoji lesen:');
    expect(byPath.get('kalender.ics')).toMatch(/^BEGIN:VCALENDAR\r\n/);
    // r13-sn1 (N177): the name is Shoji – file, README, calendar and the manifest's app; the format name stays (stored)
    expect(packageFileName('2026-10-27')).toBe('shoji-2026-10-27.zip');
    expect(byPath.get('kalender.ics')).toContain('X-WR-CALNAME:Shoji\r\n');
    expect(byPath.get('kalender.ics')).toContain('PRODID:-//Shoji//Shoji//DE\r\n');
    expect(manifest.app).toEqual({ name: 'Shoji', version: '1.0.0' });
    const canvasFile = [...byPath.keys()].find((p) => p.startsWith('pinnwaende/'));
    expect(canvasFile).toBe('pinnwaende/Allgemein.canvas');
    const canvas = JSON.parse(byPath.get(canvasFile ?? '') ?? '') as { nodes: { type: string; file?: string }[]; edges: unknown[] };
    expect(canvas.edges).toEqual([]);
    expect(canvas.nodes.filter((n) => n.type === 'file').every((n) => byPath.has(n.file ?? ''))).toBe(true);
  });

  it('r13-w6 (W6 requirement 2): kalender.ics writes routines as real series through the same buildIcs as the settings', () => {
    const seed = buildSeed({ seed: 7, weeks: 3, startOffset: -1, cols: 4, perCell: 2, currentWeek: '2026-W44', now: T, routines: 2 });
    const [rule] = seed.recurrences;
    const bundle: ExportBundle = {
      version: 1,
      exportedAt: T,
      ...seed,
      recurrenceDays: [...seed.recurrenceDays.filter((d) => d.key !== '2026-10-28'), { id: `${rule.id}~2026-10-28`, seriesId: rule.id, key: '2026-10-28', movedDate: '2026-10-30', updatedAt: T }],
      settings: DEFAULT_SETTINGS,
    };
    const { files } = buildPackageFiles(input(bundle));
    const ics = dec(files.find((f) => f.path === 'kalender.ics')!.bytes);
    const direct = buildIcs(bundle.items, bundle.columns, bundle.timeRanges, { now: T, calendarName: 'Shoji', recurrences: bundle.recurrences, recurrenceDays: bundle.recurrenceDays });
    expect(ics).toBe(direct.ics);
    expect(direct.series).toBe(2);
    expect(ics).toContain(`UID:${rule.id}@boardy\r\n`);
    expect(ics).toContain('RRULE:FREQ=DAILY\r\n');
    expect(ics).toContain('RECURRENCE-ID;VALUE=DATE:20261028\r\nDTSTART;VALUE=DATE:20261030\r\n');
    expect(dec(files.find((f) => f.path === 'README.txt')!.bytes)).toContain('Wiederholungen als Serien');
  });

  it('r13-z0 (Z-E7, MZD-32): die .canvas-Datei trägt die Verbindungen – Karten-Ids, zugewandte Seiten, Pfeilenden, Beschriftung, Farbe als Hex; ohne Karte keine', () => {
    const seed = buildSeed({ seed: 7, weeks: 3, startOffset: -1, cols: 4, perCell: 2, currentWeek: '2026-W44', now: T, links: 6 });
    expect(seed.canvasEdges.length).toBeGreaterThan(2);
    const [first, second, ...rest] = seed.canvasEdges;
    const lost = { ...rest[0], id: canvasEdgeId(DEFAULT_CANVAS_ID, rest[0].fromCardId, 'gone'), toCardId: 'gone' };
    const edges = [{ ...first, ends: 'both' as const, label: 'hängt ab', colorKey: 'green' as const }, { ...second, ends: 'none' as const }, ...rest, lost];
    const bundle: ExportBundle = { version: 1, exportedAt: T, ...seed, canvasEdges: edges, settings: DEFAULT_SETTINGS };
    const { files } = buildPackageFiles(input(bundle, { canvasColorOf: (k) => (k === 'green' ? '#347856' : undefined) }));
    const canvas = JSON.parse(dec(files.find((f) => f.path === 'pinnwaende/Allgemein.canvas')!.bytes)) as {
      nodes: { id: string; x: number; y: number; width: number; height: number }[];
      edges: { id: string; fromNode: string; fromSide: string; fromEnd: string; toNode: string; toSide: string; toEnd: string; label?: string; color?: string }[];
    };
    expect(canvas.edges).toHaveLength(edges.length - 1); // the one whose card is gone stays out (Z-E5)
    expect(canvas.edges.map((e) => e.id)).not.toContain(lost.id);
    const nodes = new Map(canvas.nodes.map((n) => [n.id, n]));
    for (const e of canvas.edges) {
      const a = nodes.get(e.fromNode)!;
      const b = nodes.get(e.toNode)!;
      const sides = facingSides(a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height);
      expect([e.fromSide, e.toSide]).toEqual([SIDE_NAMES[sides.from], SIDE_NAMES[sides.to]]);
    }
    expect(canvas.edges.find((e) => e.id === first.id)).toMatchObject({ fromNode: first.fromCardId, toNode: first.toCardId, fromEnd: 'arrow', toEnd: 'arrow', label: 'hängt ab', color: '#347856' });
    expect(canvas.edges.find((e) => e.id === second.id)).toMatchObject({ fromEnd: 'none', toEnd: 'none' });
    expect(canvas.edges.find((e) => e.id === second.id)).not.toHaveProperty('label');
    const plain = canvas.edges.find((e) => edges.find((x) => x.id === e.id)?.ends === 'end');
    expect(plain).toMatchObject({ fromEnd: 'none', toEnd: 'arrow' });
    // daten.json carries every connection (the lost one too: nothing is lost on a way back)
    const data = JSON.parse(dec(files.find((f) => f.path === 'daten.json')!.bytes)) as { canvasEdges: { id: string }[] };
    expect(data.canvasEdges.map((e) => e.id).sort()).toEqual(edges.map((e) => e.id).sort());
  });

  it('Dateinamen: sicher, eindeutig ohne Rücksicht auf Groß/klein, mit kurzer Id; gleiche Eingabe = gleiche Bytes', () => {
    const paths = documentPaths(sample().documents);
    expect(paths.get('doc-odd')).toBe('dokumente/CON- a-b-c- -Plan- -1--docodd.md');
    expect(paths.get('doc-twin-1')).toBe('dokumente/Zwilling-doctwi.md');
    expect(paths.get('doc-twin-1b')).toBe('dokumente/zwilling-doctwi (2).md');
    expect(paths.get('note-1')).toBe('dokumente/Notiz ohne eigenen Titel-note1.md');
    expect(paths.get('doc-empty')).toBe('dokumente/Ohne Titel-docemp.md');
    expect(buildPackage(input(sample()))).toEqual(buildPackage(input(sample())));
  });
});

describe('JSON v1 und Versionsregeln (Anf. 3)', () => {
  it('eine JSON-Sicherung (v1) bleibt lesbar', () => {
    const original = sample();
    const source = readImport([{ name: 'boardy-export-2026-10-27.json', bytes: enc(JSON.stringify(original)) }]);
    expect(source.kind).toBe('backup');
    if (source.kind === 'backup') expect(canonicalLists(source.bundle)).toBe(canonicalLists(original));
    expect(sourceSummary(source)).toMatch(/^JSON-Sicherung: 4 Spalten, \d+ Elemente, \d+ Dokumente, 1 Pinnwand$/);
  });

  it('r13-sn1: a package exported under the old name (app.name „boardy“, boardy-<datum>.zip) is read as before', () => {
    const original = sample();
    // r13-rb1: as the app wrote it before 1.0 – the old format name in its manifest (legacyNames.ts)
    const { files } = withManifest(buildPackageFiles(input(original, { app: { name: 'boardy', version: '0.1.0' } })).files, { format: LEGACY_PACKAGE_FORMAT });
    const manifest = JSON.parse(dec(files[0].bytes)) as { format: string; app: { name: string } };
    expect([manifest.format, manifest.app.name]).toEqual([LEGACY_PACKAGE_FORMAT, 'boardy']);
    const source = readImport([{ name: 'boardy-2026-10-27.zip', bytes: writeZip(files, T) }]);
    expect(source.kind).toBe('package');
    if (source.kind === 'package') expect(canonicalLists(source.bundle)).toBe(canonicalLists(original));
  });

  it('r13-rb1 (N191): a new package says the new format; old and new are read – also in a folder of the ZIP – a foreign one is refused', () => {
    const original = sample();
    const { files, manifest } = buildPackageFiles(input(original));
    expect(manifest.format).toBe(PACKAGE_FORMAT);
    expect((JSON.parse(dec(files[0].bytes)) as { format: string }).format).toBe(PACKAGE_FORMAT);
    const count = (b: ExportBundle) => b.items.length + b.documents.length + b.columns.length;
    for (const format of [PACKAGE_FORMAT, LEGACY_PACKAGE_FORMAT]) {
      const list = withManifest(files, { format }).files;
      // checkManifest: in the root and – unpacked and packed again – in one folder of the ZIP
      for (const prefix of ['', 'Export vom Oktober/']) {
        const source = readImport([{ name: 'p.zip', bytes: writeZip(list.map((f) => ({ ...f, path: `${prefix}${f.path}` })), T) }]);
        expect(source.kind, `${format} ${prefix}`).toBe('package');
        if (source.kind === 'package') {
          expect(count(source.bundle)).toBe(count(original));
          expect(canonicalLists(source.bundle)).toBe(canonicalLists(original));
        }
      }
      // isPackageManifest: a manifest alone (no daten.json beside it) in a folder makes a package only by its format
      const alone = zipSync({ 'Ordner/manifest.json': enc(JSON.stringify({ format, formatVersion: 2 })), 'Ordner/Notiz.md': enc('# Notiz') });
      expect(() => readImport([{ name: 'a.zip', bytes: alone }]), format).toThrow('daten.json fehlt');
    }
    // a foreign format: refused as a package, and a lone manifest of it in a folder is no package (the notes are read)
    expect(() => readImport([{ name: 'f.zip', bytes: writeZip(withManifest(files, { format: 'obsidian-export' }).files, T) }])).toThrow('manifest.json nennt ein anderes Format');
    const foreign = zipSync({ 'Ordner/manifest.json': enc(JSON.stringify({ format: 'obsidian-export', formatVersion: 2 })), 'Ordner/Notiz.md': enc('# Notiz') });
    expect(readImport([{ name: 'v.zip', bytes: foreign }]).kind).toBe('markdown');
  });

  it('neuere Version mit bekannter minReaderVersion: gelesen, unbekannte Felder übersprungen und genannt', () => {
    const { files } = buildPackageFiles(input(sample()));
    const patched = files.map((f) => {
      if (f.path === 'manifest.json') return { ...f, bytes: enc(JSON.stringify({ ...JSON.parse(dec(f.bytes)), formatVersion: 3, minReaderVersion: 2 })) };
      if (f.path !== 'daten.json') return f;
      const data = JSON.parse(dec(f.bytes)) as Record<string, unknown> & { items: Record<string, unknown>[]; settings: Record<string, unknown> };
      data.items = data.items.map((it) => ({ ...it, priorität: 2 }));
      data.settings = { ...data.settings, weekStart: 'sunday' };
      // r13-u5w1: `recurrences` became a known list with data stage v6 – a list of a later version stands for it now
      data.sketches = [];
      return { ...f, bytes: enc(JSON.stringify(data)) };
    });
    const source = readImport([{ name: 'neu.zip', bytes: writeZip(patched, T) }]);
    expect(source.kind).toBe('package');
    if (source.kind !== 'package') return;
    expect(source.formatVersion).toBe(3);
    expect(source.skippedFields).toEqual(['Einstellung.weekStart', 'Element.priorität', 'sketches']);
    expect(source.changedFiles).toEqual(['daten.json']);
    expect(sourceNotes(source)[0]).toBe('3 Felder aus einer neueren Version übersprungen: Einstellung.weekStart, Element.priorität, sketches');
    expect(source.bundle.items.every((it) => !('priorität' in it))).toBe(true);
  });

  it('sonst klare Ablehnung: minReaderVersion zu neu, fremdes Format, fehlende Dateien', () => {
    expect(() => checkManifest({ format: PACKAGE_FORMAT, formatVersion: 4, minReaderVersion: 3 })).toThrow('Mit einer neueren Shoji-Version erstellt (Format 4) – bitte Shoji aktualisieren');
    expect(() => checkManifest({ format: 'anders', formatVersion: 2 })).toThrow('Kein Shoji-Paket');
    expect(() => checkManifest({ format: PACKAGE_FORMAT, formatVersion: 1 })).toThrow('Unbekannte Paket-Version: 1');
    expect(checkManifest({ format: PACKAGE_FORMAT, formatVersion: 2, exportedAt: '2026-10-27T09:00:00.000Z' })).toEqual({ formatVersion: 2, exportedAt: T });
    const { files } = buildPackageFiles(input(sample()));
    const withoutDoc = files.filter((f) => !f.path.startsWith('dokumente/Zwilling'));
    expect(() => readImport([{ name: 'kaputt.zip', bytes: writeZip(withoutDoc, T) }])).toThrow(/Das Paket ist unvollständig: „dokumente\/Zwilling-doctwi\.md“ fehlt/);
    expect(() => readImport([{ name: 'x.zip', bytes: enc('PK\u0003\u0004 kaputt') }])).toThrow(ArchiveError);
    expect(() => readImport([{ name: 'a.json', bytes: enc('{}') }, { name: 'b.md', bytes: enc('x') }])).toThrow(/nicht gemischt/);
  });

  it('ein entpacktes und neu gepacktes Paket (alles in einem Ordner) wird erkannt', () => {
    const { files } = buildPackageFiles(input(sample()));
    const nested = files.map((f) => ({ ...f, path: `paket-2026-10-27/${f.path}` }));
    const source = readImport([{ name: 'neu.zip', bytes: writeZip(nested, T) }]);
    expect(source.kind).toBe('package');
  });
});

describe('Pfad-Sicherheit (Anf. 1, WEB-24)', () => {
  it('Namen beim Schreiben: verbotene Zeichen, reservierte Namen, Punkt und Leerzeichen am Ende, Länge, NFC', () => {
    expect(safeFileName('a<b>c:d"e/f\\g|h?i*j', '.md')).toBe('a-b-c-d-e-f-g-h-i-j.md');
    expect(safeFileName('CON', '.md')).toBe('_CON.md');
    expect(safeFileName('lpt¹', '.txt')).toBe('_lpt¹.txt');
    expect(safeFileName('nul.tar', '.gz')).toBe('_nul.tar.gz');
    expect(safeFileName('Console', '.md')).toBe('Console.md');
    expect(safeFileName('Ende. . ', '.md')).toBe('Ende.md');
    expect(safeFileName('.versteckt', '.md')).toBe('versteckt.md');
    expect(safeFileName('Zeile\nzwei\u0007', '.md')).toBe('Zeile-zwei-.md');
    expect(safeFileName('   ', '.md')).toBe('Ohne Titel.md');
    expect(safeFileName('x'.repeat(200), '.md')).toHaveLength(80);
    expect(safeFileName('Cafe\u0301', '')).toBe('Café'); // NFC
    const taken = new Set<string>();
    expect([uniquePath('d', 'A.md', taken), uniquePath('d', 'a.md', taken), uniquePath('d', 'A.md', taken)]).toEqual(['d/A.md', 'd/a (2).md', 'd/A (3).md']);
  });

  it('Pfade beim Lesen: nichts außerhalb des Pakets (zip slip), Backslash als Trenner', () => {
    expect(insidePath('dokumente/a.md')).toBe('dokumente/a.md');
    expect(insidePath('dokumente\\b.md')).toBe('dokumente/b.md');
    expect(insidePath('./x/./y.md')).toBe('x/y.md');
    for (const bad of ['../böse.md', 'a/../../b.md', '/etc/passwd', 'C:\\Windows\\x.md', 'c:x.md', '\\\\server\\share\\x', 'ordner/', 'a\u0000b', '']) expect(insidePath(bad)).toBeUndefined();
  });

  it('ein ZIP mit unsicheren Pfaden: diese Einträge fehlen und werden genannt; UTF-8-Namen ohne Kennzeichen werden repariert', () => {
    const raw = zipSync({ 'ok.md': enc('gut'), '../böse.md': enc('x'), '/abs.md': enc('y'), 'C:/win.md': enc('z') });
    const { files, skipped } = readZip(raw);
    expect(files.map((f) => f.path)).toEqual(['ok.md']);
    expect(skipped.sort()).toEqual(['../böse.md', '/abs.md', 'C:/win.md']);
    expect(repairedName('KÃ¤se.md')).toBe('Käse.md');
    expect(repairedName('Käse.md')).toBe('Käse.md'); // Latin-1 that is no UTF-8 stays
    const umlaut = readZip(writeZip([{ path: 'Täglich/Übersicht.md', bytes: enc('x') }], T));
    expect(umlaut.files[0].path).toBe('Täglich/Übersicht.md');
  });

  it('Grenzen beim Lesen: zu viele Einträge, zu groß entpackt (nach den angegebenen Größen)', () => {
    const many = writeZip(Array.from({ length: 5 }, (_, i) => ({ path: `${i}.md`, bytes: enc('x') })), T);
    expect(() => readZip(many, { entries: 4, bytes: 1000 })).toThrow('mehr als 4 Einträge');
    const big = writeZip([{ path: 'a.md', bytes: new Uint8Array(3000) }], T);
    expect(() => readZip(big, { entries: 10, bytes: 1000 })).toThrow('entpackt größer als');
  });
});

/** The fixture vault as files with paths, as a ZIP of the folder would carry them. */
function vaultFiles(prefix = ''): { path: string; bytes: Uint8Array }[] {
  const root = join(__dirname, '..', 'fixtures', 'obsidian-tresor');
  const out: { path: string; bytes: Uint8Array }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push({ path: prefix + relative(root, full).split('\\').join('/'), bytes: new Uint8Array(readFileSync(full)) });
    }
  };
  walk(root);
  return out;
}

describe('Markdown-Ordner wie ein Obsidian-Tresor (Anf. 4)', () => {
  it('als ZIP eines Ordners: Titel aus YAML, H1 oder Dateiname, Unterordner als Hinweis, Wiki-Links bleiben, Bilder gezählt', () => {
    const source = readImport([{ name: 'Mein Tresor.zip', bytes: writeZip(vaultFiles('Mein Tresor/'), T) }]);
    expect(source.kind).toBe('markdown');
    if (source.kind !== 'markdown') return;
    expect(source.plan.documents.map((d) => d.title)).toEqual(['Notiz ohne Titel (Projekte › Ideen)', 'Reiseplan Sommer (Projekte)', '2026-10-27 (Täglich)', 'Willkommen im Tresor']);
    const welcome = source.plan.documents[3].markdown;
    expect(welcome).toContain('[[Projekte/Reise]]');
    expect(welcome.startsWith('---\ntitle: Willkommen im Tresor\n')).toBe(true); // the head stays in the text (lossless)
    expect(source.plan.images).toBe(1);
    expect(source.plan.otherFiles).toBe(1); // Leinwand.canvas; .obsidian is hidden
    expect(sourceSummary(source)).toBe('4 Markdown-Dateien → 4 Dokumente');
    // r13-s6: a picture a note points at is taken over as a medium (before: „nicht übernommen“); the vault's one is an SVG
    expect(sourceNotes(source)).toEqual(['1 SVG-Bild bleibt als Verweis (SVG wird noch nicht unterstützt)', '1 andere Datei ausgelassen']);
    // as documents: new ids, nothing else changes
    let n = 0;
    const local = sample();
    const { bundle, stats } = planImport(local, source, 'merge', { newId: () => `md-${++n}`, label: () => '', now: T });
    expect(bundle.documents.length).toBe(local.documents.length + 4);
    expect(stats.added).toBe(4);
    expect(importOutcomeText({ ...stats })).toBe('Import · 4 neu');
  });

  it('als lose Dateien; Titel-Regeln einzeln; eine zu große Datei wird genannt', () => {
    expect(folderDocumentTitle('a.md', '---\ntitel: Eigener\n---\n# H1')).toBe('Eigener');
    expect(folderDocumentTitle('Ordner/a.md', '# H1')).toBe('H1 (Ordner)');
    expect(folderDocumentTitle('a b.markdown', 'Text')).toBe('a b');
    const big = { name: 'gross.md', bytes: new Uint8Array(200_001).fill(0x61) };
    const source = readImport([{ name: 'eins.md', bytes: enc('# Eins') }, big]);
    expect(source.kind).toBe('markdown');
    if (source.kind === 'markdown') {
      expect(source.plan.documents.map((d) => d.title)).toEqual(['Eins']);
      expect(sourceNotes(source)).toEqual(['„gross.md“ ist zu groß (höchstens 200 kB)']);
    }
  });
});

describe('Arten des Imports (Anf. 3)', () => {
  const LABEL = (origin: 'local' | 'import', at: number) => `${origin === 'local' ? 'dieses Gerät' : 'Import'} @${at - T}`;

  it('Zusammenführen: ein in einem Editor geänderter Text kommt als Konfliktkopie zurück, nichts geht verloren', () => {
    const local = sample();
    const { files } = buildPackageFiles(input(local));
    const path = documentPaths(local.documents).get('doc-twin-1') ?? '';
    const edited = files.map((f) => (f.path === path ? { ...f, bytes: enc(`${dec(f.bytes)} – im Editor ergänzt`) } : f));
    const source = readImport([{ name: 'p.zip', bytes: writeZip(edited, T) }]);
    expect(source.kind === 'package' && source.changedFiles).toEqual([path]);
    const { bundle, stats } = planImport(local, source, 'merge', { newId: () => 'x', label: LABEL, now: T });
    const twin = bundle.documents.find((d) => d.id === 'doc-twin-1');
    expect(twin?.markdown).toBe(appendConflictCopy('eins', 'eins – im Editor ergänzt', LABEL('import', T)));
    expect(stats).toMatchObject({ added: 0, updated: 0, copies: 1, skipped: 0, removed: 0 });
    expect(importOutcomeText(stats)).toBe('Import · 0 neu · 1 Konfliktkopie');
  });

  it('Als Kopie: neue Ids, gleichnamige Spalten und gleiche Zeitbereiche sind die des Geräts, „Allgemein“ bleibt eine', () => {
    const local = sample();
    let n = 0;
    const copy = copyBundle(local, local, () => `neu-${++n}`);
    expect(copy.columns).toEqual([]); // all four by name
    expect(copy.timeRanges).toEqual([]);
    expect(copy.items.every((it) => it.id.startsWith('neu-') && local.columns.some((c) => c.id === it.columnId))).toBe(true);
    expect(copy.documents.every((d) => d.id.startsWith('neu-'))).toBe(true);
    expect(copy.canvases).toEqual([]);
    expect(copy.canvasCards.every((c) => c.canvasId === DEFAULT_CANVAS_ID && c.id === `${DEFAULT_CANVAS_ID}~${c.kind === 'item' ? 'item' : 'doc'}~${c.refId}`)).toBe(true);
    const { bundle, stats } = planImport(local, { kind: 'backup', bundle: local }, 'copy', { newId: () => `k-${++n}`, label: LABEL, now: T });
    expect(bundle.items.length).toBe(local.items.length * 2);
    expect(bundle.documents.length).toBe(local.documents.length * 2);
    expect(stats.skipped).toBe(0);
  });

  it('Ersetzen: die Datei gilt, gerätelokale Einstellungen bleiben; die Zählung nennt neu, geändert, entfernt', () => {
    const local = sample();
    const incoming: ExportBundle = { ...local, items: local.items.slice(1), settings: { ...DEFAULT_SETTINGS, hideDone: false, theme: 'lite' } };
    const { bundle, stats } = planImport(local, { kind: 'backup', bundle: incoming }, 'replace', { newId: () => 'x', label: LABEL, now: T });
    expect(bundle.items).toEqual(incoming.items);
    expect(bundle.settings.hideDone).toBe(false);
    expect(bundle.settings.theme).toBe('deep'); // device-local stays
    expect(stats).toMatchObject({ added: 0, updated: 0, removed: 1 });
  });
});

describe('Rückgängig-Eintrag eines Imports (DatasetEdit)', () => {
  it('Undo bringt den Bestand vorher, Redo den danach – über dieselbe Diff-Anwendung wie ein Abgleich', () => {
    const local = sample();
    const data = (b: ExportBundle) => ({ ...Object.fromEntries(LISTS.map((k) => [k, b[k]])), settings: syncedSettingsOf(b.settings) }) as Parameters<typeof diffSyncData>[0];
    const incoming: ExportBundle = { ...local, items: local.items.slice(2), documents: [...local.documents.slice(1), { id: 'neu', title: 'Neu', markdown: 'x', kind: 'document', createdAt: T, updatedAt: T }], settings: { ...local.settings, hideDone: false } };
    const before = data(local);
    const after = data(planImport(local, { kind: 'backup', bundle: incoming }, 'replace', { newId: () => 'x', label: () => '', now: T }).bundle);
    const diff = diffSyncData(before, after, []);
    const edit = datasetEditOf(before, diff);
    expect(edit.settings).toEqual({ before: { hideDone: true }, after: { hideDone: false } });
    const apply = (state: typeof before, d: ReturnType<typeof datasetEditDiff>) => {
      const out = { ...state } as Record<string, unknown>;
      for (const k of LISTS) {
        const key = (r: { id?: string; itemId?: string; documentId?: string }) => r.id ?? `${r.itemId}|${r.documentId}`;
        const drop = new Set([...d[k].remove, ...(d[k].put as { id?: string }[]).map(key)]);
        out[k] = [...(state[k] as { id?: string }[]).filter((r) => !drop.has(key(r))), ...d[k].put];
      }
      out.settings = { ...state.settings, ...d.settings };
      return out as unknown as typeof before;
    };
    const sorted = (s: typeof before) => canonicalJson(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? [...v].map((r) => canonicalJson(r)).sort() : v])));
    const redone = apply(before, datasetEditDiff(edit, 'redo'));
    expect(sorted(redone)).toBe(sorted(after));
    expect(sorted(apply(redone, datasetEditDiff(edit, 'undo')))).toBe(sorted(before));
    // an undo that would leave an item without its column is refused
    const items = Object.fromEntries(local.items.map((i) => [i.id, i]));
    expect(datasetViolations({ columns: local.columns, timeRanges: local.timeRanges, items }, { ...datasetEditDiff({}, 'undo'), columns: { put: [], remove: [local.columns[0].id] } })).toEqual(['Elemente liegen inzwischen in einer Spalte, die es dann nicht mehr gäbe']);
  });
});

describe('YAML-Kopf', () => {
  it('schreibt einen kleinen, exakt lesbaren Kopf; liest auch Kopf-Formen anderer Programme', () => {
    const head = formatFrontMatter([
      ['id', 'a"b'],
      ['titel', 'Zeile: mit # und \\'],
      ['n', 3],
      ['leer', []],
      ['liste', ['x', 'y: z']],
    ]);
    expect(head).toBe('---\nid: "a\\"b"\ntitel: "Zeile: mit # und \\\\"\nn: 3\nleer: []\nliste:\n  - "x"\n  - "y: z"\n---\n');
    expect(splitFrontMatter(`${head}Text`).data).toEqual({ id: 'a"b', titel: 'Zeile: mit # und \\', n: 3, leer: [], liste: ['x', 'y: z'] });
    const foreign = splitFrontMatter("---\r\ntitle: 'It''s' # Kommentar\r\ntags: [a, \"b, c\"]\r\nflag: true\r\nleer:\r\ntext: |\r\n  eins\r\n  zwei\r\nmap:\r\n  k: v\r\n---\r\nRumpf\r\n");
    expect(foreign).toMatchObject({ present: true, crlf: true, body: 'Rumpf\r\n', skipped: ['map'] });
    expect(foreign.data).toEqual({ title: "It's", tags: ['a', 'b, c'], flag: true, leer: null, text: 'eins\nzwei' });
    expect(splitFrontMatter('---\nkein Ende').present).toBe(false);
    expect(splitFrontMatter('Text\n---\n').present).toBe(false);
  });
});
