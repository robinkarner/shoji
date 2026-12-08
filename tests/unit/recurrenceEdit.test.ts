// r13-w3 (W3 requirements 1 to 6, Abnahme Vitest): every template gives the rule it names (also without a date, on the 31st and on
// 29 February), the custom editor's draft and its checks, „Ab hier“ and „Ganze Routine“ with the series going on, the fields the
// week items follow, „Nur diese Woche“ as moves in the day entries, the title over every section, „Ab hier übernehmen“ from a
// change at the card, and the rule's short line. Dates: 2026-10-09 („today“) is a Friday in 2026-W41.

import { describe, expect, it } from 'vitest';

import type { Item, Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { validateSeries } from '../../src/core/domain/validate';
import {
  dateInputOf,
  draftOf,
  draftOfSeries,
  draftPattern,
  monthChoices,
  parseDateInput,
  ruleEditOfDraft,
  ruleLabel,
  seriesSummary,
} from '../../src/core/recurrence/editor';
import {
  editFromCardChange,
  editSeries,
  editSeriesWide,
  followFieldsOf,
  followItems,
  hereOf,
  retitleSections,
  weekTimeMoves,
} from '../../src/core/recurrence/editSeries';
import { occurrences } from '../../src/core/recurrence/pattern';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { splitSeries } from '../../src/core/recurrence/splitSeries';
import { newSeriesPlan, type RecurrencePattern, repeatAnchor, repeatTemplates, templatePattern } from '../../src/core/recurrence/templates';

const T = Date.UTC(2026, 9, 9, 10, 0, 0);
const TODAY = '2026-10-09';
const W41 = '2026-W41';

const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Laufen', columnId: 'c1', week: W41, sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-05', createdAt: T, updatedAt: T, ...over });
const keys = (secs: Recurrence[], from: string, to: string) => occurrences(secs, from, to).map((o) => o.key);

