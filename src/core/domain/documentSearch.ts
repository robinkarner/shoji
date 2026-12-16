// Search over documents in the core (r12c/p15b requirement 3; Konzept §15 – FTS5 stays a far goal): over the library index
// (display titles) and the plain-text index (folded plain text), the same on every platform. Never reads a document.
// r12c/p16a (requirement 2): the library's list on top of it – the filter chips („Alle · An Aufgaben · Notizen · Ohne Aufgabe ·
// Lose“), the order (search rank, else newest first), the snippet around the first hit (snippetAround) and the highlighted part
// of a title (highlightParts), the preview line of a row and its relative time.

import { compareMetaByRecency } from './documents';
import { dateToDays, dayLabel, weekdayLabel, weeksBetween } from './isoWeek';
import { previewBody, previewOneLine } from './markdownPreview';
import type { DocumentMeta, Id, IsoDate, IsoWeek } from './types';

/** One folded character: decomposed, without combining marks, lower case (cached – a text has few distinct ones). */
const FOLDED_CHARS = new Map<string, string>();
function foldChar(ch: string): string {
  let f = FOLDED_CHARS.get(ch);
  if (f === undefined) {
    f = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    FOLDED_CHARS.set(ch, f);
  }
  return f;
}
/** Characters the fold may change after lower-casing: everything from U+00C0 on (nothing below it decomposes canonically). */
const FOLD_CANDIDATES = /[^\u0000-¿]/g;

/**
 * The folding rule of the search: lower case and without diacritics („Übung“ → „ubung“, „Café“ → „cafe“), so a query finds
 * a text regardless of case and accents. Length-preserving for precomposed Latin letters (one letter stays one UTF-16 unit);
 * „ß“ stays „ß“. r12c/p16a: lower case first, then only the characters from U+00C0 on one by one – the same result as decomposing
 * the whole text (Vitest compares both), but a text of Latin-1 letters stays a one-byte string in the engine (half the memory of
 * the plain-text index, measured: 8.8 instead of 17.4 MB for 2000 documents) and folds in half the time.
 */
export function foldText(text: string): string {
  return text.toLowerCase().replace(FOLD_CANDIDATES, foldChar);
}

/**
 * Documents matching `query` (folded, trimmed; empty = none): first those whose display title contains it, then those whose
 * folded plain text does (only those present in `texts` – before the plain-text index stands, titles only), each group newest
 * first. `texts` holds folded text (foldText).
 */
export function searchDocuments(query: string, metas: Iterable<DocumentMeta>, texts?: ReadonlyMap<Id, string>): Id[] {
  const q = foldText(query.trim());
  if (!q) return [];
  const inTitle: DocumentMeta[] = [];
  const inText: DocumentMeta[] = [];
  for (const meta of metas) {
    if (foldText(meta.title).includes(q)) inTitle.push(meta);
    else if (texts?.get(meta.id)?.includes(q)) inText.push(meta);
  }
  inTitle.sort(compareMetaByRecency);
  inText.sort(compareMetaByRecency);
  return [...inTitle, ...inText].map((m) => m.id);
}

// ── Library list (16a requirement 2) ──

/** A search runs from this many characters on (shorter queries show the whole list). */
export const SEARCH_MIN_CHARS = 2;
/** The search field waits this long after the last keystroke (ms). */
export const SEARCH_DEBOUNCE_MS = 150;

/** The query the list searches for: trimmed, undefined below SEARCH_MIN_CHARS characters. */
export function effectiveQuery(raw: string): string | undefined {
  const q = raw.trim();
  return Array.from(q).length >= SEARCH_MIN_CHARS ? q : undefined;
}

/** Filter chips of the library, in their order. */
export const LIBRARY_FILTERS = ['all', 'tasks', 'notes', 'unlinked', 'loose'] as const;
export type LibraryFilter = (typeof LIBRARY_FILTERS)[number];
export const LIBRARY_FILTER_LABEL: Readonly<Record<LibraryFilter, string>> = {
  all: 'Alle',
  tasks: 'An Aufgaben',
  notes: 'Notizen',
  unlinked: 'Ohne Aufgabe',
  loose: 'Lose',
};

export interface LibraryListInput {
  filter: LibraryFilter;
  /** Documents hanging on at least one item. */
  linked: ReadonlySet<Id>;
  /** Documents lying on at least one pinboard card (17a; none before). */
  onCards?: ReadonlySet<Id>;
  /** Search result in rank order (title hits, then text hits); absent = no search, newest first. */
  searchIds?: readonly Id[];
}

/** Does the document pass the filter? „Lose“ = notes and documents on no item and on no card. */
export function passesFilter(meta: Pick<DocumentMeta, 'id' | 'kind'>, filter: LibraryFilter, linked: ReadonlySet<Id>, onCards?: ReadonlySet<Id>): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'tasks':
      return linked.has(meta.id);
    case 'notes':
      return meta.kind === 'note';
    case 'unlinked':
      return !linked.has(meta.id);
    case 'loose':
      return !linked.has(meta.id) && !onCards?.has(meta.id);
  }
}

