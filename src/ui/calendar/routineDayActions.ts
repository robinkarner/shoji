// What a routine day of the calendar does (r13-w5, W5 requirements 3 and 5; W-E6): the actions of its card and of the keys D,
// Entf, Enter and I on a focused routine day – the same store actions as the board's points and the item menus, one undo entry
// each. „Hier“ is the day clicked (its original date, W-E6); the kind of a single day cannot change (no field says it), so „Als
// Termin“ asks „Ab hier · Ganze Routine“; „Löschen …“ asks „Nur <Tag> · Ab hier beenden · Ganze Routine“ (a done day is history:
// it is never skipped, so „Nur <Tag>“ is missing there).

import { Calendar, CircleCheck, PanelRightOpen, Trash2 } from 'lucide-react-native';

import type { AnchorRect } from '@/core/layout/menuPlacement';
import type { CalendarDay } from '@/core/recurrence/calendarDays';
import { canEndFrom, wholeDeleteCounts } from '@/core/recurrence/exceptions';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { useRecurrenceAsk, type RecurrenceAskChoice } from '@/ui/state/recurrenceAsk';
import { openRepeat, RECURRENCE_ASK_TEXT, RECURRENCE_ASK_TEXT_EVENT } from '@/ui/state/recurrenceCommands';
import { dayDots, NO_DAYS } from '@/ui/state/recurrenceSlice';

import { closeRoutineCard, openDetailsFor } from './detailCardState';

/** The routine day takes a check now: no appointment, not a future day (W-E3: future days are skipped, never checked). */
export function routineDayToggles(d: Pick<CalendarDay, 'event' | 'state'>): boolean {
  return !d.event && d.state !== 'upcoming';
}

/** A done day is history (W4): it is never skipped (an appointment's day is, as an exception). */
export function routineDaySkips(d: Pick<CalendarDay, 'state'>): boolean {
  return d.state !== 'done';
}

/** „Abhaken“ / „Wieder offen“ (card, key D): the same day entry as the board's point (`<seriesId>~<key>`). */
export function toggleRoutineDay(d: Pick<CalendarDay, 'seriesId' | 'date' | 'key' | 'event' | 'state'>): void {
  if (!routineDayToggles(d)) {
    // the key D on a future day says why nothing happens (the card shows no button then)
    useAppStore.getState().showToast(d.event ? 'Termine werden nicht abgehakt' : 'Künftige Tage hakst du am Tag selbst ab');
    return;
  }
  void useAppStore.getState().toggleRecurringDay(d.seriesId, d.date, true, d.key);
}

/** „Diesen Tag auslassen“: the occurrence's exception (W4), picked by its original date. */
export function skipRoutineDay(d: Pick<CalendarDay, 'seriesId' | 'date' | 'key'>): void {
  void useAppStore.getState().skipRecurringDay(d.seriesId, d.date, true, d.key);
}

/** „Details“ (card, key I): the week item's details at the section „Wiederholen“ (its editor open, like „Wiederholung bearbeiten …“). */
export function openRoutineDetails(d: Pick<CalendarDay, 'itemId'>): void {
  const id = d.itemId;
  if (!id || !useAppStore.getState().items[id]) return;
  closeRoutineCard();
  openRepeat(id, () => openDetailsFor(id));
}

/** „hier“ in a hint: „ab heute“ or „ab Fr 9.10.“. */
function fromText(key: string, today: string): string {
  return key === today ? 'ab heute' : `ab ${dayDots(key)}`;
}

/** „Als Termin“ / „Als Aufgabe“ (W-E6, N072) for the routine of `d`: „Ab hier“ (from the day clicked) or the whole routine. */
export function askRoutineKind(d: Pick<CalendarDay, 'seriesId' | 'key' | 'event'>, returnTo?: HTMLElement | null): void {
  const s = useAppStore.getState();
  const sections = s.seriesSections.get(d.seriesId);
  if (!sections) return;
  const toEvent = !d.event;
  const counts = sections.some((r) => r.counts);
  const label = toEvent ? 'Als Termin' : 'Als Aufgabe';
  useRecurrenceAsk.getState().ask({
    title: `${label}?`,
    text: toEvent ? RECURRENCE_ASK_TEXT_EVENT : RECURRENCE_ASK_TEXT,
    choices: [
      { key: 'fromHere', label: 'Ab hier', hint: fromText(d.key, s.today) },
      { key: 'whole', label: counts ? 'Ganze Routine' : 'Ganze Wiederholung', hint: 'alle Wochen, auch vergangene' },
    ],
    initial: 'fromHere',
    returnTo,
    run: (way) => {
      if (way === 'only') return;
      void useAppStore.getState().editRecurrence(d.seriesId, way, d.key, { change: { kind: toEvent ? 'event' : undefined } }, label);
    },
  });
}

