// Silbentrennung (r13-si1, core/layout/hyphenation): the patterns of `hyphen` 1.14.1 (de-1996) under the rules SI-E4, the text
// prepared for a width (SI-E1: only a word that does not fit its line alone), and the wrap at soft hyphens (textWrap).
import createHyphenator from 'hyphen';
import patterns from 'hyphen/patterns/de-1996';
import { describe, expect, it } from 'vitest';

import { BREAK_MARK, breakPoints, canHyphenateWord, createWordHyphenator, dotBreaks, HYPHEN_GLYPH, hyphenateWord, hyphenFloor, markDashes, markSlashes, mayBreakInside, MIN_TEXT_WIDTH, NARROW_PART_CHARS, prepareText, SOFT_HYPHEN, stripSoftHyphens } from '@/core/layout/hyphenation';
import { breaksInsideWord, cutAtSyllableEnd, drawnLine, hyphenationKeepsText, sameWrap, syllableLines, syllableRowsShown, wordBoundaryLines, wordPieces, wrapLineCount, wrapLines } from '@/core/layout/textWrap';

const syllables = createHyphenator(patterns, { html: false, hyphenChar: SOFT_HYPHEN, minWordLength: 1 });
/** The word with „|“ where a soft hyphen goes (readable expectations). */
const marked = (word: string) => hyphenateWord(word, syllables).split(SOFT_HYPHEN).join('|');
/** Monospaced: 8 px a character, the hyphen glyph 6 px (as Inter: narrower than a letter). */
const mono = (s: string) => Array.from(s).reduce((n, c) => n + (c === HYPHEN_GLYPH ? 6 : c === SOFT_HYPHEN ? 0 : 8), 0);

describe('hyphenateWord (patterns de-1996, SI-E4: each part at least 3 characters)', () => {
  // the words of the order (Anf. 2), compounds, names, English words, codes and numbers – 36 words with their expected breaks
  const cases: [string, string][] = [
    ['Nachmittagsschicht', 'Nach|mit|tags|schicht'],
    ['Hautcheck', 'Haut|check'],
    ['Augenarzt', 'Augen|arzt'],
    ['Blutabnahme', 'Blut|ab|nahme'],
    ['Abendessen', 'Abend|essen'],
    ['Nachbereitung', 'Nach|be|rei|tung'],
    ['vorbereiten', 'vor|be|rei|ten'],
    ['Datenanalyse', 'Daten|ana|lyse'],
    ['Steuererklärung', 'Steu|er|erklä|rung'],
    ['Elternsprechtag', 'Eltern|sprech|tag'],
    ['Hausverwaltung', 'Haus|ver|wal|tung'],
    ['Geburtstagsfeier', 'Geburts|tags|feier'],
    ['Wochenendeinkauf', 'Wochen|end|ein|kauf'],
    ['Zahnarzttermin', 'Zahn|arzt|ter|min'],
    ['Bewerbungsgespräch', 'Bewer|bungs|ge|spräch'],
    ['Donaudampfschifffahrt', 'Donau|dampf|schiff|fahrt'],
    ['Kindergarten', 'Kin|der|gar|ten'],
    ['Fußballtraining', 'Fuß|ball|trai|ning'],
    ['Straßenbahn', 'Stra|ßen|bahn'],
    ['Müllabfuhr', 'Müll|ab|fuhr'],
    ['Physiotherapie', 'Phy|sio|the|ra|pie'],
    ['Silbentrennung', 'Sil|ben|tren|nung'],
    ['Weihnachten', 'Weih|nach|ten'],
    // names: hyphenated like any word (a capital only at the start)
    ['Österreich', 'Öster|reich'],
    ['Salzburg', 'Salz|burg'],
    ['Johannes', 'Johan|nes'],
    ['Christoph', 'Chris|toph'],
    // English words: the German patterns find their compounds
    ['Download', 'Down|load'],
    ['Workshop', 'Work|shop'],
    ['Deadline', 'Dead|line'],
    ['Software', 'Soft|ware'],
    // never: short words, codes, numbers, capitals inside, signs (SI-E4)
    ['Wien', 'Wien'],
    ['Urlaub', 'Urlaub'],
    ['iPhone', 'iPhone'],
    ['McKinsey', 'McKinsey'],
    ['ABCDEFGH', 'ABCDEFGH'],
    ['Termin2026', 'Termin2026'],
    ['R13-KD1', 'R13-KD1'],
    ['user@example', 'user@example'],
    ['Ordner/Projekt', 'Ordner/Projekt'],
    ['12345678', '12345678'],
    ['Uhr:zeiten', 'Uhr:zeiten'],
  ];
  it.each(cases)('%s → %s', (word, expected) => {
    expect(marked(word)).toBe(expected);
  });

  it('counts at least 30 words with an expected break', () => {
    expect(cases.filter(([, e]) => e.includes('|')).length).toBeGreaterThanOrEqual(30);
  });

  it('keeps every part of a break at least 3 characters (Au|gen → Augen, se and me dropped)', () => {
    for (const [word] of cases) for (const p of breakPoints(word, syllables)) expect(Math.min(p, word.length - p)).toBeGreaterThanOrEqual(3);
  });

  it('canHyphenateWord: letters only, from 6 letters, no capital inside', () => {
    expect([canHyphenateWord('Termin'), canHyphenateWord('Arzt'), canHyphenateWord('eBay-Kauf'), canHyphenateWord('Größe2'), canHyphenateWord('Äpfelernte')]).toEqual([true, false, false, false, true]);
  });

  it('createWordHyphenator caches per word and gives the same text', () => {
    let calls = 0;
    const counted = (w: string) => {
      calls += 1;
      return syllables(w);
    };
    const h = createWordHyphenator(counted);
    expect(h('Nachmittagsschicht')).toBe(`Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}tags${SOFT_HYPHEN}schicht`);
    h('Nachmittagsschicht');
    expect(calls).toBe(1);
  });
});

