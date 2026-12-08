// Reading what the import was given (r13-s5 requirements 3 and 4): a package (ZIP v2 with manifest.json), a JSON backup (format
// v1, today's „Sicherung“) or Markdown – a ZIP without a manifest (a vault) or loose .md files. A package is checked fully before
// anything happens: the version rules of the manifest, daten.json, the text of every document from its file (the head of the file
// is a picture, the text below it is the source), then the same checks as a JSON backup (checkExportBundle). Fields a newer
// version added are left out and named; a file changed since the export (its SHA-256 differs) is named, never refused – a text
// edited in another editor is meant to come back. Pure TypeScript; errors are German messages for display.

import { APP_NAME } from '../domain/appName';
import { decodeTextBytes } from '../domain/textBytes';
import type { Id, Millis } from '../domain/types';
import { assetIdOf, assetIdOfPath, mimeOfExtension } from '../media/assets';
import { FOLDER_IMAGE_RE } from '../media/folderImages';
import { checkExportBundle, type ExportBundle, parseExportBundle } from '../store/repository';
import { isPlainObject as isObject } from '../sync/canonical';
import { DOCUMENT_FIELDS, ENTITY_FIELDS, SETTINGS_FIELDS } from '../sync/schema';
import { sha256Bytes, toHex } from '../sync/sha256';
import { DATA_PATH, isPackageFormat, MANIFEST_PATH, PACKAGE_FORMAT_VERSION, type PackageList } from './exportPackage';
import { splitFrontMatter } from './frontMatter';
import { type MarkdownFolderPlan, planMarkdownFolder } from './markdownFolder';
import { isZip, readZip, type ArchiveFile } from './zip';

/** The newest package format this app reads completely; a newer one is read when its minReaderVersion allows it. */
export const PACKAGE_READER_VERSION = PACKAGE_FORMAT_VERSION;

/** A file the import was given: its name (a path inside a ZIP or a vault) and its bytes. */
export interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

/** The stored bytes of a medium in a package (r13-s6): `assets/<id>.<ending>`, checked against its id. */
export interface AssetFile {
  id: Id;
  mime: string;
  bytes: Uint8Array;
}

/**
 * The media files of a package: every `assets/<id>.<ending>` with a known image type whose SHA-256 is its id – the same bytes
 * the record names. A file whose content does not match is left out (and named by the caller).
 */
export function assetFilesOf(byPath: ReadonlyMap<string, Uint8Array>): { files: AssetFile[]; mismatched: string[] } {
  const files: AssetFile[] = [];
  const mismatched: string[] = [];
  for (const [path, bytes] of byPath) {
    const id = assetIdOfPath(path);
    if (!id) continue;
    const mime = mimeOfExtension(path.slice(path.lastIndexOf('.') + 1));
    if (!mime || assetIdOf(bytes) !== id) mismatched.push(path);
    else files.push({ id, mime, bytes });
  }
  files.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { files, mismatched: mismatched.sort() };
}

export type ImportSource =
  | {
      kind: 'package';
      bundle: ExportBundle;
      formatVersion: number;
      exportedAt?: Millis;
      /** Fields of a newer version left out, as „Element.priorität“ – each name once. */
      skippedFields: string[];
      /** Files whose content changed since the export (SHA-256 of the manifest differs). */
      changedFiles: string[];
      /** Entries of the ZIP left out (a path outside the package, …). */
      skippedEntries: string[];
      /** r13-s6: the bytes of media in `assets/` whose SHA-256 is their id (others are named in changedFiles). */
      assetFiles: AssetFile[];
    }
  | { kind: 'backup'; bundle: ExportBundle; exportedAt?: Millis }
  | { kind: 'markdown'; plan: MarkdownFolderPlan; skippedEntries: string[] };

/** German name of a list's records, for the note about skipped fields. */
const RECORD_NAME: Record<PackageList | 'settings', string> = {
  columns: 'Spalte',
  timeRanges: 'Zeitbereich',
  items: 'Element',
  documents: 'Dokument',
  itemDocuments: 'Verknüpfung',
  canvases: 'Pinnwand',
  canvasCards: 'Karte',
  assets: 'Bild',
  labels: 'Kategorie',
  recurrences: 'Wiederholung',
  recurrenceDays: 'Tageseintrag',
  canvasEdges: 'Verbindung',
  settings: 'Einstellung',
};

