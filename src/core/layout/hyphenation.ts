// Silbentrennung eines Titels (r13-si1; Robin N113, V468 „Eigenes Paket mit Bibliothek“; ADR 0022): only a word that does not fit
// its line on its own is broken, at its syllables, with soft hyphens (U+00AD) the wrap of core/layout/textWrap and the browser
// both break at (SI-E1); every other word stays whole, so every title without such a word keeps its height and its text. The
// syllables come from a function the caller passes (the patterns of the library `hyphen`, de-1996, loaded in src/ui/common/syllables);
// this core stays pure TypeScript and deterministic.
//
// Rules (SI-E4):
// - a word of at least MIN_WORD_LETTERS letters, only letters (no digits, „@“, „/“, „:“ …), no capital inside it („iPhone“,
//   „McKinsey“, „ABCDEF“ stay whole: names and codes the patterns would cut wrongly); leading and trailing punctuation stays
//   outside („(Nachmittagsschicht),“);
// - each part at least MIN_PART_CHARS characters (the patterns allow 2: „Ab-|endessen“ is no break we draw);
// - in a view that cuts (whole words, else „…“: the calendar's narrow blocks and chips) a line narrower than MIN_TEXT_WIDTH px gets
//   no soft hyphen at all (R13-U2-B4); a view that wraps its whole text (a card's title) hyphenates at every width (hyphenFloor,
//   r14-na R14-L1).
// U+00AD only ever stands in what is DRAWN (SI-E3): stored titles, fields, export, search, copy and assistive names keep the
// plain title – stripSoftHyphens for anything that leaves the view.
//
// r14-kt (KE2, KE11, R14-NA-B3): two more break points, without a hyphen. After „/“ before a letter every text may break
// (markSlashes; core/layout/textWrap knows it as a break point of its own, the text shell ui/common/AppText draws it). After „.“
// before a letter only a piece that does not fit its line alone may (dotBreaks, marked here with BREAK_MARK); a short ending at the
// piece's end („.pdf“, „.com“) stays with what is before it, numbers („3.12.“, „10.30“, „1/2“) have no letter there. A word with
// „/“ („Interessen/Projekte“, „Vor-/Nachmittag“) gets its syllables part by part, the parts of an address never do.

/** The soft hyphen: an invisible break point that draws a hyphen when a line ends there. */
export const SOFT_HYPHEN = '­';
/**
 * r14-kt: the break mark (zero-width space): an invisible break point without a hyphen, only in what is drawn. In the browser the
 * text shell draws it as <wbr>, so no character of it stands on the page (nothing to copy or to read out); natively it is drawn.
 */
export const BREAK_MARK = '​';
/** The glyph Chrome draws at a soft hyphen that ends a line (U+2010 where the font has it; Inter has it – probe in the r13-si1 proof). */
export const HYPHEN_GLYPH = '‐';
/** A word is hyphenated from this many letters on (SI-E4). */
export const MIN_WORD_LETTERS = 6;
/** Each part of a hyphenated word has at least this many characters (SI-E4). */
export const MIN_PART_CHARS = 3;
/**
 * r14-na (R14-L1): in a view that wraps, a word whose parts of MIN_PART_CHARS do not each fit a line with their hyphen takes the
 * patterns' parts from this many characters – „su-|chen“, „ab-|stim-|men“, „Do-|nau-“ in a 50-px title instead of „suche|n“,
 * „absti|mmen“, „Dona|u“ (a break between two letters). Where the parts of three fit (every title from about 60 px) nothing changes.
 */
export const NARROW_PART_CHARS = 2;
/** Below this text width a view that cuts gets no soft hyphen: whole words, else „…“ (SI-E4, R13-U2-B4). */
export const MIN_TEXT_WIDTH = 60;

/**
 * How a view fits a text whose word does not fit a line (r14-na, R14-L1): `wraps` – it shows the whole text on as many lines as it
 * takes (a card's title on the board, the phone and the drag ghost: never „…“); `cuts` – a narrow one shows whole words, else „…“
 * (the calendar's blocks, chips and range names, SI-E4).
 */
