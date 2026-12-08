// The month to jump from the calendar's head (r13-kk1, Robin N113 „Ja, mit dem neuen Wähler“, KD-E14 A, V466; ADR 0020): a press
// on the title „KW 45 · November 2026“ opens the date picker in „week or day“; what it shows and where a pick leads is decided
// here (KK1-E1). Pure TypeScript, deterministic.

import { type PickValue, type QuickArt, weekPreview } from './datePick';
import { DATE_NEEDED_TEXT, NO_DATE_TEXT, type TypedPreview } from './dateQuery';
import { civilFromDays, dateRangeLabel, dateToDays, dayLongLabel, isoWeekOf, MONTHS_LONG, weekDays, weekdayLabel, weekLabel, weekRange } from './isoWeek';
import type { IsoDate, IsoWeek } from './types';

/** The calendar's views (the pager's modes). */
export type CalendarJumpMode = 'week' | '3day' | 'day';

/**
 * What the picker shows as picked: the shown week always as its band; in „Tag“ and „3 Tage“ the anchor (the first shown day) as
 * the face as well – in the week no day is picked, the whole week is shown.
 */
export function jumpPickerValue(mode: CalendarJumpMode, anchor: IsoDate): { value?: IsoDate; week: IsoWeek } {
  const week = isoWeekOf(anchor);
  return mode === 'week' ? { week } : { value: anchor, week };
}

/**
 * The calendar's new anchor after a pick (KK1-E1): a day shows that day (the week view: its week, the anchor on that day, so a
 * later switch to „Tag“ shows it); a week shows its Monday – in the week view the shown week itself keeps its anchor (nothing to
 * move). Undefined: nothing to do („ohne Datum“ is no choice here).
 */
export function jumpAnchor(mode: CalendarJumpMode, anchor: IsoDate, pick: PickValue): IsoDate | undefined {
  if ('date' in pick) return pick.date;
  if (!('week' in pick)) return undefined;
  if (mode === 'week' && isoWeekOf(anchor) === pick.week) return anchor;
  return weekDays(pick.week)[0];
}

/**
 * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E43; Systemanalyse N2): the week the board shows after a pick in the same window
 * (the calendar's „Springen zu“, opened from the phone's week title or the board's corner „WOCHE“) – a week itself, a day its
 * week. Undefined: nothing to do.
 */
export function pickedWeek(pick: PickValue): IsoWeek | undefined {
  if ('week' in pick) return pick.week;
  if ('date' in pick) return isoWeekOf(pick.date);
  return undefined;
}

/**
 * r14-kw (Auftrag runde14-1.1-marke-1 Paket KW, KE6): the quick choices of the window „Springen zu“. Where a week is chosen (the board,
 * the phone's week title, the calendar's „Woche“) the weeks alone; where a day is („Tag“, „3 Tage“) Heute and Morgen before them.
 */
export function jumpQuick(mode: CalendarJumpMode): QuickArt {
  return mode === 'week' ? 'jumpWeek' : 'weekOrDay';
}

/**
 * KE6: a week or day in words under the window's field – „KW 52 · 21.–27. Dez“, „Freitag, 9. Oktober · KW 41“; the year only where it
 * is not today's – „KW 5 · 31. Jän – 6. Feb 2028“, „Do, 3. Februar 2028 · KW 5“ (across the turn of a year the range names its years
 * itself). One line in the window's narrowest form.
 */
export function jumpWords(v: PickValue, today: IsoDate): string {
  const year = today.slice(0, 4);
  if ('date' in v) {
    // with its year the weekday is short: „Donnerstag, 30. September 2027 · KW 39“ needs 257 of the window's 256 px
    const { y, m, d } = civilFromDays(dateToDays(v.date));
    const words = v.date.slice(0, 4) === year ? dayLongLabel(v.date) : `${weekdayLabel(v.date)}, ${d}. ${MONTHS_LONG[m - 1]} ${y}`;
    return `${words} · ${weekLabel(isoWeekOf(v.date))}`;
  }
  if ('week' in v) return weekRange(v.week).sunday.slice(0, 4) === year ? `${weekLabel(v.week)} · ${dateRangeLabel(v.week)}` : weekPreview(v.week);
  return '';
}

/** The window's errors in one line of its narrowest form (256 px with the mouse): nothing below the field moves while typing. */
export const JUMP_UNKNOWN_TEXT = 'Nicht erkannt – z. B. KW 46, 15.11.';
export const JUMP_NEEDED_TEXT = 'Hier braucht es Woche oder Tag.';

/**
 * KE6: the one line under the window's field, never blank – what stands in the field (as opened, or emptied: the shown week or day),
 * what Enter would take, or why nothing can be taken.
 */
export function jumpLine(p: TypedPreview, shown: { value?: IsoDate; week: IsoWeek }, today: IsoDate): string {
  if (p.kind === 'pick') return jumpWords(p.value, today);
  if (p.kind === 'error') return p.text === NO_DATE_TEXT ? JUMP_UNKNOWN_TEXT : p.text === DATE_NEEDED_TEXT ? JUMP_NEEDED_TEXT : p.text;
  return jumpWords(shown.value !== undefined ? { date: shown.value } : { week: shown.week }, today);
}
