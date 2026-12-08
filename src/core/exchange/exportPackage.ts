// Export v2 as a package (r13-s5 requirement 2, DMG e): one ZIP `<APP_FILE>-<date>.zip` (r13-sn1; before under the old name) that
// is readable without the app.
//   manifest.json  format, versions, app, time, workspace, counts, SHA-256 per file
//   README.txt     what lies where (German, one page)
//   daten.json     every synced kind and the settings that travel (device-local ones never); documents without their text, with
//                  the path of their file – the text lies ONLY in that file (one source per fact)
//   dokumente/<Titel>-<kurze Id>.md   YAML head (id, titel, art, farbe, erstellt, geändert, elemente), then the text unchanged
//   pinnwaende/<Name>.canvas          JSON Canvas 1.0, a picture only (not read by the import)
//   kalender.ics                      the existing ICS export, a picture only
//   assets/<id>.<Endung>              r13-s6: the stored bytes of each medium this device has (stored, not deflated); a document's
//                                     link `![…](assets/<id>.jpg)` and an image card point there, Obsidian shows them as they are.
//                                     daten.json carries the records (never bytes); a medium without bytes here is named.
// Deterministic for the same input (the ZIP's DOS times follow the time zone, its content does not). Pure TypeScript.

import { buildIcs } from '../calendar/ics';
import { byZ } from '../canvas/zOrder';
import { canvasFileEnds, facingSides, SIDE_NAMES } from '../canvas/edges';
import { APP_FILE, APP_NAME } from '../domain/appName';
import { displayTitle } from '../domain/documents';
import { LEGACY_PACKAGE_FORMAT } from '../domain/legacyNames';
import { plural } from '../domain/plural';
import { imageAspect, imageCardHeight } from '../canvas/autoSize';
import type { Asset, Canvas, CanvasCard, CanvasCardKind, CanvasEdge, CategoryColorKey, Column, Document, Id, Item, Millis } from '../domain/types';
import { assetPath } from '../media/assets';
import type { ExportBundle } from '../store/repository';
import { syncedSettingsOf } from '../sync/schema';
import { sha256Bytes, toHex, utf8Encode } from '../sync/sha256';
import { type FrontField, formatFrontMatter } from './frontMatter';
import { safeFileName, uniquePath } from './paths';
import { type ArchiveFile, writeZip } from './zip';

/**
 * Format a new package writes (r13-rb1, Robin N191; R6-E4: neutral and fixed, never from APP_FILE). Packages exported before 1.0
 * say LEGACY_PACKAGE_FORMAT: the import reads both for good (R6-E5); anything else is no package.
 */
export const PACKAGE_FORMAT = 'kalender-kanban-export';
/** Every format the import reads (stored name, S-E4). */
export const PACKAGE_FORMATS = [PACKAGE_FORMAT, LEGACY_PACKAGE_FORMAT] as const;
export type PackageFormat = (typeof PACKAGE_FORMATS)[number];
export const isPackageFormat = (v: unknown): v is PackageFormat => PACKAGE_FORMATS.some((f) => f === v);
/** Version of the package this app writes. */
export const PACKAGE_FORMAT_VERSION = 2;
/** The oldest reader that can read what this app writes (a later version raises it only for a change old readers misread). */
export const PACKAGE_MIN_READER_VERSION = 2;

export const MANIFEST_PATH = 'manifest.json';
export const DATA_PATH = 'daten.json';
export const README_PATH = 'README.txt';
export const CALENDAR_PATH = 'kalender.ics';
export const DOCUMENTS_FOLDER = 'dokumente';
export const CANVAS_FOLDER = 'pinnwaende';

/** The lists of the data set a package counts (names as in daten.json). */
export const PACKAGE_LISTS = [
  'columns',
  'timeRanges',
  'items',
  'documents',
  'itemDocuments',
  'canvases',
  'canvasCards',
  'assets',
  // r13-u5w1 (data stage v6): the format stays 2 – an older reader skips these lists and fields and names them (never silent)
  'labels',
  'recurrences',
  'recurrenceDays',
  'canvasEdges',
] as const;
export type PackageList = (typeof PACKAGE_LISTS)[number];

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT;
  formatVersion: number;
  minReaderVersion: number;
  app: { name: string; version: string };
  /** ISO 8601 in UTC. */
  exportedAt: string;
  workspaceId?: string;
  counts: Record<PackageList, number>;
  /** Path → SHA-256 (hex) of every file but the manifest. */
  files: Record<string, string>;
}