export type TextFit = 'wraps' | 'cuts';

/**
 * The narrowest text width that gets soft hyphens (prepareText `floor`): a view that wraps at every width – below MIN_TEXT_WIDTH it
 * broke the word between two letters instead (no „…“ there): the cards in the board's compartment frames, 50 px of title at
 * 1180 × 820, read „Steuer|erkläru|ng“ beside „Sommer-|urlaub“ in the next column (R14-L1); a view that cuts from MIN_TEXT_WIDTH.
 */
export function hyphenFloor(fit: TextFit): number {
  return fit === 'wraps' ? 0 : MIN_TEXT_WIDTH;
}

/** The word with a soft hyphen at every syllable break the patterns find (the library's hyphenator for one word). */
export type Syllables = (word: string) => string;
type MeasureText = (text: string) => number;

/** Toleranz für Rundung (wie textWrap: der Browser legt Breiten auf 1/64 px). */
const EPSILON = 0.01;
const LETTERS = /^\p{L}+$/u;
const UPPER = /\p{Lu}/u;
const ALNUM = /[\p{L}\p{N}]/u;
/** The dashes textWrap breaks after (wordPieces BREAK_AFTER without the soft hyphen). */
const DASHES = new Set(['-', '‐', '–', '—']);
/** A piece: leading punctuation, the word, trailing punctuation. */
const PIECE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su;

/** The text without soft hyphens and break marks – what leaves the view (SI-E3). */
export function stripSoftHyphens(text: string): string {
  const plain = text.includes(SOFT_HYPHEN) ? text.split(SOFT_HYPHEN).join('') : text;
  return plain.includes(BREAK_MARK) ? plain.split(BREAK_MARK).join('') : plain;
}

/** `text` with `mark` after each „/“ a letter follows (KE11; first for the calendar's bar, R14-AL2-B8): there every text may break. */
export function markSlashes(text: string, mark: string = BREAK_MARK): string {
  return text.includes('/') ? text.replace(/\/(?=\p{L})/gu, `/${mark}`) : text;
}

/**
 * r14-kt, Android: `text` with break marks after „/“ (markSlashes) and after a dash inside a word („App-|Konzept“). Android's line
 * breaker leaves every dash to its automatic hyphenation and breaks a word that does not fit between any two letters instead
 * („App-Konze / pt“, NATIV-4); iOS and the browser break after the dash by themselves.
 */
export function markDashes(text: string): string {
  return markSlashes(text).replace(/(\S)([-‐–—])(?=[\p{L}\p{N}])/gu, `$1$2${BREAK_MARK}`);
}

/** A file ending or the last part of a host shorter than this stays with what is before it („Rechnung.pdf“, „example.com“). */
export const MIN_ENDING_CHARS = 5;

/** The break points after „.“ in a piece without spaces (indices into its string): before a letter, not before a short ending. */
export function dotBreaks(piece: string): number[] {
  const out: number[] = [];
  for (const m of piece.matchAll(/\.(?=\p{L})/gu)) {
    const at = m.index + 1;
    const rest = piece.slice(at);
    const run = /^[\p{L}\p{N}]+/u.exec(rest)?.[0] ?? '';
    const last = !/^\.\p{L}/u.test(rest.slice(run.length));
    if (last && Array.from(run).length < MIN_ENDING_CHARS) continue;
    out.push(at);
  }
  return out;
}

/** The piece with a break mark at each of its dotBreaks. */
function markDots(piece: string): string {
  const points = dotBreaks(piece);
  if (points.length === 0) return piece;
  let out = '';
  let from = 0;
  for (const p of points) {
    out += piece.slice(from, p) + BREAK_MARK;
    from = p;
  }
  return out + piece.slice(from);
}

/** May this word be hyphenated at all (SI-E4)? Letters only, at least MIN_WORD_LETTERS of them, no capital after the first. */
export function canHyphenateWord(word: string): boolean {
  const chars = Array.from(word);
  if (chars.length < MIN_WORD_LETTERS || !LETTERS.test(word)) return false;
  return !chars.slice(1).some((c) => UPPER.test(c));
}

