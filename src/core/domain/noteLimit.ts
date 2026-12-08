// The short note's limit (r13-u1 requirement 6; SPEZ-DIALOG round 5, valid after N073: „Kurznotiz am Kasterl bis 1.000 Zeichen;
// ab 280 der Hinweis „als Dokument anlegen““). Counted in code points like the title (an emoji is one). The field takes no more
// than the limit: typing beyond it is refused, a paste is cut (the caller says so in a toast). A note already longer (an import,
// an older device – validateItem does not check notes) keeps all of it: an edit may shorten or replace, never grow it.
// Pure; the details' field and the calendar's detail card (U2) use it.

import { NOTE_MAX_CHARS } from './limits';

export { NOTE_MAX_CHARS };

/** From this many characters the field shows the quiet hint „Länger? Als Dokument anlegen“. */
export const NOTE_HINT_CHARS = 280;

/** 'free' below the hint, 'hint' from NOTE_HINT_CHARS, 'limit' at NOTE_MAX_CHARS and above. */
export type NoteLimitState = 'free' | 'hint' | 'limit';

/** Length of a note in code points. */
export function noteChars(note: string): number {
  let n = 0;
  for (let i = 0; i < note.length; i++) {
    const c = note.charCodeAt(i);
    // a high surrogate followed by a low one is one code point
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < note.length && isLow(note.charCodeAt(i + 1))) i++;
    n++;
  }
  return n;
}

export function noteLimitState(note: string, max: number = NOTE_MAX_CHARS): NoteLimitState {
  const n = noteChars(note);
  return n >= max ? 'limit' : n >= NOTE_HINT_CHARS ? 'hint' : 'free';
}

/** A change of the note as the field takes it: the text, how many code points were inserted and how many of them were dropped. */
export interface NoteChange {
  text: string;
  inserted: number;
  dropped: number;
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * The field's change from `prev` to `next` within the limit: the inserted part (between the common start and end, never inside a
 * surrogate pair) is cut so the note has at most max(max, length of prev) code points – a note over the limit may shrink or stay,
 * never grow. `dropped` > 0: something typed or pasted was not taken.
 */
export function limitNoteChange(prev: string, next: string, max: number = NOTE_MAX_CHARS): NoteChange {
  let head = 0;
  const shortest = Math.min(prev.length, next.length);
  while (head < shortest && prev.charCodeAt(head) === next.charCodeAt(head)) head++;
  if (head > 0 && isHigh(next.charCodeAt(head - 1))) head--;
  let tail = 0;
  while (tail < shortest - head && prev.charCodeAt(prev.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++;
  if (tail > 0 && isLow(next.charCodeAt(next.length - tail))) tail--;
  const insert = next.slice(head, next.length - tail);
  const inserted = noteChars(insert);
  const allowed = Math.max(max, noteChars(prev));
  const over = noteChars(next) - allowed;
  if (over <= 0) return { text: next, inserted, dropped: 0 };
  const kept = Array.from(insert).slice(0, Math.max(0, inserted - over)).join('');
  return { text: next.slice(0, head) + kept + next.slice(next.length - tail), inserted, dropped: inserted - noteChars(kept) };
}