/** A document in daten.json: everything but its text, plus the path of the file that holds it. */
export type PackageDocument = Omit<Document, 'markdown'> & { file: string };

export interface PackageInput {
  /** The data set (repository export); its settings may be complete – only the synced ones go out. */
  bundle: ExportBundle;
  exportedAt: Millis;
  app: { name: string; version: string };
  /** Id of the sync workspace this device belongs to, if any. */
  workspaceId?: string;
  /** Local date and time for the README („27.10.2026, 10:00“): the core knows no time zone. */
  exportedLabel: string;
  /** Column colour as a CSS colour name for kalender.ics (tokens.ts), as the .ics export of the settings passes it. */
  icsColorOf?: (column: Column) => string | undefined;
  /** r13-s6: the stored bytes of the media this device has, by id (the platform's store reads them; absent = none). */
  assetBytes?: ReadonlyMap<Id, Uint8Array>;
  /** r13-z0 (Z-E7): a connection's colour as the hex of its light token (tokens.ts); absent = no colour in the `.canvas`. */
  canvasColorOf?: (key: CategoryColorKey) => string | undefined;
}

/** File name of the package for a local date („shoji-2026-10-27.zip“). */
export function packageFileName(date: string): string {
  return `${APP_FILE}-${date}.zip`;
}

/** „3f2a9c“: the first six letters and digits of an id, for a file name that stays unique when titles repeat. */
function shortId(id: Id): string {
  return id.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toLowerCase() || 'x';
}

const KIND_WORD: Record<NonNullable<Document['kind']>, string> = { note: 'notiz', document: 'dokument' };

const iso = (ms: Millis) => new Date(ms).toISOString();

/** Paths of the document files, by document id: „dokumente/<Titel>-<kurze Id>.md“, unique regardless of case. */
export function documentPaths(documents: readonly Document[]): Map<Id, string> {
  const taken = new Set<string>();
  const out = new Map<Id, string>();
  for (const doc of documents) out.set(doc.id, uniquePath(DOCUMENTS_FOLDER, safeFileName(displayTitle(doc), `-${shortId(doc.id)}.md`), taken));
  return out;
}

/** The text of a document file: the YAML head, then the document's text exactly as stored. */
export function documentFileText(doc: Document, itemIds: readonly Id[]): string {
  const fields: FrontField[] = [
    ['id', doc.id],
    ['titel', displayTitle(doc)],
    ['art', KIND_WORD[doc.kind ?? 'document']],
  ];
  if (doc.colorKey) fields.push(['farbe', doc.colorKey]);
  fields.push(['erstellt', iso(doc.createdAt)], ['geändert', iso(doc.updatedAt)], ['elemente', [...itemIds]]);
  return `${formatFrontMatter(fields)}${doc.markdown}`;
}

/** Height of a card in the picture when the card has none of its own (the app measures it from the content). */
const PICTURE_HEIGHT: Record<CanvasCardKind, number> = { note: 160, document: 320, item: 60, image: 240 };
const COLLAPSED_PICTURE_HEIGHT = 40;

/** A connection in JSON Canvas 1.0 (Z-E7, MZD-32). */
interface CanvasFileEdge {
  id: string;
  fromNode: string;
  fromSide: string;
  fromEnd: 'none' | 'arrow';
  toNode: string;
  toSide: string;
  toEnd: 'none' | 'arrow';
  color?: string;
  label?: string;
}

