// Datei-Ausgabe und -Auswahl (Plan §4.1): `./files` löst Metro je Plattform auf (files.web.ts im Web, files.ts nativ).
//   saveTextFile(name, text, mime) → 'downloaded' (Web: angestoßen, Ausgang unbekannt) | 'shared' (nativ: Teilen-Blatt war offen, Ausgang unbekannt) | 'dismissed'
//   pickTextFile(accept)           → Text oder undefined (abgebrochen); FileAccessUnavailableError nur, wenn nativ ein Modul fehlt
//   pickTextFiles(accept, maxBytes?) → mehrere Dateien als { name, text, bytes } ([] = abgebrochen); größere als maxBytes werden nicht gelesen
//   fileSaveMode                   → 'download' | 'share-file'; Beschriftung über SAVE_ACTION_LABEL
//   saveBinaryFile(name, bytes, mime) and pickFiles(accept) → bytes instead of text (r13-s5: the ZIP package and „Importieren …“)

export { fileSaveMode, pickFiles, pickTextFile, pickTextFiles, saveBinaryFile, saveTextFile } from './files';
export * from './types';
