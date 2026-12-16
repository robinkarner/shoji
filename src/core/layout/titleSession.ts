// The title session (r14-gl4, G-E9; N372
// N024
//): one draft per item while its title is written. The place with the caret
// writes (`place`), every other place of the item shows the same text. A move between two places is no end: nothing is saved.
// The draft is taken on Enter, a press elsewhere, a change of selection or view, and when the app is left (saved, the session
// stays); Esc gives back the title the session began with. One session is one undo entry with one toast – none when it lived only
// in the details' title (as their own save before). A change from elsewhere follows the rule of followDrafts (core/domain/
// viewMemory): what was typed is never overwritten, an untouched draft follows the store. Pure functions, no React.

import { TITLE_MAX_CHARS } from '../domain/limits';
import { normalizeTitle } from './titleDraft';

/** Where a title is written: the item itself (card or block), the calendar's detail card head, the details' title (panel). */
export type TitlePlace = 'item' | 'card' | 'panel';

export interface TitleSession {
  readonly itemId: string;
  /** The stored title when the session began – Esc gives it back. */
  readonly start: string;
  /** The stored title the draft was last compared with (a change from elsewhere moves it). */
  readonly base: string;
  /** The draft every place shows. */
  readonly text: string;
  /** The place that writes now (holds the caret). */
  readonly place: TitlePlace;
  /** Something was typed in this session (the board lays the card out with the draft from then on). */
  readonly typed: boolean;
  /** Only the details' title has written so far: its own save has no toast. */
  readonly onlyPanel: boolean;
  /** The title the session saved on its way (the app was left) – Esc then writes the start back. */
  readonly saved?: string;
}

/** A session of `itemId`, begun at `place` with the stored title. */
export function beginTitleSession(itemId: string, stored: string, place: TitlePlace): TitleSession {
  return { itemId, start: stored, base: stored, text: stored, place, typed: false, onlyPanel: place === 'panel' };
}

/** `text` typed at `place` – that place writes now. */
export function typeInSession(s: TitleSession, text: string, place: TitlePlace): TitleSession {
  if (s.text === text && s.place === place && s.typed) return s;
  return { ...s, text, place, typed: true, onlyPanel: s.onlyPanel && place === 'panel' };
}

/** The caret went to `place` (a tap or click on that place's text): nothing is saved, the draft stays. */
export function moveSession(s: TitleSession, place: TitlePlace): TitleSession {
  if (s.place === place) return s;
  return { ...s, place, onlyPanel: s.onlyPanel && place === 'panel' };
}

/**
 * The stored title changed to `stored` (sync, another device, the session's own save on leaving the app): an untouched draft
 * follows it, a typed one stays – also a space at its end when only the white space differs (the save collapsed it). The same
 * object when nothing changes.
 */
export function followStoredInSession(s: TitleSession, stored: string): TitleSession {
  if (s.base === stored) return s;
  const now = normalizeTitle(s.text);
  const untouched = now === normalizeTitle(s.base) && now !== normalizeTitle(stored);
  return { ...s, base: stored, text: untouched ? stored : s.text };
}

/**
 * The title to store when the session is taken (Enter, a press elsewhere …): the draft with its white space collapsed and at most
 * TITLE_MAX_CHARS characters, undefined when there is nothing to store – empty (the title stays as it was), unchanged against the
 * store, or never changed in the session (an untouched draft never writes a stale title back).
 */
export function titleToCommit(s: TitleSession, stored: string): string | undefined {
  const chars = Array.from(normalizeTitle(s.text));
  const title = chars.length > TITLE_MAX_CHARS ? chars.slice(0, TITLE_MAX_CHARS).join('') : chars.join('');
  if (!title || title === stored || title === normalizeTitle(s.base)) return undefined;
  return title;
}

/**
 * Esc: the title to write back – the start, when the session saved on its way (leaving the app) and the store still holds that
 * save; undefined otherwise (nothing of the session is stored, or the store changed elsewhere since).
 */
export function titleToRestore(s: TitleSession, stored: string): string | undefined {
  if (s.saved === undefined || s.saved === s.start || stored !== s.saved) return undefined;
  return s.start;
}

/** The session saved `title` on its way (the app was left): the draft stays, the store holds the title now. */
export function savedInSession(s: TitleSession, title: string): TitleSession {
  return { ...s, saved: title, base: title };
}

/** Does taking the session show a toast? Not when only the details' title wrote (their own save never had one). */
export function sessionToast(s: TitleSession): boolean {
  return !s.onlyPanel;
}
