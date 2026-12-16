// r13-g30 (G30-E1): „week or day“ in the date picker's core – the busy days (datesWithItems: open items other than the item
// itself, in a span), the field's text, and typing: an entry that names a week gives the week, every other one its day; bounds are
// named in the words of the result.

import { describe, expect, it } from 'vitest';

import { datesWithItems, type MarkedItem, quickChoices, weekOrDayFieldText } from '../../src/core/domain/datePick';
import { parseDateQuery, typedPreview } from '../../src/core/domain/dateQuery';

// Friday 9 October 2026 (KW 41), the day of the app's seed
const TODAY = '2026-10-09';
const ctx = { today: TODAY, mode: 'weekOrDay' as const };

describe('datesWithItems', () => {
  const items: MarkedItem[] = [
    { id: 'own', date: '2026-10-14' },
    { id: 'a', date: '2026-10-14' },
    { id: 'b', date: '2026-10-20' },
    { id: 'c', date: '2026-10-20' },
    { id: 'done', date: '2026-10-21', doneAt: 1 },
    { id: 'weekOnly' },
    { id: 'before', date: '2026-09-27' },
    { id: 'after', date: '2026-11-09' },
    { id: 'alone', date: '2026-10-28' },
  ];

  it('marks each day of the span that carries an open item other than the given one, once', () => {
    expect([...datesWithItems(items, '2026-09-28', '2026-11-08', 'alone')].sort()).toEqual(['2026-10-14', '2026-10-20']);
  });

  it('the item alone on its day marks nothing; another open item on the same day does', () => {
    const own = datesWithItems(items, '2026-10-01', '2026-10-31', 'alone');
    expect(own.has('2026-10-28')).toBe(false);
    expect(datesWithItems(items, '2026-10-01', '2026-10-31', 'own').has('2026-10-14')).toBe(true);
  });

  it('a done item and an item without a day mark nothing; both ends of the span count', () => {
    const set = datesWithItems(items, '2026-10-20', '2026-10-21');
    expect([...set]).toEqual(['2026-10-20']);
    expect([...datesWithItems(items, '2026-09-27', '2026-09-27')]).toEqual(['2026-09-27']);
    expect([...datesWithItems(items, '2026-11-09', '2026-11-09')]).toEqual(['2026-11-09']);
  });

  it('R13-G30-B2: an appointment with an old done mark is open (shownDone) and marks its day; a done task does not', () => {
    const marked: MarkedItem[] = [
      { id: 'event', date: '2026-10-22', doneAt: 1, kind: 'event' },
      // a task stores no kind
      { id: 'task', date: '2026-10-23', doneAt: 1 },
    ];
    expect([...datesWithItems(marked, '2026-10-19', '2026-10-25')]).toEqual(['2026-10-22']);
  });

  it('nothing in the span: an empty set; works on any iterable (Object.values of the store)', () => {
    expect(datesWithItems(items, '2027-01-01', '2027-01-31').size).toBe(0);
    const record: Record<string, MarkedItem> = { x: { id: 'x', date: '2027-01-05' } };
    expect([...datesWithItems(Object.values(record), '2027-01-01', '2027-01-31')]).toEqual(['2027-01-05']);
  });
});

describe('weekOrDayFieldText', () => {
  it('the day when there is one, else the week, else nothing', () => {
    expect(weekOrDayFieldText('2026-10-09', '2026-W41')).toBe('9.10.2026');
    expect(weekOrDayFieldText(undefined, '2026-W41')).toBe('KW 41 2026');
    expect(weekOrDayFieldText(undefined, undefined)).toBe('');
  });
});