/**
 * R13-W5-B6: the rows of a routine day's card in its menu (a right click in the calendar), after the day's own check and skip:
 * „Als Termin …“ / „Als Aufgabe …“, „Details“ (with a week item) and „Löschen …“ with three ways at the pointer – the same actions
 * as the card's buttons and the keys I and Entf.
 */
export function routineDayMenuRows(d: CalendarDay, anchor: { rect: AnchorRect; el: HTMLElement | null }): ContextMenuItem[] {
  const rows: ContextMenuItem[] = [{ key: 'kind', Icon: d.event ? CircleCheck : Calendar, label: d.event ? 'Als Aufgabe …' : 'Als Termin …', onPress: () => askRoutineKind(d, anchor.el) }];
  if (d.itemId) rows.push({ key: 'details', Icon: PanelRightOpen, label: 'Details', hint: 'I', onPress: () => openRoutineDetails(d) });
  rows.push({ key: 'delete', Icon: Trash2, label: 'Löschen …', hint: 'Entf', danger: true, ruleBefore: true, onPress: () => askRoutineDelete(d, anchor) });
  return rows;
}

/** The sentence of the delete question. */
export const ROUTINE_DELETE_TEXT = 'Ein einzelner Tag gilt danach als ausgelassen; beim Beenden bleibt der Verlauf davor.';

/**
 * „Löschen …“ of a routine day (card, Entf; W-E6): „Nur <Tag>“ (that day skipped; not for a done day), „Ab hier beenden“ (from the
 * day clicked, only where something stays before it) and „Ganze Routine“ with the number of weeks and checks. „Ab hier“ is chosen.
 * `anchor`: the button or block it stands at; `byKey`: a second Entf confirms.
 */
export function askRoutineDelete(d: Pick<CalendarDay, 'seriesId' | 'key' | 'date' | 'state' | 'title'>, anchor?: { rect?: AnchorRect; el?: HTMLElement | null }, byKey = false): void {
  const s = useAppStore.getState();
  const sections = s.seriesSections.get(d.seriesId);
  if (!sections) return;
  const counts = sections.some((r) => r.counts);
  const choices: RecurrenceAskChoice[] = [];
  if (routineDaySkips(d)) choices.push({ key: 'only', label: `Nur ${dayDots(d.date)}`, hint: 'dieser Tag ausgelassen' });
  if (canEndFrom(sections, d.key)) choices.push({ key: 'fromHere', label: 'Ab hier beenden', hint: `${fromText(d.key, s.today)} · Verlauf bleibt` });
  const { weeks, checks } = wholeDeleteCounts({ seriesId: d.seriesId, sections, days: s.seriesDays.get(d.seriesId) ?? NO_DAYS }, Object.values(s.items));
  choices.push({ key: 'whole', label: counts ? 'Ganze Routine' : 'Ganze Wiederholung', hint: `${weeks} ${weeks === 1 ? 'Woche' : 'Wochen'} · ${checks} Haken` });
  useRecurrenceAsk.getState().ask({
    title: `„${d.title}“ löschen?`,
    text: ROUTINE_DELETE_TEXT,
    choices,
    initial: choices.some((c) => c.key === 'fromHere') ? 'fromHere' : choices[0].key,
    returnTo: anchor?.el ?? null,
    anchor: anchor?.rect,
    confirmLabel: 'Löschen',
    confirmTone: 'danger',
    keyConfirms: byKey,
    webData: { confirm: 'routineday', confirmways: '1' },
    run: (way) => {
      closeRoutineCard();
      void useAppStore.getState().deleteRoutineDay(d.seriesId, d.key, way === 'fromHere' ? 'endFrom' : way);
    },
  });
}