/** The fields this version knows per list of daten.json (the sync schema is the one source of the fields). */
const KNOWN_FIELDS: Record<PackageList, ReadonlySet<string>> = {
  columns: new Set(['id', ...Object.keys(ENTITY_FIELDS.column)]),
  timeRanges: new Set(['id', ...Object.keys(ENTITY_FIELDS.timeRange)]),
  items: new Set(['id', ...Object.keys(ENTITY_FIELDS.item)]),
  documents: new Set(['id', 'file', ...Object.keys(DOCUMENT_FIELDS).filter((k) => k !== 'markdown')]),
  itemDocuments: new Set(Object.keys(ENTITY_FIELDS.itemDocument)),
  canvases: new Set(['id', ...Object.keys(ENTITY_FIELDS.canvas)]),
  canvasCards: new Set(['id', ...Object.keys(ENTITY_FIELDS.canvasCard)]),
  assets: new Set(['id', ...Object.keys(ENTITY_FIELDS.asset)]),
  // r13-u5w1 (data stage v6)
  labels: new Set(['id', ...Object.keys(ENTITY_FIELDS.label)]),
  recurrences: new Set(['id', ...Object.keys(ENTITY_FIELDS.recurrence)]),
  recurrenceDays: new Set(['id', ...Object.keys(ENTITY_FIELDS.recurrenceDay)]),
  canvasEdges: new Set(['id', ...Object.keys(ENTITY_FIELDS.canvasEdge)]),
};
const KNOWN_SETTINGS: ReadonlySet<string> = new Set(Object.keys(SETTINGS_FIELDS));

/** Records without the fields this version does not know; the left-out names are added to `skipped`. */
function knownOnly(list: unknown, key: PackageList, skipped: Set<string>): unknown {
  if (!Array.isArray(list)) return list; // the check below names a missing list
  return list.map((record) => {
    if (!isObject(record)) return record;
    const out: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(record)) {
      if (KNOWN_FIELDS[key].has(field)) out[field] = value;
      else skipped.add(`${RECORD_NAME[key]}.${field}`);
    }
    return out;
  });
}

function parseJson(bytes: Uint8Array, path: string): unknown {
  try {
    return JSON.parse(decodeTextBytes(bytes));
  } catch {
    throw new Error(`„${path}“ ist kein gültiges JSON`);
  }
}

const positiveWhole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** The version rules of a manifest (requirement 3): read, read with a note, or refuse with a clear reason. */
export function checkManifest(manifest: unknown): { formatVersion: number; exportedAt?: Millis } {
  // r13-rb1 (R6-E5): both names – the format of today and the one of packages exported before 1.0
  if (!isObject(manifest) || !isPackageFormat(manifest.format)) throw new Error(`Kein ${APP_NAME}-Paket: manifest.json nennt ein anderes Format`);
  const version = manifest.formatVersion;
  if (!positiveWhole(version) || version < PACKAGE_FORMAT_VERSION) throw new Error(`Unbekannte Paket-Version: ${String(version)}`);
  const minReader = manifest.minReaderVersion === undefined ? version : manifest.minReaderVersion;
  if (!positiveWhole(minReader)) throw new Error(`Unbekannte Paket-Version: ${String(version)}`);
  if (minReader > PACKAGE_READER_VERSION) throw new Error(`Mit einer neueren ${APP_NAME}-Version erstellt (Format ${version}) – bitte ${APP_NAME} aktualisieren`);
  const at = manifest.exportedAt;
  const exportedAt = typeof at === 'number' ? at : typeof at === 'string' && Number.isFinite(Date.parse(at)) ? Date.parse(at) : undefined;
  return { formatVersion: version, exportedAt };
}

/** A manifest.json that names a package format, old or new (another program's manifest – a web app in a vault – is no package). */
function isPackageManifest(bytes: Uint8Array): boolean {
  try {
    const m: unknown = JSON.parse(decodeTextBytes(bytes));
    return isObject(m) && isPackageFormat(m.format);
  } catch {
    return false;
  }
}

/**
 * The package lies in one folder of the ZIP (someone unpacked and packed it again): that folder's prefix, else ''; undefined =
 * no package. R13-S5-B5: a manifest.json makes a package only when it names a package format or has daten.json beside it (then a
 * damaged manifest is refused with its reason instead of reading the package as notes).
 */
function packageRoot(files: readonly ArchiveFile[]): string | undefined {
  const paths = new Set(files.map((f) => f.path));
  const roots = files
    .filter((f) => f.path === MANIFEST_PATH || /^[^/]+\/manifest\.json$/.test(f.path))
    .map((f) => ({ root: f.path.slice(0, -MANIFEST_PATH.length), bytes: f.bytes }))
    .filter(({ root, bytes }) => isPackageManifest(bytes) || paths.has(`${root}${DATA_PATH}`))
    .map(({ root }) => root);
  if (roots.includes('')) return '';
  return roots.length === 1 ? roots[0] : undefined;
}

/**
 * Entries of a ZIP worth unpacking (R13-S5-B5): what a package or a Markdown folder reads – text, data, pictures. The rest (PDF,
 * audio, video …) is only counted, so it neither takes memory nor counts against ARCHIVE_MAX_BYTES.
 */
const WANTED_ENTRY = /\.(?:json|md|markdown|txt|canvas|ics)$/i;
export function wantedZipEntry(path: string): boolean {
  return WANTED_ENTRY.test(path) || FOLDER_IMAGE_RE.test(path) || /(?:^|\/)assets\//.test(path);
}

const NO_BYTES = new Uint8Array(0);

