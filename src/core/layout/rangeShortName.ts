// Kürzel eines Zeitbereichs (r14-ka1, E13; Robin N215 „Oder man automatisch einen Kürzel hat für diese Sachen“, N235 Frage 2
// „Kürzel, da vertraue ich auf dich“): the strip of the calendar (E12, 36 / 44 px) shows a range turned by −90° – its short name
// first, its start time small after it. The short name comes from the name alone, nothing is stored (own short names in 1.1, they
// need a data step). Pure and deterministic: the same names (and the same syllables) give the same short names.
//
// Rules (E13): (0) spaces at the ends do not count; an empty name gives an empty short name (then only the start time stands).
// (1) A name of at most 10 characters: the name. (2) Else its first word (split at spaces, commas, slashes and dashes) if that has
// at most 10 characters. (3) Else the first word cut at its last syllable break (core/layout/hyphenation) so that with „.“ it has
// at most 10 characters; (3a) without a syllable break in its first 9 characters: those 9 and „.“. (4) Two ranges with the same
// short name: each with a second word gets a space and that word's first letter behind its first word, the first word cut by (3)
// so that all of it has at most 10 characters; (4a) without a second word the short name stays. Still equal: the start time tells
// them apart. The full name stays with the range's window, the hover hint and the assistive name.

import { breakPoints, type WordHyphenator } from './hyphenation';

/** The most characters a short name has (E13). */
export const SHORT_NAME_MAX = 10;

/** Where a name splits into words (E13 (2)): spaces, commas, slashes and dashes. */
const WORD_SPLIT = /[\s,/\-‐–—]+/u;
/** What a word does not carry at its ends: punctuation („(Abend)“ → „Abend“). */
const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** Characters as a person counts them (a letter with its umlaut is one, NFC). */
function count(text: string): number {
  return Array.from(text).length;
}

/** The words of a name in their order (E13 (2)), without punctuation at their ends and without empty ones. */
export function nameWords(name: string): string[] {
  return name
    .normalize('NFC')
    .split(WORD_SPLIT)
    .map((w) => w.replace(EDGE_PUNCT, ''))
    .filter((w) => w.length > 0);
}

/**
 * The word cut so that it has at most `budget` characters with its „.“ (E13 (3)): at the last syllable break that leaves room for
 * the point (the patterns of the caller's hyphenator, `hyphenate`), else (3a) its first `budget − 1` characters and „.“. A word
 * that fits stays whole.
 */
export function cutWord(word: string, budget: number, hyphenate?: WordHyphenator): string {
  if (count(word) <= budget) return word;
  const room = Math.max(1, budget - 1);
  if (hyphenate) {
    // the syllable breaks as indices (breakPoints): no soft hyphen ever leaves this module (SI-E3)
    let best = 0;
    for (const p of breakPoints(word, hyphenate)) if (count(word.slice(0, p)) <= room) best = p;
    if (best > 0) return `${word.slice(0, best)}.`;
  }
  return `${Array.from(word).slice(0, room).join('')}.`;
}

/** The short name of one range by the rules (0) to (3a) of E13 – without the comparison with the other ranges (rangeShortNames). */
export function rangeShortName(name: string, hyphenate?: WordHyphenator): string {
  const trimmed = name.normalize('NFC').trim();
  if (trimmed === '') return '';
  if (count(trimmed) <= SHORT_NAME_MAX) return trimmed;
  const first = nameWords(trimmed)[0];
  if (first === undefined) return cutWord(trimmed, SHORT_NAME_MAX, hyphenate);
  return cutWord(first, SHORT_NAME_MAX, hyphenate);
}

/**
 * The short names of all ranges, in their order (E13 with (4) and (4a)): equal short names part by the first letter of the second
 * word, where a range has one. `hyphenate`: the word hyphenator of the platform (src/ui/common/syllables) or none while the
 * patterns load – then (3a) holds for the long first words.
 */
export function rangeShortNames(names: readonly string[], hyphenate?: WordHyphenator): string[] {
  const base = names.map((n) => rangeShortName(n, hyphenate));
  const seen = new Map<string, number>();
  for (const b of base) if (b !== '') seen.set(b, (seen.get(b) ?? 0) + 1);
  return names.map((name, i) => {
    const b = base[i];
    if (b === '' || (seen.get(b) ?? 0) < 2) return b;
    const words = nameWords(name);
    if (words.length < 2) return b;
    const initial = Array.from(words[1])[0];
    return `${cutWord(words[0], SHORT_NAME_MAX - 2, hyphenate)} ${initial}`;
  });
}
