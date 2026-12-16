// Changes of a routine that ask first (r13-w3, W3 requirement 4; W-E6 table „Rückfrage“): the section „Wiederholen“ (pattern,
// start, end: „Ab hier · Ganze Routine“; time and „Aufgabe · Termin“: „Nur <Tag> · Ab hier · Ganze Routine“) and every way to the
// kind of a week item (the key K, the menus' „Als Termin“, the detail card, the details' switch – the store hands them over through
// setRecurringKindHandler). „Ab hier“ is chosen; the window says in one sentence what stays. Small changes at the card never ask
// (the toast „Nur diese Woche geändert“ comes from the store). „Wiederholen …“ in the item menus opens the details at the section.

import { weekdayLabel } from '@/core/domain/isoWeek';
import type { KindChoice } from '@/core/domain/itemKind';
import type { Id, Item } from '@/core/domain/types';
import { type EditWay, hereOf, type RuleEdit } from '@/core/recurrence/editSeries';
import { canEndFrom, wholeDeleteCounts } from '@/core/recurrence/exceptions';
import { weekHasPoints } from '@/core/recurrence/face';

import { useAppStore } from './appStore';
import { type RecurrenceAskChoice, setRecurringKindHandler, useRecurrenceAsk, useRepeatRequest } from './recurrenceAsk';
import { NO_DAYS, onlyWayLabel, type RecurringDeleteWay } from './recurrenceSlice';

