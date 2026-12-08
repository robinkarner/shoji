// Text to the clipboard (r13-s1: copy the recovery key) – in the browser through the Clipboard API (secure context only);
// false when the browser refuses (then the person selects the text by hand).
// r14-gf17 (GF17 requirement 4): the words of the buttons (the app says „Teilen …“, clipboard.ts).

import type { CopyWords } from './clipboard';

/** The words of a button that hands a text on, here (the app: clipboard.ts). */
export const COPY_WORDS: CopyWords = {
  /** The button alone. */
  button: 'Kopieren',
  /** After a noun: „Sync-Bericht kopieren“. */
  verb: 'kopieren',
  /** The button answers „Kopiert“ or „Nicht kopiert“ (the clipboard says nothing itself). */
  answers: true,
};

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