describe('prepareText (SI-E1: only a word that does not fit its line alone)', () => {
  const h = createWordHyphenator(syllables);

  it('leaves a text whose words all fit as the same string', () => {
    const text = 'Termin beim Zahnarzt am Montag';
    expect(prepareText(text, 120, mono, h)).toEqual({ text, overlong: false });
  });

  it('marks only the word wider than the line, punctuation outside', () => {
    const r = prepareText('(Nachmittagsschicht), Termin', 100, mono, h);
    expect(r.overlong).toBe(true);
    expect(r.text).toBe(`(Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}tags${SOFT_HYPHEN}schicht), Termin`);
    expect(stripSoftHyphens(r.text)).toBe('(Nachmittagsschicht), Termin');
  });

  it('a word wider than the line without the patterns: the text stays, overlong says it waits', () => {
    expect(prepareText('Nachmittagsschicht', 100, mono)).toEqual({ text: 'Nachmittagsschicht', overlong: true });
  });

  it('below 60 px no soft hyphen in a view that cuts (R13-U2-B4: whole words, else „…“)', () => {
    expect(prepareText('Nachmittagsschicht', 59, mono, h)).toEqual({ text: 'Nachmittagsschicht', overlong: false });
    expect(prepareText('Nachmittagsschicht', 59, mono, h, 'cuts')).toEqual({ text: 'Nachmittagsschicht', overlong: false });
  });

  // r14-na (R14-L1): a card's title wraps whole at any width – without soft hyphens below 60 px the view broke the word between
  // two letters (the board's compartment frames, 50 px of title at 1180 × 820: „Steuer|erkläru|ng“)
  it('a view that wraps hyphenates below 60 px too (R14-L1), at no width nothing', () => {
    expect(hyphenFloor('wraps')).toBe(0);
    expect(hyphenFloor('cuts')).toBe(MIN_TEXT_WIDTH);
    const r = prepareText('Steuererklärung vorbereiten', 50, mono, h, 'wraps');
    expect(r.text).toBe(`Steu${SOFT_HYPHEN}er${SOFT_HYPHEN}erklä${SOFT_HYPHEN}rung vor${SOFT_HYPHEN}be${SOFT_HYPHEN}rei${SOFT_HYPHEN}ten`);
    // every line ends at a space or a soft hyphen: no break between two letters (syllables of at most 5 characters fit 50 px)
    const lines = wrapLines(r.text, 50, mono);
    expect(lines).toEqual([`Steu${HYPHEN_GLYPH}`, `er${HYPHEN_GLYPH}`, `erklä${HYPHEN_GLYPH}`, 'rung', `vorbe${HYPHEN_GLYPH}`, 'reiten']);
    for (const w of [0, -1, Number.NaN]) expect(prepareText('Steuererklärung', w, mono, h, 'wraps')).toEqual({ text: 'Steuererklärung', overlong: false });
  });

  // R14-L1: the parts of three characters (SI-E4) – „suchen“ has none, „abstim‐“ and „Donau‐“ are too wide for 50 px with their
  // hyphen – would break between two letters; a view that wraps takes the patterns' parts of two there, a view that cuts never
  it('a view that wraps falls back to parts of two characters only where the parts of three do not fit (NARROW_PART_CHARS)', () => {
    expect(NARROW_PART_CHARS).toBe(2);
    // 6 characters a line (48 px): „suchen“ fits as it is, nothing changes
    expect(prepareText('suchen', 48, mono, h, 'wraps').text).toBe('suchen');
    // 5 characters (40 px): „suchen“ has no part of three – „su-chen“
    expect(prepareText('suchen', 40, mono, h, 'wraps').text).toBe(`su${SOFT_HYPHEN}chen`);
    expect(prepareText('suchen', 40, mono, h, 'cuts').text).toBe('suchen');
    // „abstim‐“ (7 characters with the hyphen) does not fit 6 characters a line: „ab-stim-men“
    expect(prepareText('abstimmen,', 48, mono, h, 'wraps').text).toBe(`ab${SOFT_HYPHEN}stim${SOFT_HYPHEN}men,`);
    // with room for the parts of three the rule of SI-E4 stays: „Nach-mit-tags-schicht“, no „Na-…“
    expect(prepareText('Nachmittagsschicht', 60, mono, h, 'wraps').text).toBe(`Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}tags${SOFT_HYPHEN}schicht`);
    for (const line of wrapLines(prepareText('abstimmen,', 48, mono, h, 'wraps').text, 48, mono)) expect(mono(line), line).toBeLessThanOrEqual(48);
  });

  it('a syllable wider than the line still gets its soft hyphens; the wrap keeps every line inside the width (R14-L1)', () => {
    // 3 characters a line: „Nach“ alone does not fit (the only case where a word may break between two letters)
    const r = prepareText('Nachmittag', 24, mono, h, 'wraps');
    expect(stripSoftHyphens(r.text)).toBe('Nachmittag');
    expect(r.text).toContain(`mit${SOFT_HYPHEN}tag`);
    for (const line of wrapLines(r.text, 24, mono)) expect(mono(line), line).toBeLessThanOrEqual(24);
  });

  it('hyphenates the pieces of a dashed word separately (App-Nachmittagsschicht)', () => {
    expect(prepareText('App-Nachmittagsschicht', 100, mono, h).text).toBe(`App-Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}tags${SOFT_HYPHEN}schicht`);
  });

  it('never hyphenates codes or words with a capital inside, even when too wide', () => {
    expect(prepareText('Projektnummer2026XY HausVerwaltungsamt', 60, mono, h)).toEqual({ text: 'Projektnummer2026XY HausVerwaltungsamt', overlong: false });
  });
});