describe('templates (W3 requirement 1, WDH-09)', () => {
  const dated = item({ date: TODAY });
  const table: [string, string, Partial<Recurrence>][] = [
    ['daily', 'Täglich', { unit: 'day', every: 1, from: TODAY }],
    ['workdays', 'Jeden Werktag (Mo–Fr)', { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5], from: TODAY }],
    ['weekly', 'Wöchentlich am Freitag', { unit: 'week', every: 1, weekdays: [5], from: TODAY }],
    ['biweekly', 'Alle 2 Wochen am Freitag', { unit: 'week', every: 2, weekdays: [5], from: TODAY }],
    ['monthly', 'Monatlich am 9.', { unit: 'month', every: 1, monthBy: 'day', from: TODAY }],
    ['yearly', 'Jährlich am 9. Oktober', { unit: 'year', every: 1, from: TODAY }],
    ['weekNoDay', 'Jede Woche (ohne festen Tag)', { unit: 'week', every: 1, from: TODAY }],
    ['thisWeekDaily', 'Diese Woche täglich', { unit: 'day', every: 1, from: TODAY, until: '2026-10-11' }],
  ];
  it.each(table)('%s → %s', (key, label, pattern) => {
    const t = repeatTemplates(dated, TODAY).find((x) => x.key === key)!;
    expect(t.label).toBe(label);
    expect(t.pattern).toEqual(pattern);
  });

  it('a dated item lists „Jede Woche (ohne festen Tag)“ among the others, one without a date first', () => {
    expect(repeatTemplates(dated, TODAY).map((t) => t.key)).toEqual(['daily', 'workdays', 'weekly', 'biweekly', 'monthly', 'yearly', 'weekNoDay', 'thisWeekDaily']);
    expect(repeatTemplates(item(), TODAY)[0].key).toBe('weekNoDay');
  });

  it('without a date: today in the current week, else the Monday of its week', () => {
    expect(repeatAnchor(item(), TODAY)).toBe(TODAY);
    expect(repeatAnchor(item({ week: '2026-W43' }), TODAY)).toBe('2026-10-19');
    const later = repeatTemplates(item({ week: '2026-W43' }), TODAY);
    expect(later.find((t) => t.key === 'weekly')).toMatchObject({ label: 'Wöchentlich am Montag', pattern: { weekdays: [1], from: '2026-10-19' } });
    expect(later.find((t) => t.key === 'thisWeekDaily')?.pattern).toEqual({ unit: 'day', every: 1, from: '2026-10-19', until: '2026-10-25' });
  });

  it('on the 31st: months without one are left out (RFC 5545)', () => {
    const t = repeatTemplates(item({ week: '2026-W44', date: '2026-10-31' }), TODAY).find((x) => x.key === 'monthly')!;
    expect(t.label).toBe('Monatlich am 31.');
    expect(keys([sec({ ...t.pattern })], '2026-10-01', '2027-03-31')).toEqual(['2026-10-31', '2026-12-31', '2027-01-31', '2027-03-31']);
  });

  it('on 29 February: only in leap years', () => {
    const t = repeatTemplates(item({ week: '2028-W09', date: '2028-02-29' }), TODAY).find((x) => x.key === 'yearly')!;
    expect(t.label).toBe('Jährlich am 29. Februar');
    expect(keys([sec({ ...t.pattern })], '2028-01-01', '2033-12-31')).toEqual(['2028-02-29', '2032-02-29']);
  });

  it('newSeriesPlan: the item keeps its id (the series id); points and whole weeks take its date and time into the rule', () => {
    const timed = item({ date: TODAY, start: '07:00', end: '07:30', slotId: 'sl', labelId: 'lb' });
    const daily = newSeriesPlan(timed, templatePattern('daily', TODAY), { now: T, counts: true, goal: { target: 30, since: TODAY, atGoal: 'continue' } });
    expect(daily.section).toEqual({ id: 'i1', seriesId: 'i1', title: 'Laufen', columnId: 'c1', slotId: 'sl', labelId: 'lb', counts: true, goal: { target: 30, since: TODAY, atGoal: 'continue' }, unit: 'day', every: 1, from: TODAY, start: '07:00', end: '07:30', createdAt: T, updatedAt: T });
    expect(daily.itemAfter).toEqual({ recurrenceId: 'i1', date: undefined, timeRangeId: undefined, start: undefined, end: undefined });
    const weekly = newSeriesPlan(timed, templatePattern('weekly', TODAY), { now: T });
    expect(weekly.itemAfter).toEqual({ recurrenceId: 'i1' });
    expect(weekly.section).toMatchObject({ weekdays: [5], start: '07:00', end: '07:30' });
    const noDay = newSeriesPlan(timed, templatePattern('weekNoDay', TODAY), { now: T });
    expect(noDay.section.start).toBeUndefined();
    expect(noDay.itemAfter).toMatchObject({ date: undefined, start: undefined });
    // without a date the item takes the day the pattern gives it; an appointment never counts (W-E12)
    expect(newSeriesPlan(item(), templatePattern('weekly', TODAY), { now: T }).itemAfter).toEqual({ recurrenceId: 'i1', date: TODAY, timeRangeId: undefined, start: undefined, end: undefined });
    expect(newSeriesPlan(item({ kind: 'event' }), templatePattern('daily', TODAY), { now: T, counts: true }).section.counts).toBeUndefined();
  });

  it('the start is the first due day from the chosen one; a start in another week takes the item there (it never goes)', () => {
    // weekly on Mo and Mi from Friday: next Monday, the item to KW 42 (points: no date)
    const monWed = newSeriesPlan(item({ date: TODAY }), { unit: 'week', every: 1, weekdays: [1, 3], from: TODAY }, { now: T });
    expect(monWed.section.from).toBe('2026-10-12');
    expect(monWed.itemAfter).toMatchObject({ week: '2026-W42', date: undefined });
    // „Jeden Werktag“ from a Saturday: Monday after it
    const sat = newSeriesPlan(item({ date: '2026-10-10' }), templatePattern('workdays', '2026-10-10'), { now: T });
    expect(sat.section.from).toBe('2026-10-12');
    // monthly from a chosen day in a later week: that day, the item with it
    const later = newSeriesPlan(item(), { unit: 'month', every: 1, monthBy: 'day', from: '2026-10-28' }, { now: T });
    expect(later.itemAfter).toMatchObject({ week: '2026-W44', date: '2026-10-28' });
    // a whole-week pattern is due in the start's own week
    expect(newSeriesPlan(item(), templatePattern('weekNoDay', TODAY), { now: T }).itemAfter).toEqual({ recurrenceId: 'i1' });
  });
});

