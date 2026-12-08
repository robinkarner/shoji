// The title while it is typed (r13-k1, Robin N093: „bitte eifnach die box nach unten wachsen lassen“, K-E1): one rule for what a
// title field takes – a pasted line break becomes a space (the words stay apart), at most TITLE_MAX_CHARS characters (code
// points, like validateItem) – and for what the board lays out while a card's title is typed: the draft, cleaned as the save
// cleans it, so the card is as tall while typing as afterwards at rest. The board lays out anew only when the draft's line count
// changes, never per character (nextDraftCount keeps the same object while the count stays). Pure functions; the line count
// itself comes from the caller (measureText: the browser's wrap with the loaded face).
// R13-K1-B1 (Nachbesserung): a pasted run of line breaks with the white space around it is ONE space („Einkauf\n\nMilch“ →
// „Einkauf Milch“; before, the field showed two spaces the layout did not count and the card scrolled again), and the layout never
// counts fewer lines than the field shows (typed double spaces widen a line until the save collapses them).

import { TITLE_MAX_CHARS } from '../domain/limits';

/** Collapses white space as the save does (a field counts as changed only when the saved title changes). */
export function normalizeTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** A line break: CR, LF (CR LF is two in one run) and the Unicode line and paragraph separators. */
const LINE_BREAK = /[\r\n\u{2028}\u{2029}]/u;
/** White space other than the plain space (a tab, a no-break space). */
const OTHER_SPACE = /[^\S ]/gu;

/**
 * Titles have no breaks: a run of white space that holds a line break becomes one space – the blank lines of a pasted list and the
 * spaces around them too (R13-K1-B1); any other white space character (a tab) becomes a space, as the save reads it (a tab drew
 * wide in the field, the layout measures a space). Spaces typed side by side stay as typed until the save. Linear: each run is
 * matched once.
 */
export function lineBreaksToSpaces(raw: string): string {
  return raw.replace(/\s+/gu, (run) => (run === ' ' ? run : LINE_BREAK.test(run) ? ' ' : run.replace(OTHER_SPACE, ' ')));
}

/**
 * What a title field takes from its input: line breaks as spaces (before, the board's and the pinboard's field removed them and
 * the words stuck together), at most `max` characters – a longer paste is cut, an emoji counts one (code points).
 */
export function titleInput(raw: string, max: number = TITLE_MAX_CHARS): string {
  const flat = lineBreaksToSpaces(raw);
  if (flat.length <= max) return flat;
  const chars = Array.from(flat);
  return chars.length > max ? chars.slice(0, max).join('') : flat;
}

/**
 * Where the caret goes in the cleaned text `clean` (titleInput of `raw`) when it stood at `caret` in `raw` – after a paste, at the
 * paste's end: its place counted in the cleaned text before it (each collapsed run counts one).
 */
export function titleInputCaret(raw: string, caret: number, clean: string): number {
  return Math.min(clean.length, lineBreaksToSpaces(raw.slice(0, Math.max(0, caret))).length);
}

/** A title field's text after an input, and where its caret goes (UTF-16 index) when the text differs from the input. */
export interface TitleEdit {
  text: string;
  caret: number;
}

/**
 * What a title field holds after an input (R13-K1-B1): `raw` is the field's text with the input, `caret` the caret after it (the
 * end of what was typed or pasted). Cleaned as titleInput – then, beyond `max` characters (code points), the text before the caret
 * is cut and the text after it stays: as a field's maxLength cuts a paste, but counted after the cleaning (a pasted list with
 * blank lines keeps its words – maxLength counted every break and cut the list early) and in code points (an emoji counts one, as
 * validateItem counts). A keystroke into a full title is refused: the text stays as it was.
 */
