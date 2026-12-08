// Routine days in the calendar (r13-w5, W5 requirements 1 and 7): the computed days of the routines with points
// (core/recurrence/calendarDays) as items that the day columns, the packing, the all-day row, the landing places and the drop read
// like any other – one source for display and hits. Computed per series and ISO week of the mounted pages and cached by the
// references of the series' lists (sections, day entries, week items) and today: paging, scrolling and dragging compute nothing,
// a check computes the one series' week again, and a day that looks the same keeps its object (its day column does not render).
// They never enter the store: `items` holds real items only; the calendar resolves an id through `routineDayOf`.

import { isIsoDate, isoWeekOf } from '@/core/domain/isoWeek';
import { hasShortNote, seriesNoteOf, shownNote } from '@/core/domain/shortNote';
import type { Id, IsoDate, IsoWeek, Item, Recurrence, RecurrenceDay } from '@/core/domain/types';
import { type CalendarDay, calendarDaysOfWeek, showsDaysInCalendar } from '@/core/recurrence/calendarDays';
import { weekSection } from '@/core/recurrence/face';
import { dayEntryId } from '@/core/recurrence/ids';
import { consumeDismissTap } from '@/ui/board/cardTap';
import { type AppState, useAppStore } from '@/ui/state/appStore';
import { NO_DAYS } from '@/ui/state/recurrenceSlice';
import { seriesItems } from '@/ui/state/routineView';
import { registerRoutineNotes } from '@/ui/state/seriesNotes';

/** A routine day as an item of the calendar; `routineDay` says what it is (its id is the day entry's, `<seriesId>~<key>`). */
export interface RoutineDayItem extends Item {
  routineDay: CalendarDay;
}

export function isRoutineDay(item: Item | undefined | null): item is RoutineDayItem {
  return !!item && (item as Partial<RoutineDayItem>).routineDay !== undefined;
}

/**
 * The item of a routine day. Its sortKey begins with a space, which sorts before every fractional key: in a time range the routine
 * days lead their section, so a dropped item lands below the last block as its landing place shows (sectionEndKey); among
 * themselves they keep the order of their week items on the board.
 */
function itemOf(d: CalendarDay, note: string): RoutineDayItem {
  const it: RoutineDayItem = {
    id: dayEntryId(d.seriesId, d.key),
    title: d.title,
    columnId: d.columnId,
    week: d.week,
    date: d.date,
    sortKey: ` ${d.order}~${d.seriesId}`,
    createdAt: 0,
    updatedAt: 0,
    routineDay: d,
  };
  if (d.time.kind === 'range') it.timeRangeId = d.time.timeRangeId;
  else if (d.time.kind === 'time') {
    it.start = d.time.start;
    it.end = d.time.end;
  }
  if (d.doneAt !== undefined) it.doneAt = d.doneAt;
  if (d.event) it.kind = 'event';
  if (d.labelId !== undefined) it.labelId = d.labelId;
  if (note.trim()) it.note = note;
  return it;
}

/** What a routine day shows – two days with the same look keep the old object (r13-g24: its note too). */
function lookOf(d: CalendarDay, note: string): string {
  const t = d.time.kind === 'range' ? `r${d.time.timeRangeId}` : d.time.kind === 'time' ? `t${d.time.start}-${d.time.end}` : 'a';
  return [d.date, d.state, d.doneAt ?? '', t, d.title, d.columnId, d.labelId ?? '', d.order, d.movedFrom ?? '', d.event ? 'e' : '', d.counts ? 'c' : '', d.ruleTime.kind, d.itemId ?? '', note].join('|');
}

interface WeekHit {
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
  items: readonly Item[];
  today: IsoDate;
  list: readonly RoutineDayItem[];
}
const weekCache = new Map<string, WeekHit>();
const NO_ROUTINE_DAYS: readonly RoutineDayItem[] = Object.freeze([]) as readonly RoutineDayItem[];

/** The routine days of one series in one week, cached by the series' lists and today. */
function seriesWeek(s: Pick<AppState, 'seriesDays' | 'items' | 'today'>, seriesId: Id, sections: readonly Recurrence[], week: IsoWeek): readonly RoutineDayItem[] {
  const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
  const items = seriesItems(s.items, seriesId);
  const k = `${seriesId}|${week}`;
  const hit = weekCache.get(k);
  if (hit && hit.sections === sections && hit.days === days && hit.items === items && hit.today === s.today) return hit.list;
  const old = new Map((hit?.list ?? NO_ROUTINE_DAYS).map((it) => [it.id, it] as const));
  // r13-g24 (G24-E7): a routine day shows the note its week's item shows – its own, else the series' – read only
  const seriesNote = seriesNoteOf(sections, seriesId);
  const fresh = calendarDaysOfWeek({ seriesId, sections, days }, items, week, s.today).map((d) => {
    const note = shownNote(items.find((i) => i.id === d.itemId) ?? {}, seriesNote);
    const prior = old.get(dayEntryId(d.seriesId, d.key));
    return prior && lookOf(prior.routineDay, prior.note ?? '') === lookOf(d, note.trim() ? note : '') ? prior : itemOf(d, note);
  });
  const list = fresh.length === 0 ? NO_ROUTINE_DAYS : hit && fresh.length === hit.list.length && fresh.every((it, i) => it === hit.list[i]) ? hit.list : fresh;
  weekCache.set(k, { sections, days, items, today: s.today, list });
  return list;
}