describe('textWrap with soft hyphens', () => {
  const h = createWordHyphenator(syllables);

  it('a soft hyphen is a break point; the line ending there draws the hyphen glyph, the others none', () => {
    const text = hyphenateWord('Nachmittagsschicht', syllables);
    expect(wordPieces(text)).toEqual([`Nach${SOFT_HYPHEN}`, `mit${SOFT_HYPHEN}`, `tags${SOFT_HYPHEN}`, 'schicht']);
    // 80 px: „Nachmit‐“ = 7 × 8 + 6 = 62, „Nachmittags‐“ = 94 > 80; „tagsschicht“ = 88 > 80
    expect(wrapLines(text, 80, mono)).toEqual([`Nachmit${HYPHEN_GLYPH}`, `tags${HYPHEN_GLYPH}`, 'schicht']);
  });

  it('the hyphen counts only at the end of a line (a line that just fits with the hyphen breaks there)', () => {
    const text = `Abend${SOFT_HYPHEN}essen`;
    // „Abend‐“ = 46: at 46 px the first line ends there; at 80 px the word stands whole (80), no hyphen
    expect(wrapLines(text, 46, mono)).toEqual([`Abend${HYPHEN_GLYPH}`, 'essen']);
    expect(wrapLines(text, 80, mono)).toEqual(['Abendessen']);
  });

  it('a prepared title wraps without a break between other letters', () => {
    const shown = prepareText('Termin Nachmittagsschicht vorbereiten', 100, mono, h).text;
    // „vorbereiten“ (88 px) fits and stays whole; „Termin Nach‐“ = 94 ≤ 100, „mittagsschicht“ = 112 > 100
    expect(wrapLines(shown, 100, mono)).toEqual([`Termin Nach${HYPHEN_GLYPH}`, `mittags${HYPHEN_GLYPH}`, 'schicht', 'vorbereiten']);
  });

  it('drawnLine: inner soft hyphens vanish, one at the end becomes the hyphen glyph', () => {
    expect(drawnLine(`Nach${SOFT_HYPHEN}mit${SOFT_HYPHEN}`)).toBe(`Nachmit${HYPHEN_GLYPH}`);
    expect(drawnLine('Termin')).toBe('Termin');
  });

  it('a text without soft hyphens wraps exactly as before (line count)', () => {
    expect(wrapLineCount('Termin beim Zahnarzt am Montag', 100, mono)).toBe(3);
  });
});

