// Datei-Ausgabe im Web: Blob-Download über einen kurz eingehängten Anker, Auswahl über ein verstecktes <input type=file>.
// Die Objekt-URL wird verzögert freigegeben — sofort nach click() bricht Safari den Download sonst gelegentlich ab.

import { decodeTextBytes } from '@/core/domain/textBytes';

import { type FileSaveMode, type PickedFile, type PickedTextFile, type SaveOutcome, safeDownloadName } from './types';

export const fileSaveMode: FileSaveMode = 'download';

const REVOKE_DELAY_MS = 30_000;

export function saveTextFile(name: string, text: string, mime: string): Promise<SaveOutcome> {
  return saveBlob(name, new Blob([text], { type: mime }));
}

/** Bytes as a file (the ZIP package, r13-s5): a download like saveTextFile – Web Share does not take a .zip in Chromium (WEB-20). */
export function saveBinaryFile(name: string, bytes: Uint8Array, mime: string): Promise<SaveOutcome> {
  return saveBlob(name, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));
}

async function saveBlob(name: string, blob: Blob): Promise<SaveOutcome> {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeDownloadName(name);
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  return 'downloaded';
}

/** The system's file dialog (a hidden <input type=file>): the chosen files; [] = cancelled (event „cancel“). */
function chooseFiles(accept: readonly string[], multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept.join(',');
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener(
      'change',
      () => {
        const files = Array.from(input.files ?? []);
        input.remove();
        resolve(files);
      },
      { once: true },
    );
    input.addEventListener(
      'cancel',
      () => {
        input.remove();
        resolve([]);
      },
      { once: true },
    );
    document.body.appendChild(input);
    input.click();
  });
}

/** Datei wählen und als Text lesen; `undefined` = abgebrochen (Ereignis „cancel“). */
export async function pickTextFile(accept: readonly string[]): Promise<string | undefined> {
  const [file] = await chooseFiles(accept, false);
  return file ? file.text() : undefined;
}

/**
 * Mehrere Dateien wählen und als Text lesen (Import von Dokumenten, r12c/p16c); `[]` = abgebrochen. Eine Datei über `maxBytes`
 * wird nicht gelesen (`text` leer, `bytes` die echte Größe). The text: readText (UTF-8 without BOM, else Windows-1252).
 */
export async function pickTextFiles(accept: readonly string[], maxBytes = Number.POSITIVE_INFINITY): Promise<PickedTextFile[]> {
  const files = await chooseFiles(accept, true);
  return Promise.all(files.map(async (file) => ({ name: file.name, text: file.size > maxBytes ? '' : await readText(file), bytes: file.size })));
}

/**
 * A picked file's text (P16C-B1): UTF-8 (a BOM dropped, as Blob.text() does); bytes that are no UTF-8 – an old Windows text file –
 * as Windows-1252, so „ä“ stays „ä“ instead of „�“. The same decoder as natively (decodeTextBytes, P16C-F1).
 */
async function readText(file: File): Promise<string> {
  return decodeTextBytes(new Uint8Array(await file.arrayBuffer()));
}

/** Several files as bytes (Einstellungen › Daten › „Importieren …“, r13-s5); [] = cancelled. */
export async function pickFiles(accept: readonly string[]): Promise<PickedFile[]> {
  const files = await chooseFiles(accept, true);
  return Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
}