interface CanvasNode {
  id: string;
  type: 'file' | 'text';
  file?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A pinboard as JSON Canvas 1.0 (jsoncanvas.org): documents, notes and (r13-s6) images as file nodes – an image at the height its
 * aspect gives –, items as text nodes, in paint order. r13-z0 (Z-E7): the connections between them as edges – nodes by card id,
 * the sides that face each other in the file's own boxes (Z-E2), an arrow where the connection shows one, its label and colour
 * (the hex of the light token); a connection whose card is not on the pinboard is left out (Z-E5).
 */
export function canvasFileText(
  cards: readonly CanvasCard[],
  docPaths: ReadonlyMap<Id, string>,
  items: ReadonlyMap<Id, Item>,
  assets: ReadonlyMap<Id, Asset> = new Map(),
  edges: readonly CanvasEdge[] = [],
  colorOf?: (key: CategoryColorKey) => string | undefined,
): string {
  const nodes: CanvasNode[] = [...cards].sort(byZ).map((card) => {
    const asset = card.kind === 'image' ? assets.get(card.refId) : undefined;
    const natural = asset ? imageCardHeight(card.width, imageAspect(asset)) : PICTURE_HEIGHT[card.kind];
    const height = card.collapsed ? COLLAPSED_PICTURE_HEIGHT : (card.height ?? natural);
    const box = { id: card.id, x: Math.round(card.x), y: Math.round(card.y), width: Math.round(card.width), height: Math.round(height) };
    if (card.kind === 'item') {
      const item = items.get(card.refId);
      return { ...box, type: 'text', text: item ? `- [${item.doneAt !== undefined ? 'x' : ' '}] ${item.title}` : '(Element gelöscht)' };
    }
    if (card.kind === 'image') return asset ? { ...box, type: 'file', file: assetPath(asset.id, asset.mime) } : { ...box, type: 'text', text: '(Bild fehlt)' };
    const file = docPaths.get(card.refId);
    return file ? { ...box, type: 'file', file } : { ...box, type: 'text', text: '(Dokument gelöscht)' };
  });
  const boxes = new Map(nodes.map((n) => [n.id, n]));
  const lines: CanvasFileEdge[] = [];
  for (const e of [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const a = boxes.get(e.fromCardId);
    const b = boxes.get(e.toCardId);
    if (!a || !b || a === b) continue;
    const sides = facingSides(a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height);
    const ends = canvasFileEnds(e.ends);
    const line: CanvasFileEdge = { id: e.id, fromNode: a.id, fromSide: SIDE_NAMES[sides.from], fromEnd: ends.fromEnd, toNode: b.id, toSide: SIDE_NAMES[sides.to], toEnd: ends.toEnd };
    const color = e.colorKey ? colorOf?.(e.colorKey) : undefined;
    if (color) line.color = color;
    if (e.label) line.label = e.label;
    lines.push(line);
  }
  return `${JSON.stringify({ nodes, edges: lines }, null, 2)}\n`;
}

/** The README of the package: what lies where, how to read it without the app and how to bring it back. */
export function readmeText(label: string, counts: Readonly<Record<PackageList, number>>): string {
  const lines = [
    `${APP_NAME} – Export vom ${label}`,
    '',
    `Inhalt: ${plural(counts.columns, 'Spalte', 'Spalten')}, ${plural(counts.items, 'Element', 'Elemente')}, ${plural(counts.documents, 'Dokument', 'Dokumente')}, ${plural(counts.canvases, 'Pinnwand', 'Pinnwände')}.`,
    '',
    'Was wo liegt:',
    '',
    '  dokumente/     Je Dokument und Notiz eine Markdown-Datei (.md). Jeder Texteditor öffnet sie.',
    '                 Oben steht zwischen zwei Zeilen „---“ ein kurzer Kopf (Titel, Art, Farbe,',
    '                 Datum, verknüpfte Elemente), darunter der Text.',
    '  pinnwaende/    Je Pinnwand eine .canvas-Datei (JSON Canvas 1.0, etwa für Obsidian).',
    '  assets/        Die Bilder (JPEG oder PNG); Dokumente und Pinnwände zeigen mit „assets/…“ darauf.',
    '  kalender.ics   Alle Elemente mit Tag, Zeitbereich oder Uhrzeit als Termine, Wiederholungen als Serien (Google, Apple, Outlook).',
    '  daten.json     Spalten, Zeitbereiche, Elemente, Verknüpfungen, Pinnwände, Kategorien,',
    '                 Wiederholungen und Einstellungen als JSON – maschinenlesbar.',
    '  manifest.json  Format, Version, Anzahlen und eine Prüfsumme (SHA-256) je Datei.',
    '',
    `Ohne ${APP_NAME} lesen: Den entpackten Ordner kann Obsidian direkt als Tresor öffnen;`,
    'dann sind die Dokumente Notizen und die Pinnwände Leinwände.',
    '',
    `Wieder einspielen: In ${APP_NAME} unter Einstellungen › Daten › „Importieren …“ dieses ZIP wählen.`,
    'Gelesen werden daten.json und der Text der .md-Dateien. Ein in einem Editor geänderter Text',
    `wird übernommen; weicht er vom Text in ${APP_NAME} ab, bleibt er als Konfliktkopie darunter erhalten.`,
    'Der Kopf der .md-Dateien, die .canvas-Dateien und kalender.ics sind nur Abbilder und werden',
    'beim Import nicht gelesen.',
    '',
    'Nicht enthalten: Einstellungen, die nur für ein Gerät gelten (Hell oder dunkel, ausgeblendete',
    'Spalten, Stundenhöhe …), Zugangsdaten und Schlüssel für den Sync.',
    '',
  ];
  return lines.join('\n');
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The files of a package (manifest first), and its manifest. */
export function buildPackageFiles(input: PackageInput): { files: ArchiveFile[]; manifest: PackageManifest } {
  const { bundle } = input;
  const docPaths = documentPaths(bundle.documents);
  const pathOf = (id: Id) => docPaths.get(id) as string; // every document has one
  const itemsOf = new Map<Id, Id[]>();
  for (const link of bundle.itemDocuments) itemsOf.set(link.documentId, [...(itemsOf.get(link.documentId) ?? []), link.itemId]);
  const counts = Object.fromEntries(PACKAGE_LISTS.map((key) => [key, bundle[key].length])) as Record<PackageList, number>;

  const documents: PackageDocument[] = bundle.documents.map(({ markdown: _text, ...meta }) => ({ ...meta, file: pathOf(meta.id) }));
  const data = {
    columns: bundle.columns,
    timeRanges: bundle.timeRanges,
    items: bundle.items,
    documents,
    itemDocuments: bundle.itemDocuments,
    canvases: bundle.canvases,
    canvasCards: bundle.canvasCards,
    // r13-s6: the records of the media (their bytes lie under assets/)
    assets: bundle.assets,
    // r13-u5w1: labels, the sections of a series and their day entries, connections between pinboard cards
    labels: bundle.labels,
    recurrences: bundle.recurrences,
    recurrenceDays: bundle.recurrenceDays,
    canvasEdges: bundle.canvasEdges,
    settings: syncedSettingsOf(bundle.settings),
  };
  const assets = new Map(bundle.assets.map((a) => [a.id, a] as const));
  const text: { path: string; text: string }[] = [
    { path: README_PATH, text: readmeText(input.exportedLabel, counts) },
    { path: DATA_PATH, text: json(data) },
  ];
  for (const doc of bundle.documents) text.push({ path: pathOf(doc.id), text: documentFileText(doc, itemsOf.get(doc.id) ?? []) });
  const items = new Map(bundle.items.map((i) => [i.id, i] as const));
  const taken = new Set<string>();
  for (const canvas of bundle.canvases) {
    const cards = bundle.canvasCards.filter((c) => c.canvasId === canvas.id);
    text.push({ path: uniquePath(CANVAS_FOLDER, safeFileName(canvasTitle(canvas), '.canvas', 'Pinnwand'), taken), text: canvasFileText(cards, docPaths, items, assets, bundle.canvasEdges.filter((e) => e.canvasId === canvas.id), input.canvasColorOf) });
  }
  // r13-w6 (W6 requirement 2): the same buildIcs as the settings' export – routines as real series
  const ics = buildIcs(bundle.items, bundle.columns, bundle.timeRanges, {
    now: input.exportedAt,
    calendarName: APP_NAME,
    colorOf: input.icsColorOf,
    recurrences: bundle.recurrences,
    recurrenceDays: bundle.recurrenceDays,
  });
  text.push({ path: CALENDAR_PATH, text: ics.ics });

  const files: ArchiveFile[] = text.map((t) => ({ path: t.path, bytes: utf8Encode(t.text) }));
  // the bytes of the media, compressed already: stored (their SHA-256 in the manifest is their id)
  for (const a of bundle.assets) {
    const bytes = input.assetBytes?.get(a.id);
    if (bytes) files.push({ path: assetPath(a.id, a.mime), bytes, stored: true });
  }
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    minReaderVersion: PACKAGE_MIN_READER_VERSION,
    app: input.app,
    exportedAt: iso(input.exportedAt),
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    counts,
    files: Object.fromEntries(files.map((f) => [f.path, toHex(sha256Bytes(f.bytes))])),
  };
  return { files: [{ path: MANIFEST_PATH, bytes: utf8Encode(json(manifest)) }, ...files], manifest };
}

function canvasTitle(canvas: Canvas): string {
  return canvas.title.trim() || 'Pinnwand';
}

/** The package as ZIP bytes. */
export function buildPackage(input: PackageInput): Uint8Array {
  return writeZip(buildPackageFiles(input).files, input.exportedAt);
}