describe('parseDateQuery in „week or day“', () => {
  it('an entry that names a week gives the week', () => {
    expect(parseDateQuery('kw 46', ctx)).toEqual({ week: '2026-W46' });
    expect(parseDateQuery('46', ctx)).toEqual({ week: '2026-W46' });
    expect(parseDateQuery('KW 7 2027', ctx)).toEqual({ week: '2027-W07' });
    expect(parseDateQuery('46/2027', ctx)).toEqual({ week: '2027-W46' });
    expect(parseDateQuery('nächste Woche', ctx)).toEqual({ week: '2026-W42' });
    expect(parseDateQuery('vorige woche', ctx)).toEqual({ week: '2026-W40' });
    expect(parseDateQuery('in 2 wochen', ctx)).toEqual({ week: '2026-W43' });
  });

  it('every other entry gives its day', () => {
    expect(parseDateQuery('15.11.', ctx)).toEqual({ date: '2026-11-15' });
    expect(parseDateQuery('morgen', ctx)).toEqual({ date: '2026-10-10' });
    expect(parseDateQuery('fr', ctx)).toEqual({ date: '2026-10-09' });
    expect(parseDateQuery('in 3 tagen', ctx)).toEqual({ date: '2026-10-12' });
    expect(parseDateQuery('in 1 monat', ctx)).toEqual({ date: '2026-11-09' });
    expect(parseDateQuery('2027-03-17', ctx)).toEqual({ date: '2027-03-17' });
  });

  it('the errors as in the other modes, nothing guessed', () => {
    expect(parseDateQuery('kw 53 2027', ctx)).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
    expect(parseDateQuery('15.', ctx)).toEqual({ error: 'Monat fehlt – z. B. 15.11.' });
    expect(parseDateQuery('irgendwann', ctx)).toHaveProperty('error');
  });

  it('bounds are named in the words of the result: a week in week words, a day in day words', () => {
    const bounded = { ...ctx, min: '2026-10-07' };
    // KW 41 holds 7.10.: allowed as a week; Monday 5.10. as a day is not
    expect(parseDateQuery('kw 41', bounded)).toEqual({ week: '2026-W41' });
    expect(parseDateQuery('5.10.2026', bounded)).toEqual({ error: 'Frühestens Mi, 7.10.2026.' });
    expect(parseDateQuery('kw 40 2026', bounded)).toEqual({ error: 'Frühestens KW 41 · 5.–11. Okt 2026.' });
  });

  it('the day mode and the week mode stay as they were', () => {
    expect(parseDateQuery('kw 46', { today: TODAY, mode: 'day' })).toEqual({ date: '2026-11-09' });
    expect(parseDateQuery('46', { today: TODAY, mode: 'day' })).toHaveProperty('error');
    expect(parseDateQuery('in 2 wochen', { today: TODAY, mode: 'day' })).toEqual({ date: '2026-10-23' });
    expect(parseDateQuery('15.11.', { today: TODAY, mode: 'week' })).toEqual({ week: '2026-W46' });
    expect(parseDateQuery('morgen', { today: TODAY, mode: 'week' })).toEqual({ week: '2026-W41' });
  });
});

describe('typedPreview in „week or day“', () => {
  it('a week shows its week, a day its day; the unchanged field shows nothing', () => {
    const t = { ...ctx, initial: '7.10.2026' };
    expect(typedPreview('kw 46', t)).toEqual({ kind: 'pick', value: { week: '2026-W46' }, text: 'KW 46 · 9.–15. Nov 2026' });
    expect(typedPreview('15.11.', t)).toEqual({ kind: 'pick', value: { date: '2026-11-15' }, text: 'Sonntag, 15. November 2026 · KW 46' });
    expect(typedPreview('7.10.2026', t)).toEqual({ kind: 'unchanged' });
  });
});

describe('quickChoices weekOrDay', () => {
  it('Heute · Morgen as days, the weeks from last week to in four weeks (relative to today, G25-E6)', () => {
    expect(quickChoices('weekOrDay', { today: TODAY }).map((c) => [c.key, c.value])).toEqual([
      ['today', { date: '2026-10-09' }],
      ['tomorrow', { date: '2026-10-10' }],
      ['lastWeek', { week: '2026-W40' }],
      ['thisWeek', { week: '2026-W41' }],
      ['nextWeek', { week: '2026-W42' }],
      ['in2Weeks', { week: '2026-W43' }],
      ['in4Weeks', { week: '2026-W45' }],
    ]);
  });
});