/** The routine days of the weeks `weeks` by the date they lie on, and by id (the calendar's resolver). */
export interface RoutineDays {
  byDate: Map<IsoDate, RoutineDayItem[]>;
  byId: Map<Id, RoutineDayItem>;
}

export function routineDaysOf(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'items' | 'today'>, weeks: readonly IsoWeek[]): RoutineDays {
  const byDate = new Map<IsoDate, RoutineDayItem[]>();
  const byId = new Map<Id, RoutineDayItem>();
  for (const [seriesId, sections] of s.seriesSections) {
    if (!sections.some(showsDaysInCalendar)) continue;
    for (const week of weeks) {
      for (const it of seriesWeek(s, seriesId, sections, week)) {
        byId.set(it.id, it);
        const list = byDate.get(it.routineDay.date);
        if (list) list.push(it);
        else byDate.set(it.routineDay.date, [it]);
      }
    }
  }
  // a stable order per day across series: the board's order of their week items, then the series
  for (const list of byDate.values()) list.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  return { byDate, byId };
}

/** The series and the original date of a routine day's id (`<seriesId>~<IsoDate>`), else undefined. */
export function routineDayKey(id: Id): { seriesId: Id; key: IsoDate } | undefined {
  const at = id.lastIndexOf('~');
  if (at <= 0) return undefined;
  const key = id.slice(at + 1);
  return isIsoDate(key) ? { seriesId: id.slice(0, at), key } : undefined;
}

/**
 * The routine day `id` as the calendar shows it now (W5 requirement 3: its card, the keys), from the same cache as the calendar's
 * pages – undefined once it is gone (skipped, deleted, its rule changed).
 */
export function routineDayOf(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'items' | 'today'>, id: Id | undefined): RoutineDayItem | undefined {
  const k = id ? routineDayKey(id) : undefined;
  const sections = k ? s.seriesSections.get(k.seriesId) : undefined;
  if (!k || !sections) return undefined;
  return seriesWeek(s, k.seriesId, sections, isoWeekOf(k.key)).find((it) => it.id === id);
}

/** Hook: the routine day `id` (the same object while it looks the same – a check elsewhere renders nothing here). */
export function useRoutineDay(id: Id | undefined): RoutineDayItem | undefined {
  return useAppStore((s) => routineDayOf(s, id));
}

// R13-G24-B1: the tooltip of a routine day's note sign (NoteSign → shownNoteNow) – the note it shows, as seriesWeek chose it: its
// week item's own, else the series' (said first „Gilt für alle Wochen: …“)
registerRoutineNotes((s, id) => {
  const day = routineDayOf(s, id);
  if (!day) return undefined;
  const weekItem = day.routineDay.itemId !== undefined ? s.items[day.routineDay.itemId] : undefined;
  if (weekItem && hasShortNote(weekItem)) return { note: weekItem.note ?? '', series: false };
  const note = seriesNoteOf(s.seriesSections.get(day.routineDay.seriesId) ?? [], day.routineDay.seriesId) ?? '';
  return { note, series: note.trim().length > 0 };
});

/** The ISO weeks the dates touch, ascending. */
export function weeksOf(dates: readonly IsoDate[]): IsoWeek[] {
  return [...new Set(dates.map(isoWeekOf))].sort();
}

/**
 * The week item a calendar leaves out of its tray (W5 requirement 1): one whose week shows its days one by one (points, not x
 * times a week) – its days stand in the calendar instead.
 */
export function weekItemInDays(s: Pick<AppState, 'seriesSections'>, item: Pick<Item, 'recurrenceId' | 'week'>): boolean {
  if (!item.recurrenceId) return false;
  const sections = s.seriesSections.get(item.recurrenceId);
  if (!sections) return false;
  const section = weekSection(sections, item.week);
  return section !== undefined && showsDaysInCalendar(section);
}

/**
 * The circle of a routine day (W5 requirement 1): checks or unchecks that day – the same day entry as the board's point
 * (`<seriesId>~<key>`), with the board's toast and undo. A running title edit ends first and the press toggles all the same
 * (as toggleDoneFromView).
 */
export function toggleRoutineDayFromView(d: Pick<CalendarDay, 'seriesId' | 'date' | 'key'>): void {
  if (consumeDismissTap(true)) return;
  void useAppStore.getState().toggleRecurringDay(d.seriesId, d.date, true, d.key);
}

/** W-E10: a routine day let go outside its week springs back with this toast; the ghost's label while it is outside. */
export const ROUTINE_DAY_LOCK_TOAST = 'Routine-Tage verschiebst du innerhalb ihrer Woche';
export const ROUTINE_DAY_LOCK_LABEL = 'Nur innerhalb dieser Woche';
/** R13-W5-B1: a day whose rule has a time over the all-day row of its own week – no field says „no time“, so it springs back. */
export const ROUTINE_DAY_TIMED_TOAST = 'Diese Routine hat eine Uhrzeit – ganztägig geht nicht';
export const ROUTINE_DAY_TIMED_LABEL = 'Nur mit Uhrzeit';