describe('hyphenationKeepsText (R13-SI1-B2: a block cut with „…“ hyphenates where it shows no fewer characters)', () => {
  const S = SOFT_HYPHEN;

  it('a text that fits its lines hyphenated keeps it', () => {
    // „Nachmit‐ / tags‐ / schicht“ in 3 lines at 80 px
    expect(hyphenationKeepsText('Nachmittagsschicht', `Nach${S}mit${S}tags${S}schicht`, 80, 3, mono)).toBe(true);
  });

  it('cut with „…“: as many characters shown hyphenated as plain → hyphenated (the long all-day title beside the panel)', () => {
    const plain = 'Anrufen bei der Hausverwaltung wegen der Heizung';
    const hyphenated = `Anrufen bei der Haus${S}ver${S}wal${S}tung wegen der Heizung`;
    // 64 px = 8 characters: plain „Anrufen / bei der / Hausverw / altung / wegen“, hyphenated „… / Hausver‐ / waltung / wegen“
    expect(wrapLines(plain, 64, mono).slice(0, 5)).toEqual(['Anrufen', 'bei der', 'Hausverw', 'altung', 'wegen']);
    expect(wrapLines(hyphenated, 64, mono).slice(0, 5)).toEqual(['Anrufen', 'bei der', `Hausver${HYPHEN_GLYPH}`, 'waltung', 'wegen']);
    expect(hyphenationKeepsText(plain, hyphenated, 64, 5, mono)).toBe(true);
  });

  // Überholt durch R14-KA1-B11 (Sammelrunde Los 1.0.2-B, Robin N222 „brutale Schlitzer“): before, plain won here with more
  // characters – its lines tore the word between two letters („Donaudam / pfschiff“)
  it('cut with „…“: plain tears a word between its shown lines, the syllables do not → hyphenated even with fewer characters', () => {
    // 2 lines at 64 px: plain „Donaudam / pfschiff“ (16 characters), hyphenated „Donau‐ / dampf‐“ (10)
    expect(hyphenationKeepsText('Donaudampfschifffahrt', `Donau${S}dampf${S}schiff${S}fahrt`, 64, 2, mono)).toBe(true);
  });

  it('cut with „…“: syllable breaks pack the shown lines emptier and plain tears no word there → plain (SI-E2)', () => {
    // 2 lines at 64 px: plain „Termin / Donaudam…“ (the overlong word starts on the last shown line, its tear is not seen),
    // hyphenated „Termin / Donau‐“ – plain shows more and tears nothing between its shown lines
    expect(hyphenationKeepsText('Termin Donaudampfschifffahrt', `Termin Donau${S}dampf${S}schiff${S}fahrt`, 64, 2, mono)).toBe(false);
  });
});

describe('breaksInsideWord (R14-KA1-B11)', () => {
  const S = SOFT_HYPHEN;
  it('a tear between two letters between shown lines counts; at a space, a dash or a soft hyphen none', () => {
    // 64 px = 8 characters: „Donaudam / pfschiff / fahrt“
    expect(breaksInsideWord('Donaudampfschifffahrt', 64, mono, 2)).toBe(true);
    expect(breaksInsideWord(`Donau${S}dampf${S}schiff${S}fahrt`, 64, mono, 3)).toBe(false);
    expect(breaksInsideWord('Termin mit Anna', 64, mono, 3)).toBe(false);
    expect(breaksInsideWord('App-Konzept fertig', 64, mono, 3)).toBe(false);
  });

  it('the end of the last shown line is not looked at (the view cuts there with „…“)', () => {
    expect(breaksInsideWord('Donaudampfschifffahrt', 64, mono, 1)).toBe(false);
    expect(breaksInsideWord('Termin Donaudampfschifffahrt', 64, mono, 2)).toBe(false);
    expect(breaksInsideWord('Termin Donaudampfschifffahrt', 64, mono, 3)).toBe(true);
  });

  it('a syllable wider than the line tears in the hyphenated text too', () => {
    // „Donaudampf“ (10 characters) as one syllable at 8 characters a line
    expect(breaksInsideWord(`Donaudampf${S}schiff`, 64, mono, 3)).toBe(true);
  });
});