/** A package (requirement 3): manifest, daten.json and the document files → the checked data set. */
export function readPackage(entries: readonly ArchiveFile[], root = ''): Omit<Extract<ImportSource, { kind: 'package' }>, 'skippedEntries'> {
  const byPath = new Map<string, Uint8Array>();
  for (const f of entries) if (f.path.startsWith(root)) byPath.set(f.path.slice(root.length), f.bytes);
  const manifestBytes = byPath.get(MANIFEST_PATH);
  if (!manifestBytes) throw new Error(`Kein ${APP_NAME}-Paket: manifest.json fehlt`);
  const manifest = parseJson(manifestBytes, MANIFEST_PATH);
  const { formatVersion, exportedAt } = checkManifest(manifest);

  // files changed since the export: named, not refused (a text edited elsewhere comes back)
  const changedFiles: string[] = [];
  const sums = isObject(manifest) && isObject(manifest.files) ? manifest.files : {};
  for (const [path, sum] of Object.entries(sums)) {
    const bytes = byPath.get(path);
    if (bytes && typeof sum === 'string' && toHex(sha256Bytes(bytes)) !== sum.toLowerCase()) changedFiles.push(path);
  }

  const dataBytes = byPath.get(DATA_PATH);
  if (!dataBytes) throw new Error('Das Paket ist unvollständig: daten.json fehlt');
  const data = parseJson(dataBytes, DATA_PATH);
  if (!isObject(data)) throw new Error('daten.json enthält kein Objekt');
  const skipped = new Set<string>();
  for (const key of Object.keys(data)) {
    if (key !== 'settings' && !(key in KNOWN_FIELDS)) skipped.add(key);
  }
  const lists = Object.fromEntries((Object.keys(KNOWN_FIELDS) as PackageList[]).map((key) => [key, knownOnly(data[key], key, skipped)]));
  const settings: Record<string, unknown> = {};
  if (isObject(data.settings)) {
    for (const [key, value] of Object.entries(data.settings)) {
      if (KNOWN_SETTINGS.has(key)) settings[key] = value;
      else skipped.add(`${RECORD_NAME.settings}.${key}`);
    }
  }

  // the text of each document: only from its file, below the head
  const documents = Array.isArray(lists.documents)
    ? lists.documents.map((doc) => {
        if (!isObject(doc)) return doc;
        const { file, ...meta } = doc;
        if (typeof file !== 'string' || !file) throw new Error(`Dokument „${String(meta.title || meta.id)}“ nennt keine Datei`);
        const bytes = byPath.get(file);
        if (!bytes) throw new Error(`Das Paket ist unvollständig: „${file}“ fehlt`);
        const split = splitFrontMatter(decodeTextBytes(bytes));
        const body = split.present ? split.body : decodeTextBytes(bytes);
        return { ...meta, markdown: split.crlf ? body.replace(/\r\n/g, '\n') : body };
      })
    : lists.documents;

  const bundle = checkExportBundle({ version: 1, exportedAt: exportedAt ?? 0, ...lists, documents, settings });
  // r13-s6: the bytes of the media; a file whose content is not its id is named like a changed file (never taken over)
  const media = assetFilesOf(byPath);
  for (const path of media.mismatched) if (!changedFiles.includes(path)) changedFiles.push(path);
  return { kind: 'package', bundle, formatVersion, exportedAt, skippedFields: [...skipped].sort(), changedFiles: changedFiles.sort(), assetFiles: media.files };
}

const lower = (name: string) => name.toLowerCase();

/**
 * What the import was given → its source, checked fully. One .json = a backup (v1); one ZIP = a package when it has a manifest,
 * else a Markdown folder; several files or .md/.txt files = Markdown. Throws with a German message.
 */
export function readImport(files: readonly PickedFile[]): ImportSource {
  if (files.length === 0) throw new Error('Keine Datei gewählt');
  if (files.length === 1) {
    const [file] = files;
    if (isZip(file.bytes)) {
      const { files: entries, skipped, unread } = readZip(file.bytes, undefined, wantedZipEntry);
      const root = packageRoot(entries);
      if (root !== undefined) return { ...readPackage(entries, root), skippedEntries: skipped };
      // the entries left packed are counted as other files, like before
      const plan = planMarkdownFolder([...entries.map((e) => ({ name: e.path, bytes: e.bytes })), ...unread.map((name) => ({ name, bytes: NO_BYTES }))]);
      if (plan.documents.length === 0 && plan.rejected.length === 0) throw new Error(`Im ZIP-Archiv ist weder ein ${APP_NAME}-Paket noch eine Markdown-Datei`);
      return { kind: 'markdown', plan, skippedEntries: skipped };
    }
    if (lower(file.name).endsWith('.json')) {
      const bundle = parseExportBundle(decodeTextBytes(file.bytes));
      return { kind: 'backup', bundle, exportedAt: bundle.exportedAt || undefined };
    }
  }
  if (files.some((f) => isZip(f.bytes) || lower(f.name).endsWith('.json'))) throw new Error('Bitte ein ZIP, eine JSON-Sicherung oder Markdown-Dateien wählen – nicht gemischt');
  const plan = planMarkdownFolder(files.map((f) => ({ name: f.name, bytes: f.bytes })));
  if (plan.documents.length === 0 && plan.rejected.length === 0) throw new Error('Keine Markdown-Datei gewählt (.md, .markdown oder .txt)');
  return { kind: 'markdown', plan, skippedEntries: [] };
}