describe('the custom editor (W3 requirement 2)', () => {
  it('a draft goes back to its pattern; „x-mal pro Woche“ every week, no weekday', () => {
    const d = draftOf(templatePattern('weekly', TODAY));
    expect(d).toMatchObject({ unit: 'week', weekMode: 'days', weekdays: [5], endMode: 'never' });
    expect(draftPattern({ ...d, weekdays: [5, 1, 3] })).toEqual({ pattern: { unit: 'week', every: 1, weekdays: [1, 3, 5], from: TODAY }, counts: false });
    expect(draftPattern({ ...d, every: 4, weekMode: 'times', timesPerWeek: 3 })).toEqual({ pattern: { unit: 'week', every: 1, timesPerWeek: 3, from: TODAY }, counts: false });
    expect(draftPattern({ ...d, weekMode: 'noDay', every: 2 })).toEqual({ pattern: { unit: 'week', every: 2, from: TODAY }, counts: false });
    expect(draftPattern({ ...d, endMode: 'count', count: 12 })).toMatchObject({ pattern: { count: 12 } });
    expect(draftPattern({ ...d, endMode: 'until', until: '2026-12-31' })).toMatchObject({ pattern: { until: '2026-12-31' } });
  });

  it('says why a draft is no rule (nothing is repaired silently)', () => {
    const d = draftOf(templatePattern('weekly', TODAY));
    expect(draftPattern({ ...d, weekdays: [] })).toEqual({ error: 'Mindestens einen Wochentag wählen.' });
    expect(draftPattern({ ...d, every: 13 })).toEqual({ error: '„Alle“ muss 1–12 sein.' });
    expect(draftPattern({ ...d, endMode: 'until', until: '2026-10-01' })).toEqual({ error: 'Das Ende liegt vor dem Beginn.' });
    expect(draftPattern({ ...d, endMode: 'count', count: 0 })).toMatchObject({ error: expect.stringContaining('1–999') });
    expect(draftPattern({ ...d, counts: true, goalOn: true, goalTarget: 1000 })).toMatchObject({ error: expect.stringContaining('Ziel') });
  });

  it('the goal only with „Als Routine zählen“', () => {
    const d = { ...draftOf(templatePattern('daily', TODAY)), goalOn: true, goalTarget: 30 };
    expect(draftPattern(d)).toEqual({ pattern: { unit: 'day', every: 1, from: TODAY }, counts: false });
    expect(draftPattern({ ...d, counts: true, goalBy: '2026-12-31', goalAt: 'end' })).toEqual({ pattern: { unit: 'day', every: 1, from: TODAY }, counts: true, goal: { target: 30, by: '2026-12-31', atGoal: 'end' } });
  });

  it('monthly choices from the start: „am letzten …“ only on the last such weekday', () => {
    expect(monthChoices('2026-10-28').map((c) => c.label)).toEqual(['am 28.', 'am 4. Mittwoch', 'am letzten Mittwoch']);
    expect(monthChoices('2026-10-09').map((c) => c.label)).toEqual(['am 9.', 'am 2. Freitag']);
  });

  it('dates as typed: 28.10.2026, 28.10.26, 28.10., ISO; no 31.04.', () => {
    expect(parseDateInput('28.10.2026', TODAY)).toBe('2026-10-28');
    expect(parseDateInput('28.10.26', TODAY)).toBe('2026-10-28');
    expect(parseDateInput('3.1.', TODAY)).toBe('2026-01-03');
    expect(parseDateInput('2026-10-28', TODAY)).toBe('2026-10-28');
    expect(parseDateInput('31.04.2026', TODAY)).toBeUndefined();
    expect(parseDateInput('morgen', TODAY)).toBeUndefined();
    expect(dateInputOf('2026-01-03')).toBe('03.01.2026');
  });

  it('an existing series: its values, and only a changed pattern, start or end asks (W-E6, N071 „Nur wo nötig“)', () => {
    const sections = [sec({ until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY, unit: 'week', weekdays: [1, 3, 5], count: 20 })];
    const d = draftOfSeries(sections, TODAY)!;
    // „nach n Mal“ counts the whole series (R13-W3-B4): the 4 days of the first section and the 20 the second one carries
    expect(d).toMatchObject({ unit: 'week', weekdays: [1, 3, 5], from: '2026-10-05', endMode: 'count', count: 24 });
    const same = draftPattern(d);
    expect('pattern' in same && ruleEditOfDraft(d, same.pattern)).toBeUndefined();
    expect(ruleEditOfDraft(d, { ...(same as { pattern: RecurrencePattern }).pattern, weekdays: [2, 4] })).toEqual({ change: { unit: 'week', every: 1, weekdays: [2, 4], timesPerWeek: undefined, monthBy: undefined } });
    expect(ruleEditOfDraft(d, { ...(same as { pattern: RecurrencePattern }).pattern, count: undefined })).toEqual({ change: {}, end: { until: undefined, count: undefined } });
  });

  it('the short line: „Täglich · seit 5.10. · ohne Ende“', () => {
    expect(seriesSummary([sec()], TODAY)).toBe('Täglich · seit 5.10. · ohne Ende');
    expect(seriesSummary([sec({ unit: 'week', weekdays: [5], from: '2026-10-16', until: '2026-12-31' })], TODAY)).toBe('Wöchentlich am Freitag · ab 16.10. · bis 31.12.');
    expect(seriesSummary([sec({ unit: 'month', monthBy: 'lastWeekday', from: '2026-10-28', count: 6 })], TODAY)).toBe('Monatlich am letzten Mittwoch · ab 28.10. · 6 Mal');
    expect(seriesSummary([sec({ until: '2026-10-07', pause: {} })], TODAY)).toBe('Täglich · seit 5.10. · pausiert');
    expect(ruleLabel(sec({ unit: 'week', timesPerWeek: 3 }))).toBe('3× pro Woche');
    expect(ruleLabel(sec({ unit: 'week', every: 2 }))).toBe('Alle 2 Wochen ohne festen Tag');
  });
});