// r14-ka1 (requirement 6, Woche am Handy: about 49 px a day): a narrow day's block breaks its title only at words and syllables
// Sammelrunde Los 1.0.2-C (R14-SCHLUSS-B-P1): a cut title whose last shown line ends at a syllable ends with „…“ alone, no „-…“
describe('cutAtSyllableEnd (R14-SCHLUSS-B-P1)', () => {
  const S = SOFT_HYPHEN;
  const donau = `Donau${S}dampf${S}schiff${S}fahrts${S}elek${S}tri${S}zi${S}täten`;
  it('the last shown line at a soft hyphen: its hyphen gone, „…“ in its place; the lines before it as wrapped', () => {
    // 56 px: „Donau‐“ (46), „dampf‐“ (46), „schiff‐“ (54) – three lines shown, then „schiff…“ (56) fits
    const cut = cutAtSyllableEnd(donau, 56, 3, mono);
    expect(cut).toBe(`Donau${S}dampf${S}schiff…`);
    expect(wrapLines(cut, 56, mono)).toEqual([`Donau${HYPHEN_GLYPH}`, `dampf${HYPHEN_GLYPH}`, 'schiff…']);
    for (const line of wrapLines(cut, 56, mono)) expect(line.endsWith(`${HYPHEN_GLYPH}…`)).toBe(false);
  });
  it('where „…“ is wider than the hyphen it took the place of, characters go until it fits', () => {
    // 54 px: „schiff‐“ fits (54), „schiff…“ (56) does not – „schif…“ (48)
    const cut = cutAtSyllableEnd(donau, 54, 3, mono);
    expect(cut).toBe(`Donau${S}dampf${S}schif…`);
    expect(wrapLines(cut, 54, mono)).toEqual([`Donau${HYPHEN_GLYPH}`, `dampf${HYPHEN_GLYPH}`, 'schif…']);
  });
  it('a title that fits its lines, one without soft hyphens, or a last line ending at a space stays as it is', () => {
    expect(cutAtSyllableEnd(donau, 56, 8, mono)).toBe(donau);
    expect(cutAtSyllableEnd('Kaffee trinken gehen', 56, 1, mono)).toBe('Kaffee trinken gehen');
    const spaced = `Kaffee Donau${S}dampf`;
    expect(cutAtSyllableEnd(spaced, 56, 1, mono)).toBe(spaced);
    // a second paragraph: the line feed counts as a space between the lines
    expect(cutAtSyllableEnd(`Kaffee\n${donau}`, 56, 3, mono)).toBe(`Kaffee\nDonau${S}dampf…`);
  });
});

