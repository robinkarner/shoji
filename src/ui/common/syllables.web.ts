// German syllables in the web (r13-si1, ADR 0022): the patterns of `hyphen` (de-1996, about 0.75 MB of source) come as a chunk of
// their own (import(), the export splits it off: the start bundle stays as it was), requested when measureText.web.ts loads (with
// the app's bundle, before the database opens; ensureFontLoaded waits for them a short while); a title measured before they are
// there is provisional, and measureText asks the board for one recount without springs once they are (as for the fonts).

import { createWordHyphenator, SOFT_HYPHEN, type WordHyphenator } from '@/core/layout/hyphenation';

let loaded: WordHyphenator | null = null;
let loading: Promise<(word: string) => string> | null = null;

/** The word hyphenator once the patterns are there, else null (then loadSyllables starts them; r14-na: with the parts' least length). */
export function syllablesNow(): WordHyphenator | null {
  return loaded;
}

/** Load the patterns (once); resolves with the word hyphenator (core createWordHyphenator, SI-E4). */
export function loadSyllables(): Promise<(word: string) => string> {
  if (loading) return loading;
  loading = Promise.all([import('hyphen'), import('hyphen/patterns/de-1996')]).then(([lib, pat]) => {
    const create = lib.default;
    // html: false – titles are plain text; minWordLength: the core decides (SI-E4), the patterns see every word it hands over
    const syllables = create(pat.default, { html: false, hyphenChar: SOFT_HYPHEN, minWordLength: 1 });
    loaded = createWordHyphenator(syllables);
    return loaded;
  });
  return loading;
}
