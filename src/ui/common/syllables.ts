// German syllables natively (r13-si1, ADR 0022): the patterns of `hyphen` (de-1996) are in the app's bundle (Hermes bytecode) and
// are read on the first title that needs them – synchronously (a lazy require: a start without such a title never builds them),
// so the first height is the one with soft hyphens. Signature as syllables.web.ts.

import type { HyphenatorOptions, HyphenPatterns } from 'hyphen';

import { createWordHyphenator, SOFT_HYPHEN, type WordHyphenator } from '@/core/layout/hyphenation';

let loaded: WordHyphenator | null = null;

/** The word hyphenator (the patterns are read on the first call; r14-na: with the parts' least length, NARROW_PART_CHARS). */
export function syllablesNow(): WordHyphenator | null {
  if (!loaded) {
    /* eslint-disable @typescript-eslint/no-require-imports -- lazy: the patterns are read on the first title that needs them */
    const create = require('hyphen') as (p: HyphenPatterns, o?: HyphenatorOptions) => (text: string) => string;
    const patterns = require('hyphen/patterns/de-1996') as HyphenPatterns;
    /* eslint-enable @typescript-eslint/no-require-imports */
    loaded = createWordHyphenator(create(patterns, { html: false, hyphenChar: SOFT_HYPHEN, minWordLength: 1 }));
  }
  return loaded;
}

/** Natively there is nothing to wait for; signature as syllables.web.ts. */
export function loadSyllables(): Promise<(word: string) => string> {
  return Promise.resolve(syllablesNow() as (word: string) => string);
}