/** „Mi 28.10.“ */
function dayText(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${weekdayLabel(date)} ${d}.${m}.`;
}

/** The one sentence of the window (W-E6: „das Fenster sagt das in einem Satz“). */
export const RECURRENCE_ASK_TEXT = 'Die geänderten Felder gelten auch für einzeln verschobene Wochen; Notizen, Dokumente und Haken bleiben.';
/** „Als Termin“ (R13-W3-B3): an appointment has no check, so the checks of the week items concerned go (followItems, U-E10). */
export const RECURRENCE_ASK_TEXT_EVENT = 'Die geänderten Felder gelten auch für einzeln verschobene Wochen; Notizen und Dokumente bleiben, Erledigt-Haken entfallen – ein Termin hat keinen.';

/**
 * The ways for `item` (W-E6): „Nur <Tag>“ (its date; a week with points „Nur diese Woche“), „Ab hier“ (with the day it starts) and
 * „Ganze Routine“ – a recurrence that does not count is a „Wiederholung“ (W-E13).
 */
export function wayChoices(item: Pick<Item, 'id' | 'week' | 'date' | 'recurrenceId'>, withOnly: boolean): RecurrenceAskChoice[] {
  const s = useAppStore.getState();
  const sections = item.recurrenceId ? s.seriesSections.get(item.recurrenceId) : undefined;
  if (!sections) return [];
  const here = hereOf(sections, item, s.today);
  const counts = sections.some((r) => r.counts);
  const out: RecurrenceAskChoice[] = [];
  if (withOnly) {
    const points = weekHasPoints(sections, item.week);
    out.push({ key: 'only', label: points || !item.date ? 'Nur diese Woche' : `Nur ${dayText(item.date)}`, hint: 'nur dieses Element' });
  }
  out.push({ key: 'fromHere', label: 'Ab hier', hint: here === s.today ? 'ab heute' : `ab ${dayText(here)}` });
  out.push({ key: 'whole', label: counts ? 'Ganze Routine' : 'Ganze Wiederholung', hint: 'alle Wochen, auch vergangene' });
  return out;
}

/** Where „Ab hier“ starts for `item` (W-E6: today in the current week, else the first due day of its week). */
export function hereFor(item: Pick<Item, 'id' | 'week' | 'recurrenceId'>): string | undefined {
  const s = useAppStore.getState();
  const sections = item.recurrenceId ? s.seriesSections.get(item.recurrenceId) : undefined;
  return sections ? hereOf(sections, item, s.today) : undefined;
}

interface AskOptions {
  title: string;
  onCancel?: () => void;
  returnTo?: HTMLElement | null;
  /** After the chosen way ran (true: it changed something). */
  onDone?: (done: boolean) => void;
  /** The sentence of the window (default RECURRENCE_ASK_TEXT). */
  text?: string;
}

/** Pattern, start or end from the section „Wiederholen“ (W-E6: „Ab hier · Ganze Routine“). */
export function askRuleEdit(itemId: Id, edit: RuleEdit, label: string, opts: AskOptions): void {
  const item = useAppStore.getState().items[itemId];
  const here = item ? hereFor(item) : undefined;
  if (!item?.recurrenceId || !here) return;
  const sid = item.recurrenceId;
  useRecurrenceAsk.getState().ask({
    title: opts.title,
    text: RECURRENCE_ASK_TEXT,
    choices: wayChoices(item, false),
    initial: 'fromHere',
    returnTo: opts.returnTo,
    onCancel: opts.onCancel,
    run: (way) => {
      if (way === 'only') return;
      void useAppStore
        .getState()
        .editRecurrence(sid, way, here, edit, label)
        .then((done) => opts.onDone?.(done));
    },
  });
}

/** Run one of three ways (W-E6: time, „Aufgabe · Termin“). */
function askThreeWays(itemId: Id, opts: AskOptions, only: () => Promise<boolean>, rule: (way: 'fromHere' | 'whole', here: string) => Promise<boolean>): void {
  const item = useAppStore.getState().items[itemId];
  const here = item ? hereFor(item) : undefined;
  if (!item?.recurrenceId || !here) return;
  useRecurrenceAsk.getState().ask({
    title: opts.title,
    text: opts.text ?? RECURRENCE_ASK_TEXT,
    choices: wayChoices(item, true),
    initial: 'fromHere',
    returnTo: opts.returnTo,
    onCancel: opts.onCancel,
    run: (way: EditWay) =>
      void (way === 'only' ? only() : rule(way, here)).then(
        (done) => opts.onDone?.(done),
        () => opts.onDone?.(false),
      ),
  });
}

/** The time of a routine from its section (W-E6: „Nur <Tag> · Ab hier · Ganze Routine“); none = without a time. */
export function askTimeChange(itemId: Id, time: Pick<Item, 'timeRangeId' | 'start' | 'end'>, opts: Partial<AskOptions> = {}): void {
  const label = time.start ? `Uhrzeit ${time.start}–${time.end}` : time.timeRangeId ? 'Zeitbereich gesetzt' : 'Uhrzeit entfernt';
  const change = { timeRangeId: time.timeRangeId, start: time.timeRangeId ? undefined : time.start, end: time.timeRangeId ? undefined : time.end };
  askThreeWays(
    itemId,
    { title: opts.title ?? 'Uhrzeit ändern?', onCancel: opts.onCancel, returnTo: opts.returnTo, onDone: opts.onDone },
    () => useAppStore.getState().setWeekTime(itemId, change, label),
    (way, here) => {
      const sid = useAppStore.getState().items[itemId]?.recurrenceId;
      return sid ? useAppStore.getState().editRecurrence(sid, way, here, { change }, label) : Promise.resolve(false);
    },
  );
}

/** „Aufgabe · Termin“ of a week item (W-E6; also „Als Termin“ from the menus and the detail card, N072). */
export function askKindChange(itemId: Id, choice: KindChoice): void {
  const label = choice === 'event' ? 'Als Termin' : 'Als Aufgabe';
  askThreeWays(
    itemId,
    { title: choice === 'event' ? 'Als Termin?' : 'Als Aufgabe?', text: choice === 'event' ? RECURRENCE_ASK_TEXT_EVENT : RECURRENCE_ASK_TEXT },
    () => useAppStore.getState().setItemKind(itemId, choice, true, { thisItemOnly: true }),
    (way, here) => {
      const sid = useAppStore.getState().items[itemId]?.recurrenceId;
      return sid ? useAppStore.getState().editRecurrence(sid, way, here, { change: { kind: choice === 'event' ? 'event' : undefined } }, label) : Promise.resolve(false);
    },
  );
}

// the store's ways to the kind of a week item ask through here
setRecurringKindHandler(askKindChange);

/** A way of the deletion question (ConfirmDialog's choice rows). */
export interface DeleteWayChoice {
  key: RecurringDeleteWay;
  label: string;
  hint?: string;
}

/**
 * The ways of deleting a week item (r13-w4, W-E6; W4 requirement 5): „Nur <Tag>“ (with points „Nur diese Woche“), „Ab hier
 * beenden“ (only where something stays before „hier“ and something ends after it) and „Ganze Routine“ with the number of weeks and
 * checks it removes. „Ab hier beenden“ is chosen (W-E6 „Vorgewählt ist „Ab hier““), else „Nur <Tag>“. undefined: an item without
 * a rule (the plain question).
 */
export function deleteChoices(itemId: Id): { choices: DeleteWayChoice[]; initial: RecurringDeleteWay } | undefined {
  const s = useAppStore.getState();
  const item = s.items[itemId];
  const sid = item?.recurrenceId;
  const sections = sid ? s.seriesSections.get(sid) : undefined;
  if (!item || !sid || !sections) return undefined;
  const series = { seriesId: sid, sections, days: s.seriesDays.get(sid) ?? NO_DAYS };
  const points = weekHasPoints(sections, item.week);
  const choices: DeleteWayChoice[] = [{ key: 'only', label: onlyWayLabel(sections, item), hint: points ? 'offene Tage ausgelassen, Haken bleiben' : 'nur dieses Element' }];
  const here = hereOf(sections, item, s.today);
  if (canEndFrom(sections, here)) choices.push({ key: 'endFrom', label: 'Ab hier beenden', hint: `${here === s.today ? 'ab heute' : `ab ${dayText(here)}`} · Verlauf bleibt` });
  const { weeks, checks } = wholeDeleteCounts(series, Object.values(s.items));
  const counts = sections.some((r) => r.counts);
  choices.push({ key: 'whole', label: counts ? 'Ganze Routine' : 'Ganze Wiederholung', hint: `${weeks} ${weeks === 1 ? 'Woche' : 'Wochen'} · ${checks} Haken` });
  return { choices, initial: choices.some((c) => c.key === 'endFrom') ? 'endFrom' : 'only' };
}

/** Is the item a week item of a series that still has its rule? */
export function hasRule(item: Pick<Item, 'recurrenceId'>): boolean {
  return !!item.recurrenceId && useAppStore.getState().seriesSections.has(item.recurrenceId);
}

/** The item menus' row (W3 requirement 7): „Wiederholen …“, at a recurrence „Wiederholung bearbeiten …“. */
export function repeatMenuLabel(item: Pick<Item, 'recurrenceId'>): string {
  return hasRule(item) ? 'Wiederholung bearbeiten …' : 'Wiederholen …';
}

/**
 * „Wiederholen …“ (W3 requirement 7): the details open (`open`, the menu's own way to them) at the section „Wiederholen“ – with
 * the templates open, at a recurrence with its editor – once the panel stands open (requirement 8).
 */
export function openRepeat(itemId: Id, open: () => void): void {
  const item = useAppStore.getState().items[itemId];
  if (!item) return;
  useRepeatRequest.getState().request(itemId, hasRule(item) ? 'edit' : 'list');
  open();
}