/**
 * The break points of a word (indices into its UTF-16 string, a soft hyphen goes before the index) by the patterns, kept to the
 * rules of SI-E4 – none for a word that may not be hyphenated. `minPart`: the least characters of a part (MIN_PART_CHARS; a view
 * that wraps falls back to NARROW_PART_CHARS where those parts do not fit, prepareText).
 */
export function breakPoints(word: string, syllables: Syllables, minPart: number = MIN_PART_CHARS): number[] {
  if (!canHyphenateWord(word)) return [];
  const marked = syllables(word);
  const points: number[] = [];
  let at = 0;
  for (const ch of marked) {
    if (ch === SOFT_HYPHEN) points.push(at);
    else at += ch.length;
  }
  // a word whose letters the hyphenator changed is not ours to mark (defensive: the patterns only insert)
  if (at !== word.length) return [];
  const length = Array.from(word).length;
  const least = Math.max(NARROW_PART_CHARS, minPart);
  return points.filter((p) => {
    const before = Array.from(word.slice(0, p)).length;
    return before >= least && length - before >= least;
  });
}

/** The word with soft hyphens at its break points (SI-E4; `minPart` as breakPoints). */
export function hyphenateWord(word: string, syllables: Syllables, minPart: number = MIN_PART_CHARS): string {
  const points = breakPoints(word, syllables, minPart);
  if (points.length === 0) return word;
  let out = '';
  let from = 0;
  for (const p of points) {
    out += word.slice(from, p) + SOFT_HYPHEN;
    from = p;
  }
  return out + word.slice(from);
}

/** A word hyphenator: the word with soft hyphens, parts of at least `minPart` characters (default MIN_PART_CHARS). */
export type WordHyphenator = (word: string, minPart?: number) => string;

