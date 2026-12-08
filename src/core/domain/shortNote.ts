// The short note as the cards show it (r13-g31, Auftrag runde13-gestaltung Paket G31, G31-E1 to E4; Robin N098 V433 „kurznotiz zu
// unauffällig“ – the sign itself is the Leitung's proposal beyond his words): whether an item shows a note, the start of it for
// the pointer's tooltip, and when a changed item still looks the same to its card. One source for the board card, the phone card,
// the calendar block, the tray chip and (r13-g17) the calendar export. The note shown is the item's own (`Item.note`); r13-g17
// (G17-E3) adds the series' note (`seriesNoteOf`) as an optional second argument of `shownNote` and `hasShortNote` – callers
// without it stay as they are, G24 passes it. Pure and deterministic.

import type { Id, Item, Recurrence } from './types';

/** G31-E2: the tooltip shows at most this many characters (code points) of the note, then „…“. */
export const NOTE_PREVIEW_MAX = 200;

/** Spoken after the card's name when it carries a note (G31-E2: „, mit Kurznotiz“; its sign is hidden from assistive tech). */
export const NOTE_SIGN_SPOKEN = 'mit Kurznotiz';

type NoteSection = Pick<Recurrence, 'id' | 'seriesId' | 'note'>;

const isList = (v: ReadonlyMap<Id, NoteSection> | readonly NoteSection[]): v is readonly NoteSection[] => Array.isArray(v);

/**
 * The note of a series (G17-E3): the one of its first section (`id === seriesId`), never one of a later section – an import or a
 * sync may leave one there, it stays stored and is passed over. The sections as the store keeps them (by id) or as a list.
 */
export function seriesNoteOf(recurrences: ReadonlyMap<Id, NoteSection> | readonly NoteSection[], seriesId: Id | undefined): string | undefined {
  if (seriesId === undefined) return undefined;
  const first = isList(recurrences) ? recurrences.find((r) => r.id === seriesId) : recurrences.get(seriesId);
  return first !== undefined && first.id === seriesId && first.seriesId === seriesId && typeof first.note === 'string' ? first.note : undefined;
}

/**
 * The note an item shows: its own; G17-E3: where it has none (white space alone is none), the series' note (`seriesNoteOf`) if
 * one is given. Without the second argument exactly the item's own note, as before.
 */
export function shownNote(item: Pick<Item, 'note'>, seriesNote?: string): string {
  const own = item.note ?? '';
  return seriesNote === undefined || own.trim().length > 0 ? own : seriesNote;
}

/** Does the item show a short note (its own, else the series' if given)? White space alone is none (the details save it trimmed; an import or a sync may not). */
export function hasShortNote(item: Pick<Item, 'note'>, seriesNote?: string): boolean {
  return shownNote(item, seriesNote).trim().length > 0;
}

/** r13-g24 (G24-E2): the tooltip of `Repeat` before a series' note, and the first words of a note sign's tooltip over one. */
export const SERIES_NOTE_HINT = 'Gilt für alle Wochen';

/** r13-g24 (G24-E1, E2): whose note an item shows – its own ('own'), the series' ('series') or none (undefined). */
export type ShownNoteKind = 'own' | 'series';

export function shownNoteKind(item: Pick<Item, 'note'>, seriesNote?: string): ShownNoteKind | undefined {
  if (hasShortNote(item)) return 'own';
  return seriesNote !== undefined && seriesNote.trim().length > 0 ? 'series' : undefined;
}

/** The start of a note for the tooltip (G31-E2): trimmed, at most `max` code points, then „…“. */
export function notePreview(note: string, max: number = NOTE_PREVIEW_MAX): string {
  const text = note.trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max).join('').trimEnd()}…`;
}

/**
 * Does a changed item look the same to its card (G31-E4: „Ein Kasterl abonniert nur ‚hat Kurznotiz‘“)? The same object, or only
 * the note's text and the stamp changed while the note stays (or stays away): the card shows only whether there is a note, its
 * tooltip reads the text when the pointer enters. Any other field – and every field that is not a plain value – counts.
 */
export function sameCardItem(a: Item, b: Item): boolean {
  if (a === b) return true;
  if (hasShortNote(a) !== hasShortNote(b)) return false;
  const ka = Object.keys(a) as (keyof Item)[];
  const kb = Object.keys(b) as (keyof Item)[];
  for (const k of ka) if (k !== 'note' && k !== 'updatedAt' && a[k] !== b[k]) return false;
  for (const k of kb) if (k !== 'note' && k !== 'updatedAt' && !(k in a)) return false;
  return true;
}