describe('syllableLines (r14-ka1, requirement 6)', () => {
  const at = (text: string, width: number) => syllableLines(prepareText(text, width, mono, createWordHyphenator(syllables), 'wraps').text, width, mono);
  it('breaks at syllables with the hyphen, never between two letters without one', () => {
    // 4 characters and the hyphen a line (38 px): „Rech‐ / nun‐ / gen“
    expect(at('Rechnungen', 38)).toEqual([`Rech${HYPHEN_GLYPH}`, `nun${HYPHEN_GLYPH}`, 'gen']);
    expect(at('Wäsche waschen', 32)).toEqual([`Wä${HYPHEN_GLYPH}`, 'sche', `wa${HYPHEN_GLYPH}`, 'schen']);
    for (const line of at('Morgenroutine: Dehnen', 30)) expect(line.includes(SOFT_HYPHEN)).toBe(false);
  });
  it('a syllable wider than the line starts a line of its own, never „schi / ff“ (the view cuts it with „…“)', () => {
    const lines = at('Dampfschiff', 32);
    expect(lines.every((l) => l.length > 1)).toBe(true);
    expect(lines.some((l) => l.length < 3)).toBe(false);
  });
  // Nachbesserung R14-KA1-G2 (Robin N222 „brutale Schlitzer“): „W… / nu…“ – the rest of a cut word read as a second fragment
  it('a cut syllable takes the rest of its word, the next line begins with the next word', () => {
    // „Woh‐“ (30 px) does not fit 28: the line holds „Wohnung“ (the view: „Wo…“), the next one „Bad“ – never „nung“
    expect(at('Wohnung Bad', 28)).toEqual(['Wohnung', 'Bad']);
    // a single word: one cut line, no fragment of its rest („Za… / arzt“ before)
    expect(at('Zahnarzt', 28)).toEqual(['Zahnarzt']);
    // up to a dash only: what follows a dash is a word of its own („Team-“ | „Runde“)
    expect(at('Team-Runde', 36)).toEqual(['Team-', 'Runde']);
    expect(at('Team-Besprechung', 40)).toEqual(['Team-', `Be${HYPHEN_GLYPH}`, `spre${HYPHEN_GLYPH}`, 'chung']);
    // where the syllable fits, nothing changes: „Woh‐ / nung / Bad“
    expect(at('Wohnung Bad', 30)).toEqual([`Woh${HYPHEN_GLYPH}`, 'nung', 'Bad']);
    // the same input, the same lines
    expect(at('Wohnung Bad', 28)).toEqual(at('Wohnung Bad', 28));
  });
  // Nachbesserung R14-KA1-G2: „Rad- / to…“ – the last row's „…“ took the room of its own letters
  it('the shown rows: a last row says that more follows with its hyphen, else with „…“ only where that has room', () => {
    const ell = (s: string) => Array.from(s).reduce((n, c) => n + (c === '…' ? 8 : c === HYPHEN_GLYPH ? 6 : 8), 0);
    // nothing follows: the rows as they are
    expect(syllableRowsShown(['Kino'], 2, 32, ell)).toEqual(['Kino']);
    // „Rad‐ / tour“ and more words: „tour…“ (40 px) has no room in 32 – drawn whole, never „to…“
    expect(syllableRowsShown([`Rad${HYPHEN_GLYPH}`, 'tour', 'vorher'], 2, 32, ell)).toEqual([`Rad${HYPHEN_GLYPH}`, 'tour']);
    // with room: „Kino zwei…“ says that more follows
    expect(syllableRowsShown(['Kino', 'zwei', 'Anlauf'], 2, 40, ell)).toEqual(['Kino', 'zwei…']);
    // a row that ends at a syllable or a dash keeps that end
    expect(syllableRowsShown(['Au', `gen${HYPHEN_GLYPH}`, 'arzt'], 2, 40, ell)).toEqual(['Au', `gen${HYPHEN_GLYPH}`]);
    expect(syllableRowsShown(['Team-', 'Runde'], 1, 48, ell)).toEqual(['Team-']);
    // a row wider than its line stays (the view cuts it with „…“)
    expect(syllableRowsShown(['Wohnung', 'Bad'], 1, 28, ell)).toEqual(['Wohnung']);
  });
  it('words that fit stay whole', () => {
    expect(at('Zahnarzt 13', 200)).toEqual(['Zahnarzt 13']);
  });
  it('r14-kt: „/“ ends a word – its parts stand in rows of their own', () => {
    expect(at('Haus/Garten', 60)).toEqual(['Haus/', 'Garten']);
    expect(wordBoundaryLines('Haus/Garten', 60, mono)).toEqual(['Haus/', 'Garten']);
  });
});