describe('„Ab hier“ and „Ganze Routine“ (W3 requirement 4, W-E6)', () => {
  const daily = sec({ counts: true });
  const days: RecurrenceDay[] = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'].map((k) => ({ id: `s1~${k}`, seriesId: 's1', key: k, doneAt: T, updatedAt: T }));

  it('„Ab hier“ splits at here: a new section of the same series, the streak goes on', () => {
    const before = seriesStats([daily], days, [], TODAY).streak;
    const r = editSeries([daily], 'fromHere', TODAY, { change: { unit: 'day', every: 2 } }, T + 1)!;
    expect(r.put.map((s) => [s.id, s.seriesId, s.from, s.until, s.every])).toEqual([
      ['s1', 's1', '2026-10-05', '2026-10-08', 1],
      ['s1~2026-10-09', 's1', TODAY, undefined, 2],
    ]);
    expect(r.from).toBe(TODAY);
    expect(seriesStats(r.put, days, [], TODAY).streak).toBe(before);
    expect(before).toBe(4);
  });

  it('„Ganze Routine“ changes every section; a start and an end of the series', () => {
    const two = [sec({ until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY, every: 2 })];
    const r = editSeries(two, 'whole', TODAY, { change: { start: '06:00', end: '06:30' }, end: { count: 10 } }, T + 1)!;
    // „nach 10 Mal“ for the series: 4 days in the first section, the last one carries the 6 left (R13-W3-B4)
    expect(r.put.map((s) => [s.id, s.start, s.count])).toEqual([
      ['s1', '06:00', undefined],
      ['s1~2026-10-09', '06:00', 6],
    ]);
    expect(occurrences(r.put, '2026-10-01', '2027-12-31')).toHaveLength(10);
    expect(editSeries([daily], 'whole', TODAY, { change: {}, start: '2026-10-01' }, T + 1)!.put[0].from).toBe('2026-10-01');
  });

  it('„nach n Mal“ is the whole series (R13-W3-B4): after „Ab hier“ line and editor still say 30, a new number becomes the rest', () => {
    const counted = [sec({ from: '2026-09-14', count: 30 })];
    const r = editSeries(counted, 'fromHere', TODAY, { change: { every: 2 } }, T + 1)!;
    // 25 days 14.9.–8.10. in the first section, the 5 left in the second
    expect(r.put.map((s) => s.count)).toEqual([undefined, 5]);
    expect(seriesSummary(r.put, TODAY)).toBe('Alle 2 Tage · seit 14.9. · 30 Mal');
    const d = draftOfSeries(r.put, TODAY)!;
    expect(d).toMatchObject({ endMode: 'count', count: 30 });
    const same = draftPattern(d);
    expect('pattern' in same && ruleEditOfDraft(d, same.pattern)).toBeUndefined();
    // 40 for the series: the second section carries 15
    const more = editSeries(r.put, 'whole', TODAY, { change: {}, end: { count: 40 } }, T + 2)!;
    expect(more.put.map((s) => [s.id, s.count])).toEqual([
      ['s1', undefined],
      ['s1~2026-10-09', 15],
    ]);
    const all = r.put.map((s) => more.put.find((m) => m.id === s.id) ?? s);
    expect(occurrences(all, '2026-09-01', '2027-12-31')).toHaveLength(40);
    // fewer than the series already had: nothing written, the reason in words
    const less = editSeries(r.put, 'whole', TODAY, { change: {}, end: { count: 20 } }, T + 2)!;
    expect(less).toMatchObject({ put: [], remove: [], error: 'Die Serie hatte schon 25 Vorkommen, „nach … Mal“ muss mehr sein' });
    // a week pattern split inside a week: the week counts once (as „Ab hier“ counts it)
    const weeks = splitSeries([sec({ unit: 'week', from: '2026-09-14', count: 10 })], TODAY, { now: T, change: { every: 2 } })!;
    expect(weeks.map((s) => s.count)).toEqual([undefined, 7]);
    expect(seriesSummary(weeks, TODAY)).toBe('Alle 2 Wochen ohne festen Tag · seit 14.9. · 10 Mal');
  });

  it('a split counted series keeps „nach 30 Mal“ when only its start or its whole pattern changes (R13-W3-B7)', () => {
    const split = editSeries([sec({ from: '2026-09-14', count: 30 })], 'fromHere', TODAY, { change: { every: 2 } }, T + 1)!.put;
    const after = (r: ReturnType<typeof editSeries>) => {
      const rows = new Map(split.map((s) => [s.id, s] as const));
      for (const p of r!.put) rows.set(p.id, p);
      for (const id of r!.remove) rows.delete(id);
      return [...rows.values()];
    };
    const total = (r: ReturnType<typeof editSeries>) => {
      expect(r!.error).toBeUndefined();
      return occurrences(after(r), '2026-08-01', '2028-12-31').length;
    };
    // a later start inside the first section, an earlier one: the second section carries a new rest
    const later = editSeries(split, 'whole', TODAY, { change: {}, start: '2026-09-20' }, T + 2);
    expect(total(later)).toBe(30);
    expect(seriesSummary(after(later), TODAY)).toBe('Alle 2 Tage · seit 20.9. · 30 Mal');
    const earlier = editSeries(split, 'whole', TODAY, { change: {}, start: '2026-09-12' }, T + 2);
    expect(total(earlier)).toBe(30);
    // 27 days 12.9.–8.10., the 3 left in the second section
    expect(after(earlier).map((s) => s.count)).toEqual([undefined, 3]);
    // „Ganze Routine“ with a new rhythm: every 3 days in both sections, still 30 in all
    const whole = editSeries(split, 'whole', TODAY, { change: { every: 3 } }, T + 2);
    expect(total(whole)).toBe(30);
    expect(seriesSummary(after(whole), TODAY)).toBe('Alle 3 Tage · seit 14.9. · 30 Mal');
    // „Ab hier“ hands the rest on as before
    expect(total(editSeries(split, 'fromHere', '2026-10-15', { change: { every: 3 } }, T + 2))).toBe(30);
    // a start so early that the series had 30 before the second section: the known reason, nothing written
    const tooEarly = editSeries(split, 'whole', TODAY, { change: {}, start: '2026-09-01' }, T + 2)!;
    expect(tooEarly).toMatchObject({ put: [], error: 'Die Serie hatte schon 38 Vorkommen, „nach … Mal“ muss mehr sein' });
  });

  it('a later start of the whole series past its first section (R13-W3-B5): the governing section starts there, the ones before fall away', () => {
    const two = [sec({ from: '2026-09-14', until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY, every: 2 })];
    const r = editSeries(two, 'whole', TODAY, { change: {}, start: '2026-10-20' }, T + 1)!;
    expect(r.error).toBeUndefined();
    expect(r.remove).toEqual(['s1~2026-10-09']);
    // the first section keeps its id (the series id) and takes the rule of the one it replaces
    expect(r.put.map((s) => [s.id, s.from, s.until ?? null, s.every])).toEqual([['s1', '2026-10-20', null, 2]]);
    expect(r.from).toBe('2026-10-20');
    expect(validateSeries(r.put)).toEqual([]);
    expect(keys(r.put, '2026-10-01', '2026-10-26')).toEqual(['2026-10-20', '2026-10-22', '2026-10-24', '2026-10-26']);
    // a start inside the first section changes only its start, as before
    const inside = editSeries(two, 'whole', TODAY, { change: {}, start: '2026-09-21' }, T + 1)!;
    expect(inside.remove).toEqual([]);
    expect(inside.put.map((s) => [s.id, s.from, s.until ?? null])).toEqual([
      ['s1', '2026-09-21', '2026-10-08'],
      ['s1~2026-10-09', TODAY, null],
    ]);
    // a start in a pause: the series begins with the section after it, on that one's own start
    const paused = [sec({ from: '2026-09-14', until: '2026-10-04', pause: {} }), sec({ id: 's1~2026-10-12', from: '2026-10-12', every: 3 })];
    const p = editSeries(paused, 'whole', TODAY, { change: {}, start: '2026-10-07' }, T + 1)!;
    expect(p.put.map((s) => [s.id, s.from, s.every, s.pause ?? null])).toEqual([['s1', '2026-10-12', 3, null]]);
    expect(p.remove).toEqual(['s1~2026-10-12']);
    // a counted series keeps its „nach n Mal“ (25 + 5): all 30 from the new start
    const counted = [sec({ from: '2026-09-14', until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY, every: 2, count: 5 })];
    const c = editSeries(counted, 'whole', TODAY, { change: {}, start: '2026-10-20' }, T + 1)!;
    expect(c.put.map((s) => [s.id, s.from, s.count])).toEqual([['s1', '2026-10-20', 30]]);
    // three sections, the start in the third: the two before it fall away
    const three = [...two.slice(0, 1), sec({ id: 's1~2026-10-09', from: TODAY, until: '2026-10-15', every: 2 }), sec({ id: 's1~2026-10-16', from: '2026-10-16', unit: 'week', weekdays: [1] })];
    const t = editSeries(three, 'whole', TODAY, { change: {}, start: '2026-10-21' }, T + 1)!;
    expect(t.remove).toEqual(['s1~2026-10-09', 's1~2026-10-16']);
    expect(t.put.map((s) => [s.id, s.from, s.unit, s.weekdays])).toEqual([['s1', '2026-10-21', 'week', [1]]]);
  });

  it('a later start „Ab hier“ begins the new rule there, its rhythm from that day', () => {
    const monthly = sec({ unit: 'month', monthBy: 'day', from: '2026-09-28' });
    const r = editSeries([monthly], 'fromHere', TODAY, { change: {}, start: '2026-11-05' }, T + 1)!;
    expect(r.put.map((s) => [s.from, s.until])).toEqual([
      ['2026-09-28', '2026-11-04'],
      ['2026-11-05', undefined],
    ]);
    expect(keys(r.put, '2026-09-01', '2027-01-31')).toEqual(['2026-09-28', '2026-10-28', '2026-11-05', '2026-12-05', '2027-01-05']);
  });

  it('a whole-week pattern takes no time; a paused series keeps its pause and takes the end after it', () => {
    const timed = sec({ start: '07:00', end: '07:30' });
    const r = editSeries([timed], 'fromHere', TODAY, { change: { unit: 'week', every: 1, weekdays: undefined } }, T + 1)!;
    expect(r.put[1]).toMatchObject({ unit: 'week' });
    expect(r.put[1].start).toBeUndefined();
    const paused = sec({ until: '2026-10-07', pause: {} });
    expect(editSeries([paused], 'whole', TODAY, { change: {}, end: { until: '2026-12-31' } }, T + 1)!.put[0]).toMatchObject({ until: '2026-10-07', pause: { restUntil: '2026-12-31' } });
  });

  it('splitSeries `startOn`: the new section starts there, nothing due in between', () => {
    const monthly = sec({ unit: 'month', monthBy: 'day', from: '2026-09-28' });
    const rows = splitSeries([monthly], '2026-10-28', { now: T, startOn: '2026-10-30' })!;
    expect(rows.map((s) => [s.from, s.until])).toEqual([
      ['2026-09-28', '2026-10-27'],
      ['2026-10-30', undefined],
    ]);
    expect(splitSeries([monthly], '2026-10-28', { now: T, startOn: '2026-10-20' })).toBeUndefined();
  });

  it('here: today in the current week, else the first due day of its week', () => {
    const weekly = [sec({ unit: 'week', weekdays: [3, 5] })];
    expect(hereOf(weekly, { id: 's1~2026-W41', week: W41 }, TODAY)).toBe(TODAY);
    expect(hereOf(weekly, { id: 's1~2026-W43', week: '2026-W43' }, TODAY)).toBe('2026-10-21');
  });

  it('series-wide fields without a question: counting and the goal on every section, no goal without counting', () => {
    const two = [sec({ until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY })];
    const on = editSeriesWide(two, { counts: true, goal: { target: 30, since: TODAY, atGoal: 'continue' } }, T + 1);
    expect(on.map((s) => [s.counts, s.goal?.target])).toEqual([
      [true, 30],
      [true, 30],
    ]);
    expect(editSeriesWide(on, { counts: false }, T + 2).map((s) => [s.counts, s.goal])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(editSeriesWide(two, { counts: undefined }, T + 1)).toEqual([]);
  });

  it('the title belongs to the series: every section that differs', () => {
    const two = [sec({ until: '2026-10-08' }), sec({ id: 's1~2026-10-09', from: TODAY, title: 'Gehen' })];
    expect(retitleSections(two, 'Gehen', T + 1).map((s) => s.id)).toEqual(['s1']);
  });
});

describe('the week items follow (W-E6: also ones moved by hand; note and checks stay)', () => {
  const weekly = sec({ unit: 'week', weekdays: [3], start: '18:00', end: '19:00' });
  const wi = (week: string, over: Partial<Item> = {}): Item => item({ id: `s1~${week}`, week, recurrenceId: 's1', ...over });

  it('a new weekday and column from a week on: the day goes back to the pattern, the moved week back to its own, the note stays', () => {
    const items = [
      wi('2026-W40', { date: '2026-09-30', start: '18:00', end: '19:00', doneAt: T }),
      wi('2026-W41', { date: '2026-10-09', start: '18:00', end: '19:00', note: 'Halle 2' }),
      wi('2026-W42', { week: '2026-W43', date: '2026-10-21', start: '18:00', end: '19:00' }),
      item({ id: 'x', week: '2026-W42', columnId: 'c2', sortKey: 'a0' }),
    ];
    const edit = { change: { columnId: 'c2', weekdays: [4] as Recurrence['weekdays'] } };
    const r = editSeries([weekly], 'fromHere', '2026-10-05', edit, T + 1)!;
    const patches = followItems(r.put, items, W41, followFieldsOf(edit), { now: T + 1 });
    expect(patches.map((p) => [p.itemId, p.after.columnId, p.after.date, p.after.week])).toEqual([
      ['s1~2026-W41', 'c2', '2026-10-08', undefined],
      ['s1~2026-W42', 'c2', '2026-10-15', '2026-W42'],
    ]);
    expect(patches[0].after.note).toBeUndefined();
    // a new cell: the end of it (after „x“)
    expect(patches[1].after.sortKey! > 'a0').toBe(true);
  });

  it('to an appointment the check goes (U-E10); a time follows only where there is a day', () => {
    const items = [wi('2026-W41', { date: '2026-10-07', start: '18:00', end: '19:00', doneAt: T })];
    const edit = { change: { kind: 'event' as const, start: '20:00', end: '21:00' } };
    const patches = followItems([{ ...weekly, kind: 'event', start: '20:00', end: '21:00' }], items, undefined, followFieldsOf(edit), { now: T + 1 });
    expect(patches[0].after).toMatchObject({ kind: 'event', doneAt: undefined, start: '20:00', end: '21:00' });
    expect('doneAt' in patches[0].after).toBe(true);
  });

  it('„Nur diese Woche“ of a week with points: a move on every due day of the week, none where the rule already says it', () => {
    const daily = sec({ start: '07:00', end: '07:30' });
    const moves = weekTimeMoves([daily], [], W41, { start: '08:00', end: '08:30' }, T + 1);
    expect(moves.map((d) => [d.key, d.movedStart, d.movedEnd])).toEqual(['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', TODAY, '2026-10-10', '2026-10-11'].map((k) => [k, '08:00', '08:30']));
    expect(weekTimeMoves([daily], [], W41, { start: '07:00', end: '07:30' }, T + 1)).toEqual([]);
    const back = weekTimeMoves([daily], moves, W41, { start: '07:00', end: '07:30' }, T + 2);
    expect(back).toHaveLength(7);
    expect(back[0].movedStart).toBeUndefined();
  });
});

describe('„Ab hier übernehmen“ (W3 requirement 6)', () => {
  const weekly = sec({ unit: 'week', weekdays: [3], from: '2026-09-02' });
  const wi = item({ id: 's1~2026-W41', recurrenceId: 's1', date: '2026-10-07' });

  it('a column, compartment and time as they are now', () => {
    expect(editFromCardChange([weekly], wi, { ...wi, columnId: 'c2', slotId: 'sl' }, TODAY)).toEqual({ edit: { change: { columnId: 'c2', slotId: 'sl' } }, at: TODAY });
    expect(editFromCardChange([weekly], wi, { ...wi, start: '18:00', end: '19:00' }, TODAY)?.edit.change).toEqual({ timeRangeId: undefined, start: '18:00', end: '19:00' });
  });

  it('a day: a weekly pattern takes the new weekday from the earliest day it touches; a monthly one its new rhythm', () => {
    expect(editFromCardChange([weekly], wi, { ...wi, date: '2026-10-08' }, TODAY)).toEqual({ edit: { change: { weekdays: [4] } }, at: '2026-10-07' });
    const monthly = sec({ unit: 'month', monthBy: 'day', from: '2026-09-07' });
    expect(editFromCardChange([monthly], wi, { ...wi, date: '2026-10-08' }, TODAY)).toEqual({ edit: { change: {}, startOn: '2026-10-08' }, at: '2026-10-07' });
    expect(editFromCardChange([monthly], wi, { ...wi, date: undefined }, TODAY)).toBeUndefined();
    // a week with points changes no day here
    expect(editFromCardChange([sec()], wi, { ...wi, date: '2026-10-08' }, TODAY)).toBeUndefined();
  });
});

describe('edge cases of the editor and the edits (coverage of the branches)', () => {
  it('drafts: the shown section, the end after a pause, an empty series', () => {
    expect(draftOfSeries([], TODAY)).toBeUndefined();
    // the 3 days before the pause and the 5 after it (R13-W3-B4)
    const paused = [sec({ until: '2026-10-07', pause: { restCount: 5 } })];
    expect(draftOfSeries(paused, TODAY)).toMatchObject({ endMode: 'count', count: 8 });
    expect(draftOf({ unit: 'month', every: 1, monthBy: 'weekday', from: TODAY, until: '2026-12-31' })).toMatchObject({ weekMode: 'days', weekdays: [5], monthBy: 'weekday', endMode: 'until' });
    expect(draftOf({ unit: 'week', every: 1, timesPerWeek: 2, from: TODAY })).toMatchObject({ weekMode: 'times', timesPerWeek: 2 });
  });

  it('draftPattern: every reason, and „am letzten …“ only on the last such weekday', () => {
    const d = draftOf(templatePattern('weekly', TODAY));
    expect(draftPattern({ ...d, from: 'x' })).toMatchObject({ error: expect.stringContaining('Beginn') });
    expect(draftPattern({ ...d, weekMode: 'times', timesPerWeek: 8 })).toMatchObject({ error: expect.stringContaining('1–7') });
    expect(draftPattern({ ...d, endMode: 'until', until: 'x' })).toMatchObject({ error: expect.stringContaining('Ende') });
    expect(draftPattern({ ...d, counts: true, goalOn: true, goalBy: 'x' })).toMatchObject({ error: expect.stringContaining('bis') });
    const m = { ...d, unit: 'month' as const, monthBy: 'lastWeekday' as const };
    expect(draftPattern(m)).toMatchObject({ pattern: { monthBy: 'weekday' } });
    expect(draftPattern({ ...m, from: '2026-10-28' })).toMatchObject({ pattern: { monthBy: 'lastWeekday' } });
  });

  it('ruleEditOfDraft: a new start, a monthly „by“, nothing from a broken draft', () => {
    const d = draftOf({ unit: 'month', every: 1, monthBy: 'day', from: TODAY });
    expect(ruleEditOfDraft(d, { unit: 'month', every: 1, monthBy: 'day', from: '2026-10-12' })).toEqual({ change: {}, start: '2026-10-12' });
    expect(ruleEditOfDraft(d, { unit: 'month', every: 1, monthBy: 'weekday', from: TODAY })?.change).toMatchObject({ monthBy: 'weekday' });
    expect(ruleEditOfDraft({ ...d, every: 0 }, { unit: 'month', every: 1, from: TODAY })).toBeUndefined();
  });

  it('dates and labels', () => {
    expect(parseDateInput('12.13.2026', TODAY)).toBeUndefined();
    expect(parseDateInput('0.10.2026', TODAY)).toBeUndefined();
    expect(seriesSummary([sec({ from: '2025-03-01' })], TODAY)).toBe('Täglich · seit 1.3.2025 · ohne Ende');
    expect(seriesSummary([], TODAY)).toBe('');
    expect(ruleLabel(sec({ unit: 'week', weekdays: [1, 2, 3, 4, 5] }))).toBe('Jeden Werktag');
    expect(ruleLabel(sec({ unit: 'week', weekdays: [1, 2, 3, 4, 5, 6, 7] }))).toBe('Jeden Tag');
    expect(ruleLabel(sec({ unit: 'week', every: 2, weekdays: [1, 3] }))).toBe('Alle 2 Wochen Mo, Mi');
    expect(ruleLabel(sec({ unit: 'week', weekdays: [5] }))).toBe('Wöchentlich am Freitag');
    expect(ruleLabel(sec({ unit: 'week' }))).toBe('Jede Woche ohne festen Tag');
    expect(ruleLabel(sec({ unit: 'month', every: 3, monthBy: 'weekday', from: '2026-10-28' }))).toBe('Alle 3 Monate am 4. Mittwoch');
    expect(ruleLabel(sec({ unit: 'year', every: 2, from: '2026-10-28' }))).toBe('Alle 2 Jahre am 28. Oktober');
    expect(ruleLabel(sec({ every: 3 }))).toBe('Alle 3 Tage');
  });

  it('editSeries: „Ab hier“ in a pause changes the next section; a start before here moves the series; a paused end by count', () => {
    const two = [sec({ until: '2026-10-07', pause: {} }), sec({ id: 's1~2026-10-12', from: '2026-10-12' })];
    const r = editSeries(two, 'fromHere', TODAY, { change: { every: 2 } }, T + 1)!;
    expect(r.put.map((s) => [s.id, s.every])).toEqual([['s1~2026-10-12', 2]]);
    const moved = editSeries([sec()], 'fromHere', TODAY, { change: {}, start: '2026-10-01' }, T + 1)!;
    expect(moved.put.map((s) => s.from)).toEqual(['2026-10-01']);
    // „nach 4 Mal“ for the series: 3 days before the pause, 1 after it (R13-W3-B4)
    expect(editSeries([sec({ until: '2026-10-07', pause: {} })], 'whole', TODAY, { change: {}, end: { count: 4 } }, T + 1)!.put[0].pause).toEqual({ restCount: 1 });
    expect(editSeries([], 'whole', TODAY, { change: {} }, T)).toBeUndefined();
    // here in a week without an occurrence: its Monday
    expect(hereOf([sec({ unit: 'month', monthBy: 'day', from: '2026-09-28' })], { id: 's1~2026-W43', week: '2026-W43' }, TODAY)).toBe('2026-10-19');
  });

  it('followItems: compartment by the column, label, a time range; nothing without a section', () => {
    const slots = { slots: [{ id: 'mo', label: 'Montag', weekday: 1 }] } as never;
    const weekly = sec({ unit: 'week', weekdays: [1], labelId: 'lb', timeRangeId: 'tr' });
    const it1 = item({ id: 's1~2026-W41', recurrenceId: 's1', date: '2026-10-07', slotId: 'x' });
    const fields = followFieldsOf({ change: { labelId: 'lb', weekdays: [1] } });
    const p = followItems([weekly], [it1], undefined, fields, { now: T, slotsOf: () => slots });
    expect(p[0].after).toMatchObject({ labelId: 'lb', date: '2026-10-05', timeRangeId: 'tr' });
    expect(followItems([], [it1], undefined, fields, { now: T })).toEqual([]);
    expect(followFieldsOf({ change: { slotId: 'a' } })).toEqual(new Set(['slot']));
  });

  it('weekTimeMoves: a time range, an entry that already says it', () => {
    const daily = sec();
    const moves = weekTimeMoves([daily], [], W41, { timeRangeId: 'tr' }, T);
    expect(moves[0]).toMatchObject({ movedTimeRangeId: 'tr' });
    expect(weekTimeMoves([daily], moves, W41, { timeRangeId: 'tr' }, T + 1)).toEqual([]);
    expect(weekTimeMoves([], [], W41, {}, T)).toEqual([]);
  });

  it('editFromCardChange: a compartment alone, a day for a week without one, a day taken from a weekly pattern, a time range', () => {
    const weekly = sec({ unit: 'week', weekdays: [3], from: '2026-09-02', start: '18:00', end: '19:00' });
    const wi = item({ id: 's1~2026-W41', recurrenceId: 's1', date: '2026-10-07' });
    expect(editFromCardChange([weekly], wi, { ...wi, slotId: 'mo' }, TODAY)?.edit.change).toEqual({ slotId: 'mo' });
    expect(editFromCardChange([weekly], wi, { ...wi, date: undefined }, TODAY)?.edit.change).toEqual({ weekdays: undefined, timeRangeId: undefined, start: undefined, end: undefined });
    const noDay = sec({ unit: 'week', from: '2026-09-02' });
    const wn = item({ id: 's1~2026-W41', recurrenceId: 's1' });
    expect(editFromCardChange([noDay], wn, { ...wn, date: '2026-10-08' }, TODAY)?.edit.change).toEqual({ weekdays: [4] });
    expect(editFromCardChange([weekly], wi, { ...wi, timeRangeId: 'tr' }, TODAY)?.edit.change).toEqual({ timeRangeId: 'tr', start: undefined, end: undefined });
    expect(editFromCardChange([weekly], wi, { ...wi }, TODAY)).toBeUndefined();
    expect(editFromCardChange([], wi, { ...wi, slotId: 'x' }, TODAY)).toBeUndefined();
  });
});
