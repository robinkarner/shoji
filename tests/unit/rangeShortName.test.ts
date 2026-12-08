// Kürzel der Zeitbereiche (r14-ka1, E13; Robin N215 „Oder man automatisch einen Kürzel hat für diese Sachen“, N235 Frage 2): the
// short name from the name alone – rules (0) to (4a) with the syllables of `hyphen` (de-1996), as the app loads them.
import createHyphenator from 'hyphen';
import patterns from 'hyphen/patterns/de-1996';
import { describe, expect, it } from 'vitest';

import { createWordHyphenator, SOFT_HYPHEN } from '@/core/layout/hyphenation';
import { cutWord, nameWords, rangeShortName, rangeShortNames, SHORT_NAME_MAX } from '@/core/layout/rangeShortName';

const hyphenate = createWordHyphenator(createHyphenator(patterns, { html: false, hyphenChar: SOFT_HYPHEN, minWordLength: 1 }));
const short = (name: string) => rangeShortName(name, hyphenate);

describe('rangeShortName (E13 (0) to (3a))', () => {
  it('(1) keeps a name of at most 10 characters', () => {
    expect(short('Vormittag')).toBe('Vormittag');
    expect(short('Abend')).toBe('Abend');
    expect(short('Mittagspau')).toBe('Mittagspau');
  });
  it('(0) does not count spaces at the ends; an empty name gives an empty short name', () => {
    expect(short('  Abend  ')).toBe('Abend');
    expect(short('')).toBe('');
    expect(short('   ')).toBe('');
  });
  it('(2) takes the first word of a longer name (split at spaces, commas, slashes and dashes)', () => {
    expect(short('Training Abend')).toBe('Training');
    expect(short('Früh, vor der Arbeit')).toBe('Früh');
    expect(short('Abend/Nacht Dienst')).toBe('Abend');
    expect(short('Spät-Schicht am Wochenende')).toBe('Spät');
  });
  it('(3) cuts a long first word at its last syllable break that leaves room for the point', () => {
    // Nach|mit|tags|schicht: „Nachmittags“ has 11 characters, so the break after „Nachmit“
    expect(short('Nachmittagsschicht')).toBe('Nachmit.');
    expect(short('Vormittagsschicht Montag')).toBe('Vormit.');
    // Abend|ak|ti|vi|tät: the last break with room is after „Abendakti“ (9 characters)
    expect(short('Abendaktivität')).toBe('Abendakti.');
  });
  it('(3) counts an umlaut as one character', () => {
    expect(short('Frühstückspause')).toBe('Früh.');
    expect(short('Mittagsruhe')).toBe('Mittags.');
    expect(Array.from(short('Steuererklärung')).length).toBeLessThanOrEqual(SHORT_NAME_MAX);
  });
  it('(3a) without a syllable break in the first 9 characters: those 9 and a point', () => {
    expect(short('Xxxxxxxxxxxxx')).toBe('Xxxxxxxxx.');
    // a name the patterns may not touch (a capital inside, SI-E4)
    expect(short('McKinseyProjekt')).toBe('McKinseyP.');
    // without the patterns (still loading in the web) the same rule
    expect(rangeShortName('Nachmittagsschicht')).toBe('Nachmitta.');
  });
  it('gives the same output for the same input (deterministic)', () => {
    const names = ['Nachmittagsschicht', 'Training Abend', '', 'Xxxxxxxxxxxxx', 'Frühstückspause'];
    expect(names.map(short)).toEqual(names.map(short));
    expect(rangeShortNames(names, hyphenate)).toEqual(rangeShortNames(names, hyphenate));
  });
  it('never gives more than 10 characters', () => {
    for (const n of ['Elternsprechtag', 'Geburtstagsfeier', 'Hausverwaltung', 'Donaudampfschifffahrt', 'A'.repeat(40), 'Ö'.repeat(12)]) {
      expect(Array.from(short(n)).length, n).toBeLessThanOrEqual(SHORT_NAME_MAX);
    }
  });
});

describe('rangeShortNames (E13 (4), (4a))', () => {
  it('(4) parts equal short names by the first letter of the second word; (4a) without one it stays', () => {
    expect(rangeShortNames(['Training', 'Training Abend'], hyphenate)).toEqual(['Training', 'Training A']);
  });
  it('(4) cuts a long first word so that all of it has at most 10 characters', () => {
    expect(rangeShortNames(['Vormittag Früh', 'Vormittag Spät'], hyphenate)).toEqual(['Vormit. F', 'Vormit. S']);
    expect(rangeShortNames(['Nachmittagsschicht Montag', 'Nachmittagsschicht Dienstag'], hyphenate)).toEqual(['Nachmit. M', 'Nachmit. D']);
  });
  it('leaves the others alone and keeps equal names equal (the start time parts them)', () => {
    expect(rangeShortNames(['Morgen', 'Training Früh', 'Training Früh', 'Abend'], hyphenate)).toEqual(['Morgen', 'Training F', 'Training F', 'Abend']);
    expect(rangeShortNames(['', ''], hyphenate)).toEqual(['', '']);
  });
});

describe('helpers', () => {
  it('nameWords splits at spaces, commas, slashes and dashes and drops punctuation at the ends', () => {
    expect(nameWords('  (Abend), Nacht/Früh-Dienst ')).toEqual(['Abend', 'Nacht', 'Früh', 'Dienst']);
  });
  it('cutWord keeps a word that fits and cuts at a syllable otherwise', () => {
    expect(cutWord('Training', 8, hyphenate)).toBe('Training');
    expect(cutWord('Vormittag', 8, hyphenate)).toBe('Vormit.');
    expect(cutWord('Xxxxxxxxxx', 8)).toBe('Xxxxxxx.');
  });
});