// r14-kt (KE2, KE11; R14-NA-B3, R14-AL2-B8): „/“ before a letter is a break point of every text; „.“ before a letter one of a piece
// that does not fit its line alone; numbers and endings shorter than five characters never break
describe('„/“ and „.“ as break points (r14-kt)', () => {
  const h = createWordHyphenator(syllables);
  /** 8 px a character; break marks and soft hyphens have no width. */
  const at = (text: string, width: number) => wrapLines(prepareText(text, width, mono, h, 'wraps').text, width, mono);

  // „/“: in every text, whether or not the word fits
  const slashes: [string, number, string[]][] = [
    ['Interessen/Projekte', 100, ['Interessen/', 'Projekte']],
    ['Interessen/Projekte', 160, ['Interessen/Projekte']],
    ['heute Haus/Garten', 88, ['heute Haus/', 'Garten']],
    ['1/2 Liter und 24/7 Dienst', 64, ['1/2', 'Liter', 'und 24/7', 'Dienst']],
    ['A / B', 24, ['A /', 'B']],
    ['Haus/', 40, ['Haus/']],
    ['und/oder/auch', 64, ['und/', 'oder/', 'auch']],
    ['https://example.org/pfad', 100, ['https://', 'example.org/', 'pfad']],
    ['Besprechung Vormittag/Nachmittag', 90, ['Besprechung', 'Vormittag/', 'Nachmittag']],
  ];
  for (const [text, width, lines] of slashes) {
    it(`„${text}“ in ${width} px: ${lines.join(' | ')}`, () => {
      expect(at(text, width)).toEqual(lines);
      expect(wrapLineCount(prepareText(text, width, mono, h, 'wraps').text, width, mono)).toBe(lines.length);
    });
  }

  // „.“: only in a piece that does not fit its line alone
  const dots: [string, number, string[]][] = [
    ['www.beispielstadt.de', 130, ['www.', 'beispielstadt.de']],
    ['www.beispielstadt.de', 160, ['www.beispielstadt.de']],
    ['nachname.vorname@beispiel.de', 130, ['nachname.', 'vorname@beispiel', '.de']],
    ['Bericht.Entwurf.pdf', 96, ['Bericht.', 'Entwurf.pdf']],
    ['Rechnung.pdf', 80, ['Rechnung.p', 'df']],
    ['Termin am 3.12. um 10.30', 48, ['Termin', 'am', '3.12.', 'um', '10.30']],
    ['Notizen.pages', 64, ['Notizen.', 'pages']],
    ['seite.index.html#oben', 100, ['seite.', 'index.html#o', 'ben']],
  ];
  for (const [text, width, lines] of dots) {
    it(`„${text}“ in ${width} px: ${lines.join(' | ')}`, () => expect(at(text, width)).toEqual(lines));
  }

  it('dotBreaks: before a letter, not before a number, a short ending or „z.B.“', () => {
    expect(dotBreaks('www.beispiel.de')).toEqual([4]);
    expect(dotBreaks('Rechnung.pdf')).toEqual([]);
    expect(dotBreaks('Seite.pages')).toEqual([6]);
    expect(dotBreaks('example.com/pfad')).toEqual([]);
    expect(dotBreaks('3.12.')).toEqual([]);
    expect(dotBreaks('10.30')).toEqual([]);
    expect(dotBreaks('z.B.')).toEqual([]);
    expect(dotBreaks('Ende.')).toEqual([]);
    expect(dotBreaks('com.au.example')).toEqual([4, 7]);
  });

  it('a word that fits its line alone gets no break mark; the marked text is the text', () => {
    expect(prepareText('www.beispielstadt.de', 160, mono, h, 'wraps')).toEqual({ text: 'www.beispielstadt.de', overlong: false });
    const r = prepareText('Siehe www.beispielstadt.de/antrag', 130, mono, h, 'wraps');
    expect(r.text).toBe(`Siehe www.${BREAK_MARK}beispielstadt.de/antrag`);
    expect(stripSoftHyphens(r.text)).toBe('Siehe www.beispielstadt.de/antrag');
  });

  it('words parted by „/“ get their syllables part by part, an address never does', () => {
    expect(stripSoftHyphens(prepareText('Vormittagsschicht/Nachmittagsschicht', 100, mono, h, 'wraps').text)).toBe('Vormittagsschicht/Nachmittagsschicht');
    expect(prepareText('Vormittagsschicht/Nachmittagsschicht', 100, mono, h, 'wraps').text).toContain(`Nach${SOFT_HYPHEN}mit`);
    expect(prepareText('https://beispiel.de/nachmittagsschicht', 100, mono, h, 'wraps').text).not.toContain(SOFT_HYPHEN);
    // SI-E4: a part that fits stays whole
    expect(prepareText('Haus/Nachmittagsschicht', 100, mono, h, 'wraps').text.startsWith('Haus/Nach')).toBe(true);
  });

  // R14-KT-B1: what stands beside the „/“ (a dash, a bracket, a digit) takes no syllables from the long word
  it('a part beside „-“, „)“ or a digit keeps its syllables; addresses and paths get none', () => {
    const marked = (text: string, width = 100) => prepareText(text, width, mono, h, 'cuts').text.split(SOFT_HYPHEN).join('|');
    expect(at('Vor-/Nachmittagsbetreuung', 100)).toEqual([`Vor-/Nach${HYPHEN_GLYPH}`, `mittagsbe${HYPHEN_GLYPH}`, 'treuung']);
    for (const text of ['Vor-/Nachmittagsbetreuung', 'Büro (EG)/Besprechungsunterlagen', '3a/Elternsprechtagstermine', 'Haus&Hof/Nachmittagsbetreuung', 'z.B./Nachmittagsbetreuung', 'Dr.Huber/Elternsprechtagstermine', 'Mo.vorm./Nachmittagsbetreuung', '1.2/Nachmittagsbetreuung', 'Arbeit (@Büro)/Besprechungsunterlagen', '@home/Nachmittagsbetreuung', 'Kinder@Hort/Nachmittagsbetreuung']) {
      expect(marked(text), text).toContain('|');
      expect(stripSoftHyphens(prepareText(text, 100, mono, h, 'cuts').text), text).toBe(text);
    }
    for (const text of ['https://beispiel.de/nachmittagsschicht', 'https://beispiel.de/langer-weg/nachmittagsschicht', 'www.beispiel.de/nachmittagsschicht', 'beispiel.de/nachmittagsschicht', '(shop24.de/nachmittagsschicht)', 'name@beispiel.de/nachmittagsschicht', 'Unterlagen/Nachmittagsschicht/Seite.pdf']) {
      expect(marked(text), text).not.toContain('|');
    }
  });

  // R14-KT-B8: a short form before a small word stays an address – it is hardly told from „beispiel.de/…“ (a known limit)
  it('R14-KT-B8: „kath.religion/…“ counts as an address, „(@Büro)/…“ does not', () => {
    const marked = (text: string) => prepareText(text, 100, mono, h, 'cuts').text.includes(SOFT_HYPHEN);
    expect(marked('Arbeit (@Büro)/Besprechungsunterlagen')).toBe(true);
    expect(marked('kath.religion/Nachmittagsbetreuung')).toBe(false);
  });

  // the calendar's bar until r14-kt: each part of a name between its „/“ prepared as a word of its own
  it('R14-KT-B1: a column’s name is drawn letter for letter as in the bar before', () => {
    const names = ['Interessen/Projekte', 'Familie/Nachmittagsbetreuung', 'Vor-/Nachmittagsbetreuung', 'Büro (EG)/Besprechungsunterlagen', 'Klasse 3a/Elternsprechtagstermine', 'Klasse3a/Nachmittagsbetreuung', 'Haus&Hof/Nachmittagsbetreuung', 'Arbeit/Weiterbildungsveranstaltungen', 'Schule/Elternsprechtag-Vorbereitungen', 'Kinder/Nachmittagsbetreuung(neu)', 'A / B', '24/7 Rufbereitschaftsdienste', 'Nachmittagsbetreuung/Haus/', 'und/oder/Wochenendeinkaufsplanung', 'Verein, Nachbarschaft und Garten Nord'];
    for (const name of names) {
      for (const width of [60, 76, 88, 109, 130, 190]) {
        const before = prepareText(markSlashes(name, '\n'), width, mono, h, 'cuts').text.split('\n').join(BREAK_MARK);
        expect(markSlashes(prepareText(name, width, mono, h, 'cuts').text), `${name} in ${width} px`).toBe(before);
      }
    }
  });

  it('markSlashes: the mark after each „/“ a letter follows – the rule of the calendar’s bar, unchanged', () => {
    expect(markSlashes('Interessen/Projekte', '|')).toBe('Interessen/|Projekte');
    expect(markSlashes('A / B 24/7 Haus/ 1/2', '|')).toBe('A / B 24/7 Haus/ 1/2');
    expect(markSlashes('kein Strich')).toBe('kein Strich');
  });

  it('markDashes (Android, NATIV-4): also after a dash inside a word', () => {
    expect(markDashes('App-Konzept')).toBe(`App-${BREAK_MARK}Konzept`);
    expect(markDashes('12:30–13:30 Haus/Garten')).toBe(`12:30–${BREAK_MARK}13:30 Haus/${BREAK_MARK}Garten`);
    expect(markDashes('-5 Grad, Ende- und –')).toBe('-5 Grad, Ende- und –');
  });

  it('a field breaks neither after „/“ nor at a mark: sameWrap says where the drawn title lies over it', () => {
    expect(sameWrap('Interessen/Projekte', 'Interessen/Projekte', 160, mono)).toBe(true);
    expect(sameWrap('Interessen/Projekte', 'Interessen/Projekte', 100, mono)).toBe(false);
    expect(sameWrap('Nachmittagsschicht', prepareText('Nachmittagsschicht', 100, mono, h, 'wraps').text, 100, mono)).toBe(false);
    expect(sameWrap('Termin am Montag', 'Termin am Montag', 60, mono)).toBe(true);
  });

  it('mayBreakInside: the words a view follows its width for', () => {
    for (const w of ['Nachmittag', 'Haus/Nachmittag', 'App-Nachmittag', 'www.beispiel.de', '(Nachmittag),']) expect(mayBreakInside(w), w).toBe(true);
    for (const w of ['Haus', 'Haus/Hof', 'App-Hof', '3.12.', '1/2', 'Rechn.pdf']) expect(mayBreakInside(w), w).toBe(false);
  });

  it('breaksInsideWord: a break after „/“ or „.“ is none', () => {
    const text = prepareText('www.beispielstadt.de/antrag', 140, mono, h, 'wraps').text;
    expect(wrapLines(text, 140, mono)).toEqual(['www.', 'beispielstadt.de/', 'antrag']);
    expect(breaksInsideWord(text, 140, mono, 5)).toBe(false);
    expect(breaksInsideWord('Interessen/Projekte', 100, mono, 5)).toBe(false);
  });
});
