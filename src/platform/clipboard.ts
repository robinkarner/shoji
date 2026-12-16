// Text to the clipboard (r13-s1: copy the recovery key) – natively without a dependency of its own, through the system's share
// sheet (with "Copy" or a password manager there); false when it was not shared.
// r14-gf17 (GF17 requirement 4, Gleichheit F-9): the app's buttons say what happens – „Teilen …“, not „Kopieren“ – and nothing
// answers „Kopiert“ afterwards (the share sheet was the answer; a dismissed sheet is no failure). The web keeps „Kopieren“.

import { Share } from 'react-native';

/** The words of a button that hands a text on (both platform files have the same shape). */
export interface CopyWords {
  button: string;
  verb: string;
  answers: boolean;
}

/** The words of a button that hands a text on, here (the web: clipboard.web.ts). */
export const COPY_WORDS: CopyWords = {
  /** The button alone. */
  button: 'Teilen …',
  /** After a noun: „Sync-Bericht teilen …“. */
  verb: 'teilen …',
  /** The app answers nothing itself: the share sheet showed, a dismissed one is no failure. */
  answers: false,
};

export async function copyText(text: string): Promise<boolean> {
  try {
    const r = await Share.share({ message: text });
    return r.action === Share.sharedAction;
  } catch {
    return false;
  }
}
