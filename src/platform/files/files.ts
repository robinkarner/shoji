// Datei-Ausgabe nativ (iOS/Android, auch Expo Go; Plan §4.1, §8.4): Text als Datei nach Paths.cache schreiben (expo-file-system)
// und die DATEI über expo-sharing teilen — nicht den Text: der Seed-Export hat ~426 000 Zeichen und sprengt als EXTRA_TEXT
// die Android-Binder-Grenze. Auswahl über expo-document-picker (Kopie im Cache), Lesen über expo-file-system.
// Die Module werden erst beim ersten Gebrauch geladen: fehlt eines im nativen Build (Dev-Build älter als die Installation),
// scheitert nur diese Aktion mit FileAccessUnavailableError statt des App-Starts. Das Web nimmt files.web.ts.

import { Platform } from 'react-native';

import { APP_FILE } from '@/core/domain/appName';
import { decodeTextBytes } from '@/core/domain/textBytes';
import {
  FileAccessUnavailableError,
  type FileSaveMode,
  moduleMissingMessage,
  PICK_UNAVAILABLE_MESSAGE,
  type PickedFile,
  type PickedTextFile,
  pickerTypes,
  type SaveOutcome,
  SHARE_UNAVAILABLE_MESSAGE,
  safeDownloadName,
  UTI,
} from './types';

export const fileSaveMode: FileSaveMode = 'share-file';

type FileSystemModule = typeof import('expo-file-system');
type SharingModule = typeof import('expo-sharing');
type DocumentPickerModule = typeof import('expo-document-picker');

/** Lädt ein natives Paket einmal; schlägt das fehl (natives Modul fehlt), wirft jeder Aufruf FileAccessUnavailableError(message). */
function lazyModule<T>(load: () => T, message: string): () => T {
  let mod: T | null | undefined;
  return () => {
    if (mod === undefined) {
      try {
        mod = load();
      } catch {
        mod = null;
      }
    }
    if (mod === null) throw new FileAccessUnavailableError(message);
    return mod;
  };
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fileSystem = lazyModule(() => require('expo-file-system') as FileSystemModule, moduleMissingMessage('expo-file-system'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharing = lazyModule(() => require('expo-sharing') as SharingModule, moduleMissingMessage('expo-sharing'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const documentPicker = lazyModule(() => require('expo-document-picker') as DocumentPickerModule, PICK_UNAVAILABLE_MESSAGE);

/**
 * Dateiname im Cache: nur [A-Za-z0-9._-]. expo-file-system setzt die URI ohne Kodierung zusammen, und expo-sharing liest
 * sie auf Android mit Uri.parse — Leerzeichen, „#“ oder „%“ ergäben dort einen falschen Pfad. Der Name erscheint beim
 * Empfänger (Dateien, Drive, Mail) als Dateiname.
 */
function cacheFileName(name: string): string {
  const ascii = safeDownloadName(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+/, '');
  return ascii || `${APP_FILE}.txt`;
}

/**
 * Text als Datei teilen (Export, .ics, Perf-Messung, Gesten-Aufnahme). 'shared' heißt nur „Teilen-Blatt war offen“:
 * expo-sharing meldet weder auf iOS noch auf Android, ob gesichert oder abgebrochen wurde (siehe SaveOutcome).
 * Die Datei bleibt im Cache liegen — Empfänger wie Drive lesen sie unter Umständen erst nach dem Schließen; das System
 * räumt den Cache selbst, und derselbe Name überschreibt die vorige Fassung.
 */
export function saveTextFile(name: string, text: string, mime: string): Promise<SaveOutcome> {
  return shareFile(name, text, mime);
}

/** Bytes as a file over the share sheet (the ZIP package, r13-s5) – the same way as saveTextFile. */
export function saveBinaryFile(name: string, bytes: Uint8Array, mime: string): Promise<SaveOutcome> {
  return shareFile(name, bytes, mime);
}

async function shareFile(name: string, content: string | Uint8Array, mime: string): Promise<SaveOutcome> {
  const { File, Paths } = fileSystem();
  const Sharing = sharing();
  if (!(await Sharing.isAvailableAsync())) throw new FileAccessUnavailableError(SHARE_UNAVAILABLE_MESSAGE);
  const file = new File(Paths.cache, cacheFileName(name));
  if (file.exists) file.delete(); // kein Rest einer längeren Vorfassung
  file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType: mime, UTI: UTI[mime], dialogTitle: safeDownloadName(name) });
  return 'shared';
}


/**
 * Dateien wählen und als Text lesen (eine oder mehrere); `[]` = abgebrochen. The text from the file's bytes (decodeTextBytes, as
 * in the web): UTF-8 without a BOM, bytes that are no UTF-8 – an old Windows text file – as Windows-1252 (P16C-F1; File.text()
 * read them with „�“).
 */
async function pickTexts(accept: readonly string[], multiple: boolean, maxBytes: number): Promise<PickedTextFile[]> {
  const picker = documentPicker();
  const { File } = fileSystem();
  const result = await picker.getDocumentAsync({ type: pickerTypes(accept, Platform.OS), copyToCacheDirectory: true, multiple });
  if (result.canceled) return [];
  const out: PickedTextFile[] = [];
  for (const asset of result.assets) {
    // copyToCacheDirectory: true → asset.uri ist eine Kopie in <cache>/DocumentPicker/, nie das Original
    const file = new File(asset.uri);
    try {
      const known = asset.size ?? file.size ?? undefined; // die Größe sagt das System; fehlt sie, wird gelesen und gemessen
      if (known !== undefined && known > maxBytes) {
        out.push({ name: asset.name, text: '', bytes: known });
        continue;
      }
      const data = await file.bytes();
      out.push({ name: asset.name, text: decodeTextBytes(data), bytes: known ?? data.length });
    } finally {
      try {
        file.delete();
      } catch {
        // Aufräumen ist Kür: bleibt die Kopie liegen, leert das System den Cache
      }
    }
  }
  return out;
}

/** Datei wählen und als Text lesen; `undefined` = abgebrochen. Text wie bei pickTexts (UTF-8 ohne BOM, sonst Windows-1252). */
export async function pickTextFile(accept: readonly string[]): Promise<string | undefined> {
  const [picked] = await pickTexts(accept, false, Number.POSITIVE_INFINITY);
  return picked?.text;
}

/**
 * Mehrere Dateien wählen und als Text lesen (Import von Dokumenten, r12c/p16c); `[]` = abgebrochen. Eine Datei über `maxBytes`
 * wird nicht gelesen (`text` leer, `bytes` die echte Größe).
 */
export function pickTextFiles(accept: readonly string[], maxBytes = Number.POSITIVE_INFINITY): Promise<PickedTextFile[]> {
  return pickTexts(accept, true, maxBytes);
}

/** Several files as bytes (Einstellungen › Daten › „Importieren …“, r13-s5); [] = cancelled. The cache copies are removed after reading. */
export async function pickFiles(accept: readonly string[]): Promise<PickedFile[]> {
  const picker = documentPicker();
  const { File } = fileSystem();
  const result = await picker.getDocumentAsync({ type: pickerTypes(accept, Platform.OS), copyToCacheDirectory: true, multiple: true });
  if (result.canceled) return [];
  const out: PickedFile[] = [];
  for (const asset of result.assets) {
    const file = new File(asset.uri);
    try {
      out.push({ name: asset.name, bytes: await file.bytes() });
    } finally {
      try {
        file.delete();
      } catch {
        // tidying up is optional: the system empties the cache
      }
    }
  }
  return out;
}