export function titleEdit(raw: string, caret: number, max: number = TITLE_MAX_CHARS): TitleEdit {
  const flat = lineBreaksToSpaces(raw);
  const at = titleInputCaret(raw, caret, flat);
  if (flat.length <= max || Array.from(flat).length <= max) return { text: flat, caret: at };
  const tail = Array.from(flat.slice(at));
  if (tail.length > max) {
    // more after the caret than fits (never from a field): cut at the end, as titleInput does
    const cut = Array.from(flat).slice(0, max).join('');
    return { text: cut, caret: Math.min(at, cut.length) };
  }
  const head = Array.from(flat.slice(0, at))
    .slice(0, max - tail.length)
    .join('');
  return { text: head + tail.join(''), caret: head.length };
}

/**
 * The title the layout counts for an item whose title is typed, at `width`: the draft as the save writes it – so the card keeps its
 * height at the save – but never fewer lines than the field shows (R13-K1-B1: spaces typed side by side, or before the first word,
 * widen a line until the save collapses them; then the field's own text counts, wrapped as the field wraps it – pre-wrap, spaces at
 * a line's end hang over). An empty draft keeps the saved title (the save keeps it too – no shrinking card that grows back).
 */
export function draftLayoutTitle(draft: string, saved: string, width: number, linesOf: (title: string, width: number) => number): string {
  const clean = normalizeTitle(draft);
  if (!clean) return saved;
  if (clean === draft || linesOf(draft, width) <= linesOf(clean, width)) return clean;
  return draft;
}

/** What the board knows about a title typed in one of its cards when a key changes it (opensDetailsOnInput). */
export interface FirstInput {
  /** The item whose title is typed in this board (undefined: none, or in another view). */
  id: string | undefined;
  /** What the field shows now. */
  text: string;
  /** The saved title (undefined: the item is gone) – for an item just created the text its field opened with. */
  saved: string | undefined;
  /** The item was just created (its title opened fully marked; useTitleEdit.freshId). */
  fresh: boolean;
  /** The item whose details this rule opened last (at most once per item). */
  openedFor: string | undefined;
}

/**
 * r13-ts1 (Robin N148 V500 „schon bei erster text/titel eingabe im feld“, TS1-E1): the details of a card just created open with the
 * first change of its title text – a character typed, a paste, a dictation: the field differs from the title it opened with. Keys
 * that change no text (arrows, Pos1/Ende, Umschalt, Tab, Esc, Enter without text) never reach here. Once per item: closed again,
 * further keys do not open them.
 */
export function opensDetailsOnInput(input: FirstInput): boolean {
  const { id, text, saved, fresh, openedFor } = input;
  return id !== undefined && fresh && id !== openedFor && saved !== undefined && text !== saved;
}

/** The typed title the board lays out for one item (null: every card by its saved title). */
export interface DraftCount {
  id: string;
  title: string;
}

/** What the field shows now: the item, its text, its saved title and the width its title wraps at on this board. */
export interface DraftInput {
  /** The item whose title is typed in this board (undefined: none, or in another view). */
  id: string | undefined;
  text: string;
  /** The saved title (undefined: the item is gone). */
  saved: string | undefined;
  /** The width the board wraps this item's title at (undefined: the item is not on this board). */
  width: number | undefined;
}

/**
 * The draft count after a keystroke (r13-k1 requirement 1): `prev` itself – the same object, so nothing renders – while the line
 * count the layout uses stays; a new one when it changes; null when no title of this board is typed (any more). `linesOf` is the
 * line count of a title at a width (the same function the layout uses).
 */
export function nextDraftCount(prev: DraftCount | null, input: DraftInput, linesOf: (title: string, width: number) => number): DraftCount | null {
  const { id, text, saved, width } = input;
  if (id === undefined || saved === undefined || width === undefined) return null;
  const own = prev !== null && prev.id === id ? prev : null;
  const title = draftLayoutTitle(text, saved, width, linesOf);
  if (linesOf(title, width) === linesOf(own ? own.title : saved, width)) return own;
  return { id, title };
}