/** The library's list: ids in display order (search rank, else newest first), filtered. */
export function libraryList(index: ReadonlyMap<Id, DocumentMeta>, input: LibraryListInput): Id[] {
  const { filter, linked, onCards, searchIds } = input;
  if (searchIds) {
    const out: Id[] = [];
    for (const id of searchIds) {
      const meta = index.get(id);
      if (meta && passesFilter(meta, filter, linked, onCards)) out.push(id);
    }
    return out;
  }
  const metas: DocumentMeta[] = [];
  for (const meta of index.values()) if (passesFilter(meta, filter, linked, onCards)) metas.push(meta);
  metas.sort(compareMetaByRecency);
  return metas.map((m) => m.id);
}

// ── Highlights and snippets ──

/** A text split around one highlighted part. */
export interface HighlightParts {
  before: string;
  match: string;
  after: string;
}

/**
 * Where the folded `query` first occurs in `text`, as a range of the ORIGINAL text [start, end) – folding character by character
 * with a map back, so it holds also where folding changes a length (decomposed input, ligatures). undefined: not found.
 */
export function findFolded(text: string, query: string): [number, number] | undefined {
  const q = foldText(query.trim());
  if (!q) return undefined;
  const whole = foldText(text);
  // the usual case: folding kept every position (precomposed letters) – the folded index is the original index
  if (whole.length === text.length) {
    const at = whole.indexOf(q);
    return at < 0 ? undefined : [at, at + q.length];
  }
  // otherwise character by character, with the start and the end of each folded unit's original character
  const from: number[] = [];
  const to: number[] = [];
  let folded = '';
  let i = 0;
  for (const ch of text) {
    const f = foldText(ch);
    for (let k = 0; k < f.length; k++) {
      from.push(i);
      to.push(i + ch.length);
    }
    folded += f;
    i += ch.length;
  }
  const at = folded.indexOf(q);
  if (at < 0) return undefined;
  let end = to[at + q.length - 1];
  // combining marks right after the hit belong to its last letter („u“ + U+0308)
  while (end < text.length && /[̀-ͯ]/.test(text[end])) end++;
  return [from[at], end];
}

/** The text split around the first occurrence of the query (case and accents ignored); undefined: not found. */
export function highlightParts(text: string, query: string): HighlightParts | undefined {
  const range = findFolded(text, query);
  if (!range) return undefined;
  return { before: text.slice(0, range[0]), match: text.slice(range[0], range[1]), after: text.slice(range[1]) };
}

/** Characters of context on each side of a hit in a snippet (snippetAround's default). */
export const SNIPPET_RADIUS = 60;
/**
 * Characters before the hit in a library row's one-line excerpt (P16A-B1): a row shows about 30–40 characters, so the full ± 60
 * window put the hit behind the line's end. With at most 16 in front (cut at a word boundary, plus „…“) the hit starts within the
 * first 17 characters – inside the narrowest row (280 px library, an open note with its menu button: about 30 characters).
 */
export const SNIPPET_LEAD = 16;
const ELLIPSIS = '…';

const collapse = (s: string) => s.replace(/\s+/g, ' ');

/**
 * A one-line excerpt around the first hit of `query` in `text` (the library row whose hit lies only in the content): `radius`
 * characters after the hit and `lead` before it (default: `radius` on both sides), cut at word boundaries (a word cut by the
 * window is left out), whitespace and line breaks collapsed to single spaces, „…“ where the text goes on. undefined: no hit.
 */
export function snippetAround(text: string, query: string, radius: number = SNIPPET_RADIUS, lead: number = radius): HighlightParts | undefined {
  const range = findFolded(text, query);
  if (!range) return undefined;
  const [hitStart, hitEnd] = range;
  let from = Math.max(0, hitStart - lead);
  let to = Math.min(text.length, hitEnd + radius);
  // word boundaries: a window that starts or ends inside a word drops that word part
  if (from > 0 && !/\s/.test(text[from - 1])) {
    const space = text.slice(from, hitStart).search(/\s/);
    from = space < 0 ? hitStart : from + space + 1;
  }
  if (to < text.length && !/\s/.test(text[to])) {
    const tail = text.slice(hitEnd, to);
    const lastSpace = tail.search(/\s\S*$/);
    to = lastSpace < 0 ? hitEnd : hitEnd + lastSpace;
  }
  const before = collapse(text.slice(from, hitStart)).trimStart();
  const after = collapse(text.slice(hitEnd, to)).trimEnd();
  return {
    before: (from > 0 ? ELLIPSIS : '') + before,
    match: collapse(text.slice(hitStart, hitEnd)),
    after: after + (to < text.length ? ELLIPSIS : ''),
  };
}

/**
 * Where a row's text goes on after its title: the end of the title at the start of `text` (after leading whitespace), 0 where the
 * text does not begin with the whole title. A document without own title shows its first line as title, and many documents start
 * with their title as a heading – the row should not say the same thing twice.
 */
