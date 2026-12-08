// Datei-Ausgabe und -Auswahl (Plan §4.1 „platform/files“, §3.1 JSON-Export/-Import, §8.4 ICS): gemeinsame Typen beider Varianten.
// Web (files.web.ts): Blob-Download und <input type=file>. Nativ (files.ts): Datei in den Cache schreiben und über expo-sharing
// als Datei teilen, Auswahl über expo-document-picker, Lesen über expo-file-system (alle drei auch in Expo Go).

import { APP_FILE } from '@/core/domain/appName';

/**
 * Was mit der Datei geschah: 'downloaded' (Web: Download angestoßen), 'shared' (nativ: das Teilen-Blatt war offen und ist
 * wieder zu) oder 'dismissed' (Teilen nachweislich abgebrochen). Keiner der beiden ersten belegt, dass gesichert wurde:
 * 'downloaded' entsteht direkt nach a.click() – fragt der Browser nach dem Speicherort, kann der Nutzer noch abbrechen;
 * expo-sharing löst auf iOS und Android bei jedem Schließen auf, auch nach Abbruch — nativ entsteht darum derzeit nie
 * 'dismissed'.
 */
export type SaveOutcome = 'downloaded' | 'shared' | 'dismissed';

/** How this platform saves: 'download' (web) or 'share-file' (native, the file via the share sheet). */
export type FileSaveMode = 'download' | 'share-file';

/** Beschriftung der Speichern-Aktion je Modus („Herunterladen“ vs. „Teilen“). */
export const SAVE_ACTION_LABEL: Record<FileSaveMode, string> = {
  download: 'Herunterladen',
  'share-file': 'Teilen',
};

export const MIME = {
  json: 'application/json',
  ics: 'text/calendar',
  text: 'text/plain',
  /** Markdown documents (r12c/p15b requirement 6; RFC 7763). */
  markdown: 'text/markdown',
  /** The package of „Alles exportieren“ (r13-s5). */
  zip: 'application/zip',
} as const;

/** What a Markdown file pick accepts (web `accept`, native types via pickerTypes): the MIME and both endings. */
export const MARKDOWN_ACCEPT: readonly string[] = [MIME.markdown, '.md', '.markdown'];

/** What the import of documents accepts (r12c/p16c): Markdown and plain text files (.txt). */
export const MARKDOWN_IMPORT_ACCEPT: readonly string[] = [...MARKDOWN_ACCEPT, '.txt'];

/** What „Importieren …“ in Einstellungen › Daten accepts (r13-s5): a package (.zip), a JSON backup, Markdown files. */
export const DATA_IMPORT_ACCEPT: readonly string[] = [MIME.zip, '.zip', MIME.json, '.json', ...MARKDOWN_IMPORT_ACCEPT];

/** A picked file as bytes (pickFiles, r13-s5): its name and content. */
export interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

/**
 * A file picked for reading as text (pickTextFiles): its name, its text (without a byte order mark) and its size in bytes. A file
 * over the `maxBytes` the caller named is not read: `text` is '' and `bytes` its real size.
 */
export interface PickedTextFile {
  name: string;
  text: string;
  bytes: number;
}

/** MIME per ending for entries like '.json' in `accept` (the native picker knows MIME types only). */
const MIME_OF_EXTENSION: Readonly<Record<string, string>> = { '.json': MIME.json, '.ics': MIME.ics, '.txt': MIME.text, '.md': MIME.markdown, '.markdown': MIME.markdown, '.zip': MIME.zip };

/**
 * `accept` (web form: MIME and endings) → MIME list for the native picker. Android reports .json and .md depending on the source
 * (older systems, mail attachments, messengers) as text/plain or application/octet-stream – without those two the own backup or
 * a Markdown file would be greyed out there; the content is checked when it is read anyway. iOS maps by the ending (UTI below).
 */
export function pickerTypes(accept: readonly string[], os: string): string[] {
  const types = new Set<string>();
  for (const entry of accept) {
    const t = entry.trim().toLowerCase();
    const mime = t.includes('/') ? t : MIME_OF_EXTENSION[t];
    if (mime) types.add(mime);
  }
  if (os === 'android' && (types.has(MIME.json) || types.has(MIME.markdown))) {
    types.add(MIME.text);
    types.add('application/octet-stream');
  }
  // r13-s5: Windows and older Android apps name a ZIP application/x-zip-compressed
  if (os === 'android' && types.has(MIME.zip)) {
    types.add('application/x-zip-compressed');
    types.add('application/octet-stream');
  }
  return types.size > 0 ? [...types] : ['*/*'];
}

/**
 * Apple-Typkennung (UTI) je MIME — die konkrete Kennung, die iOS der Dateiendung zuordnet (.ics → com.apple.ical.ics,
 * konform zu public.calendar-event). expo-sharing 57 reicht sie auf iOS nicht weiter (es teilt die Datei-URL, iOS liest
 * den Typ aus der Endung); sie geht trotzdem mit, damit eine spätere Version sie nutzen kann.
 */
export const UTI: Readonly<Record<string, string>> = {
  [MIME.json]: 'public.json',
  [MIME.ics]: 'com.apple.ical.ics',
  [MIME.text]: 'public.plain-text',
  [MIME.markdown]: 'net.daringfireball.markdown',
  [MIME.zip]: 'public.zip-archive',
};

/** Datei-Zugriff ist auf dieser Plattform bzw. in diesem Build nicht möglich; die Meldung ist für die Anzeige gedacht. */
export class FileAccessUnavailableError extends Error {
  readonly code = 'unavailable';

  constructor(message: string) {
    super(message);
    this.name = 'FileAccessUnavailableError';
  }
}

/** Nur noch, wenn expo-document-picker im nativen Build fehlt (Dev-Build älter als die Installation). */
export const PICK_UNAVAILABLE_MESSAGE = 'Datei öffnen ist in diesem Build nicht verfügbar (expo-document-picker fehlt) — den Dev-Build neu bauen.';

/** Das System bietet kein Teilen an (Sharing.isAvailableAsync() = false). */
export const SHARE_UNAVAILABLE_MESSAGE = 'Teilen ist auf diesem Gerät nicht verfügbar — die Datei kann nicht weitergegeben werden.';

/** Ein natives Modul fehlt im Build (Dev-Build älter als `npx expo install …`). */
export function moduleMissingMessage(pkg: string): string {
  return `${pkg} fehlt in diesem Build — den Dev-Build neu bauen.`;
}

/** Download-Namen ohne Pfad- und Steuerzeichen (Web-Download, Teilen-Titel). */
export function safeDownloadName(name: string): string {
  let out = '';
  for (const ch of name) {
    const c = ch.charCodeAt(0);
    out += c < 0x20 || c === 0x7f || '\\/:*?"<>|'.includes(ch) ? '-' : ch;
  }
  return out.trim() || `${APP_FILE}.txt`;
}
