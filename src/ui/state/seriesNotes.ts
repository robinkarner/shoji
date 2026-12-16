// The short note of a series as the views read it (r13-g24, Auftrag runde13-los-m Paket G24, G24-E1, E2, E7; requirement 3). One
// source: the first section's note (seriesNoteOf). Which series have one is ONE set per state of the sections – the same object while
// it holds the same series, so a note's text never makes a new one (selectNotedSeries; its epoch counts the changes for the
// calendar's measurements). A card subscribes to one value (G31-E4 „Ein Kasterl abonniert nur ‚hat Kurznotiz‘“): its own note
// comes with the item prop, whether its series has one from the set – never the series itself or its text (useShownNoteKind). The
// details and the detail card read the series' note and whether the item is a week item of an existing series (useSeriesNote).

import { hasShortNote, seriesNoteOf, shownNote, shownNoteKind, type ShownNoteKind } from '@/core/domain/shortNote';
import type { Id, Item, Recurrence } from '@/core/domain/types';
import { ownNoteWeeks } from '@/core/recurrence/seriesNote';

import { type AppState, useAppStore } from './appStore';
import { seriesItems } from './routineView';

const NONE: ReadonlySet<Id> = new Set();
let cache: { recurrences: ReadonlyMap<Id, Recurrence> | undefined; key: string; set: ReadonlySet<Id>; epoch: number } = { recurrences: undefined, key: '', set: NONE, epoch: 0 };

/**
 * r14-gf14 (GF14 requirement 1): does a note being written – its text, the switch „Für alle Wochen“ (`series`), „Ersetzen“ –
 * still differ from what the store shows now? Saving the open drafts when the app leaves writes only then, so a second call (or
 * a draft the person's own save already took) writes nothing.
 */
export function noteDraftDiffers(item: Item, note: string, series: boolean, replace: boolean): boolean {
  const sid = item.recurrenceId;
  const seriesNote = sid !== undefined ? seriesNoteOf(useAppStore.getState().recurrences, sid) : undefined;
  return replace || note.trim() !== shownNote(item, seriesNote).trim() || series !== (shownNoteKind(item, seriesNote) === 'series');
}

/** The series whose first section carries a note (white space alone is none) – the same set while the same series have one. */
export function selectNotedSeries(s: Pick<AppState, 'recurrences'>): ReadonlySet<Id> {
  if (cache.recurrences === s.recurrences) return cache.set;
  const ids: Id[] = [];
  for (const r of s.recurrences.values()) if (r.id === r.seriesId && typeof r.note === 'string' && r.note.trim().length > 0) ids.push(r.id);
  ids.sort();
  const key = ids.join('\n');
  cache = key === cache.key ? { ...cache, recurrences: s.recurrences } : { recurrences: s.recurrences, key, set: ids.length ? new Set(ids) : NONE, epoch: cache.epoch + 1 };
  return cache.set;
}

/** A number that changes whenever the set of noted series does (the calendar measures its blocks anew, `measureEpoch`). */
export function selectNotedSeriesEpoch(s: Pick<AppState, 'recurrences'>): number {
  selectNotedSeries(s);
  return cache.epoch;
}

/** The set now, for a measurement inside a render that the epoch keeps current (compactItemSize). */
export function notedSeriesNow(): ReadonlySet<Id> {
  return selectNotedSeries(useAppStore.getState());
}

/** Does the item show a short note – its own, else its series' (one rule for the layouts and the views)? */
export function showsNote(item: Pick<Item, 'note' | 'recurrenceId'>, noted: ReadonlySet<Id>): boolean {
  return hasShortNote(item) || (item.recurrenceId !== undefined && noted.has(item.recurrenceId));
}

/**
 * A card's subscription: whose note the item shows (G24-E1) – its own from the prop, else one boolean of its series from the set.
 * The note of the series coming or going renders only the cards of that series without a note of their own; its text none.
 */
export function useShownNoteKind(item: Pick<Item, 'note' | 'recurrenceId'>): ShownNoteKind | undefined {
  const own = hasShortNote(item);
  const sid = item.recurrenceId;
  const series = useAppStore((s) => !own && sid !== undefined && selectNotedSeries(s).has(sid));
  return own ? 'own' : series ? 'series' : undefined;
}

/** The note a sign shows and whether it is the series' (its tooltip says so first). */
export interface ShownNoteNow {
  note: string;
  series: boolean;
}

/**
 * R13-G24-B1: the calendar's routine days never enter the store (r13-w5, routineDays.ts) – the calendar registers how to read the
 * note one shows (its week item's own, else the series'); without the calendar loaded there is no routine day to point at. Kept
 * as a registration so the views here never import the calendar (and its router) themselves.
 */
let routineNoteOf: ((s: AppState, id: Id) => ShownNoteNow | undefined) | undefined;
export function registerRoutineNotes(read: (s: AppState, id: Id) => ShownNoteNow | undefined): void {
  routineNoteOf = read;
}

/** The tooltip of a note's sign (read when the pointer enters): the start of the note shown, a series' note says so first. */
export function shownNoteNow(itemId: Id): ShownNoteNow {
  const s = useAppStore.getState();
  const item = s.items[itemId];
  if (!item) return routineNoteOf?.(s, itemId) ?? { note: '', series: false };
  if (hasShortNote(item)) return { note: item.note ?? '', series: false };
  const note = seriesNoteOf(s.recurrences, item.recurrenceId) ?? '';
  return { note, series: note.trim().length > 0 };
}

/**
 * The details and the detail card (G24-E2): whether the item is a week item of an existing series (its first section is there –
 * then the switch „Für alle Wochen“ shows) and the series' note.
 */
export function useSeriesNote(item: Pick<Item, 'recurrenceId'> | undefined): { switchable: boolean; note: string | undefined } {
  const sid = item?.recurrenceId;
  const switchable = useAppStore((s) => sid !== undefined && s.recurrences.get(sid)?.seriesId === sid);
  const note = useAppStore((s) => (sid !== undefined ? seriesNoteOf(s.recurrences, sid) : undefined));
  return { switchable, note };
}

/** G24-E5: the other weeks of the series with a note of their own – counted only while `asking` (the switch on while writing). */
export function useOtherNotes(itemId: Id | undefined, seriesId: Id | undefined, asking: boolean): number {
  return useAppStore((s) => (asking && itemId !== undefined && seriesId !== undefined ? ownNoteWeeks(seriesItems(s.items, seriesId), itemId) : 0));
}