function afterTitle(meta: Pick<DocumentMeta, 'title' | 'ownTitle'>, text: string): number {
  const lead = text.length - text.trimStart().length;
  // a long first line stands cut in the title („…“): the text goes on where the title stopped
  const shown = meta.title.endsWith(ELLIPSIS) && !meta.ownTitle.trim() ? meta.title.slice(0, -ELLIPSIS.length) : meta.title;
  if (!shown || !text.startsWith(shown, lead)) return 0;
  const next = text.charAt(lead + shown.length);
  // only a whole title: „Rezept“ does not cut „Rezepte …“
  return next === '' || /\s/.test(next) || shown !== meta.title ? lead + shown.length : 0;
}

/**
 * The preview line of a library or picker row: the stored rows without the title (previewBody – the one rule of card, library and
 * picker, W19) on one line, rows by „ · “, a table's cells by „, “ (r12fs/fs10).
 */
export function rowPreview(meta: Pick<DocumentMeta, 'title' | 'ownTitle' | 'preview'>): string {
  return previewOneLine(previewBody(meta));
}

/**
 * The excerpt of a library row whose hit lies only in the content (P16A-B1): taken from the text after the title like rowPreview
 * (no „Jahresziele Zehn Kilometer …“ under the title „Jahresziele“), with the short lead SNIPPET_LEAD so the hit stands in the one
 * visible line; where the hit lies only across the title part of the text, from the whole text. `plain`: the plain text
 * (plainTextOf). undefined: no hit.
 */
export function rowSnippet(meta: Pick<DocumentMeta, 'title' | 'ownTitle'>, plain: string, query: string): HighlightParts | undefined {
  const skip = afterTitle(meta, plain);
  const inBody = skip > 0 ? snippetAround(plain.slice(skip), query, SNIPPET_RADIUS, SNIPPET_LEAD) : undefined;
  return inBody ?? snippetAround(plain, query, SNIPPET_RADIUS, SNIPPET_LEAD);
}

// ── Picker „An Aufgabe hängen“ (requirement 4) ──

/** Weeks the picker shows first, from the current one on. */
export const PICKER_NEAR_WEEKS = 4;

export interface PickerItem {
  id: Id;
  title: string;
  week: IsoWeek;
  sortKey: string;
}

/**
 * Tasks for the picker: those of the next four weeks first (current week on, in week order), then all others, nearest week first
 * (later before earlier at the same distance); within a week in board order (sortKey, binary). A query (folded, any part of the
 * title) narrows both groups.
 */
export function pickerItems(items: Iterable<PickerItem>, currentWeek: IsoWeek, query: string): { near: Id[]; rest: Id[] } {
  const q = foldText(query.trim());
  const near: { item: PickerItem; d: number }[] = [];
  const rest: { item: PickerItem; d: number }[] = [];
  for (const item of items) {
    if (q && !foldText(item.title).includes(q)) continue;
    const d = weeksBetween(currentWeek, item.week);
    (d >= 0 && d < PICKER_NEAR_WEEKS ? near : rest).push({ item, d });
  }
  const bySortKey = (a: PickerItem, b: PickerItem) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  near.sort((a, b) => a.d - b.d || bySortKey(a.item, b.item));
  rest.sort((a, b) => Math.abs(a.d) - Math.abs(b.d) || b.d - a.d || bySortKey(a.item, b.item));
  return { near: near.map((x) => x.item.id), rest: rest.map((x) => x.item.id) };
}

// ── Relative time of a row and of the editor's meta line ──

/** Local date and minutes of a moment (the caller reads the clock and the time zone: todayLocal, nowMinutesLocal). */
export interface LocalMoment {
  date: IsoDate;
  minutes: number;
}

/**
 * When a document changed, short: „gerade eben“, „vor 12 min“, „vor 2 h“ (the same day), „gestern“, the weekday within the last
 * week („Di“), else the date („3. Okt“, another year „3. Okt 2025“). `diffMs` = now − then; a moment in the future (another
 * device's clock) counts as „gerade eben“.
 */
export function relativeTimeLabel(diffMs: number, then: LocalMoment, now: LocalMoment): string {
  const minutes = Math.floor(Math.max(0, diffMs) / 60_000);
  if (minutes < 1) return 'gerade eben';
  const days = dateToDays(now.date) - dateToDays(then.date);
  if (days <= 0) return minutes < 60 ? `vor ${minutes} min` : `vor ${Math.floor(minutes / 60)} h`;
  if (days === 1) return 'gestern';
  if (days < 7) return weekdayLabel(then.date);
  const label = dayLabel(then.date);
  return then.date.slice(0, 4) === now.date.slice(0, 4) ? label : `${label} ${then.date.slice(0, 4)}`;
}

/** A letter or digit (Latin, Greek, Cyrillic and the other alphabets up to U+1FFF, kana, CJK, Hangul) – not dashes or quotes. */
const WORD_CHAR = /[0-9A-Za-zÀ-ÖØ-öø-ɏͰ-῿぀-鿿가-힯]/;

/** Words of a plain text (the editor's meta line): parts between whitespace with at least one letter or digit. */
export function wordCount(plain: string): number {
  let n = 0;
  for (const part of plain.split(/\s+/)) if (WORD_CHAR.test(part)) n++;
  return n;
}