/** A hyphenator with a cache per word and part length (the patterns are the expensive part; titles repeat their words). */
export function createWordHyphenator(syllables: Syllables, limit = 4000): WordHyphenator {
  const cache = new Map<string, string>();
  return (word, minPart = MIN_PART_CHARS) => {
    const key = minPart === MIN_PART_CHARS ? word : `${minPart}|${word}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const value = hyphenateWord(word, syllables, minPart);
    cache.set(key, value);
    if (cache.size > limit) cache.delete(cache.keys().next().value as string);
    return value;
  };
}

/** Does every part of a marked piece fit a line of `width` – each but the last with the hyphen drawn at its end (as textWrap)? */
function partsFit(marked: string, width: number, measure: MeasureText): boolean {
  const parts = marked.split(SOFT_HYPHEN);
  for (let i = 0; i < parts.length; i++) {
    if (measure(i < parts.length - 1 ? parts[i] + HYPHEN_GLYPH : parts[i]) > width + EPSILON) return false;
  }
  return true;
}

/** Pieces of a word between its dashes (the break points textWrap has without soft hyphens: „App-|Konzept“). */
function dashPieces(token: string): string[] {
  const pieces: string[] = [];
  let cur = '';
  const chars = Array.from(token);
  for (let i = 0; i < chars.length; i++) {
    cur += chars[i];
    const next = chars[i + 1];
    if (DASHES.has(chars[i]) && next !== undefined && ALNUM.test(next) && cur.length > 1) {
      pieces.push(cur);
      cur = '';
    }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

/**
 * An address or a file's path („https://…“, „name@…“, „www.…“, „example.org/…“, „Ordner/Seite.pdf“): the parts between its „/“ get no
 * syllables. A dot counts where at least two small letters follow that no dot of their own ends: „z.B./…“, „Dr.Huber/…“ and
 * „Mo.vorm./Di.nachm.“ are words. Every other word with „/“ is broken part by part, whatever signs stand in it
 * („Vor-/Nachmittagsbetreuung“, „Büro (EG)/Unterlagen“, „3a/Elternabend“ – as the calendar's bar always did, R14-KT-B1).
 * R14-KT-B8: an „@“ counts only as a mail's („name@wort.endung“) – „Arbeit (@Büro)/…“, „@home/…“ and „Kinder@Hort/…“ are words. A
 * short form before a small word („kath.religion/…“, „abt.einkauf/…“) still counts as an address: it is hardly told from
 * „beispiel.de/…“.
 */
const ADDRESS = /:\/\/|[\p{L}\p{N}]@[\p{L}\p{N}-]+\.\p{L}|^\P{L}*[wW]{3}\.|\p{L}\p{N}*\.\p{Ll}{2,}(?![\p{L}\p{N}]|\.(?!\p{L}))/u;

/** The parts of a piece between its „/“ before a letter, each with the „/“ that ends it. */
const slashParts = (piece: string): string[] => markSlashes(piece, '\n').split('\n');

/** Could this word get soft hyphens or break marks at some width (SI-E4, r14-kt)? Only a view that draws such a word follows its width. */
export function mayBreakInside(word: string): boolean {
  if (dotBreaks(word).length > 0) return true;
  return dashPieces(word).some((piece) =>
    slashParts(piece).some((part) => canHyphenateWord(PIECE.exec(part)?.[2] ?? '')),
  );
}

export interface PreparedText {
  /**
   * The text to draw: the words that do not fit their line alone with soft hyphens (r14-kt: an address with break marks after its
   * dots); else `text` itself (the same string).
   */
  text: string;
  /** A word that may be hyphenated did not fit its line alone (true also without `hyphenate`: then it is not broken yet). */
  overlong: boolean;
}

/**
 * The text as it is drawn at `width` px (SI-E1): each word (between spaces, line feeds and dashes) that does not fit a line on its
 * own and may be hyphenated (SI-E4) gets its soft hyphens; all other words stay as they are. `fit` – how the view fits it
 * (default `cuts`): below its floor (hyphenFloor) and at no width nothing changes; a view that wraps falls back to parts of
 * NARROW_PART_CHARS for a word whose parts of MIN_PART_CHARS do not each fit the line with their hyphen (r14-na, R14-L1).
 * `measure` is the same measuring function the wrap uses (the font of the view); `hyphenate` is a word hyphenator
 * (createWordHyphenator) or undefined while the patterns are not loaded – then the text stays and `overlong` says whether the
 * patterns would change it.
 */
export function prepareText(text: string, width: number, measure: MeasureText, hyphenate?: WordHyphenator, fit: TextFit = 'cuts'): PreparedText {
  if (!(width > 0 && width >= hyphenFloor(fit)) || text.includes(SOFT_HYPHEN) || text.includes(BREAK_MARK)) return { text, overlong: false };
  let overlong = false;
  let changed = false;
  const out = text.split(/(\s+)/).map((token) => {
    if (token === '' || /^\s/.test(token)) return token;
    const address = token.includes('/') && ADDRESS.test(token);
    return dashPieces(token)
      .flatMap((piece) => {
        // r14-kt (KE11): the parts between „/“ are measured alone, as the wrap breaks them; only words are hyphenated, no address
        const words = !address || !piece.includes('/');
        return slashParts(piece).map((part) => ({ part, words }));
      })
      .map(({ part: piece, words }) => {
        const m = PIECE.exec(piece);
        const word = m ? m[2] : '';
        const hyphenates = !!m && words && canHyphenateWord(word);
        // r14-kt: a piece that does not fit its line alone may break after its dots
        const dotted = hyphenates ? piece : markDots(piece);
        if ((!hyphenates && dotted === piece) || measure(piece) <= width + EPSILON) return piece;
        if (!hyphenates) {
          changed = true;
          return dotted;
        }
        overlong = true;
        if (!hyphenate) return piece;
        let marked = hyphenate(word);
        // r14-na (R14-L1): a part of three characters too wide for the line with its hyphen would break between two letters –
        // in a view that wraps the parts of two characters instead, where the patterns have them
        if (fit === 'wraps' && !partsFit(m[1] + marked + m[3], width, measure)) marked = hyphenate(word, NARROW_PART_CHARS);
        if (marked === word) return piece;
        changed = true;
        return m[1] + marked + m[3];
      })
      .join('');
  });
  return { text: changed ? out.join('') : text, overlong };
}
