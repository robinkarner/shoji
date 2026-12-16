// r13-g27 (G27-E2, G27-E3): the date picker's text field as its preview line (typedPreview), the field's text (dateFieldText) and
// the quick choices without the days the caller does not allow.

import { describe, expect, it } from 'vitest';

import { dateFieldText, quickChoices } from '../../src/core/domain/datePick';
import { MONTH_MISSING_TEXT, NO_DATE_TEXT, typedPreview, type TypedContext } from '../../src/core/domain/dateQuery';

// Friday 9 October 2026 (KW 41), the day of the app's seed
const TODAY = '2026-10-09';
const ctx = (over: Partial<TypedContext> = {}): TypedContext => ({ today: TODAY, mode: 'day', initial: '9.10.2026', ...over });

describe('dateFieldText', () => {
  it('the day as the trigger shows it, without the weekday and without leading zeros', () => {
    expect(dateFieldText('2026-10-09')).toBe('9.10.2026');
    expect(dateFieldText('2026-10-28')).toBe('28.10.2026');
    expect(dateFieldText('2027-01-03')).toBe('3.1.2027');
  });
});

describe('typedPreview (G27-E2)', () => {
  it('as opened: unchanged (blank), also with blanks around it', () => {
    expect(typedPreview('9.10.2026', ctx())).toEqual({ kind: 'unchanged' });
    expect(typedPreview('  9.10.2026 ', ctx())).toEqual({ kind: 'unchanged' });
    expect(typedPreview('', ctx({ initial: '' }))).toEqual({ kind: 'unchanged' });
  });

  it('a recognised day: what Enter takes, in words with the week', () => {
    expect(typedPreview('morgen', ctx())).toEqual({ kind: 'pick', value: { date: '2026-10-10' }, text: 'Samstag, 10. Oktober 2026 · KW 41' });
    expect(typedPreview('28.10.', ctx())).toEqual({ kind: 'pick', value: { date: '2026-10-28' }, text: 'Mittwoch, 28. Oktober 2026 · KW 44' });
    expect(typedPreview('kw 46', ctx())).toEqual({ kind: 'pick', value: { date: '2026-11-09' }, text: 'Montag, 9. November 2026 · KW 46' });
  });

  it('nothing is guessed: an unknown or half entry is an error with its reason', () => {
    expect(typedPreview('15', ctx())).toEqual({ kind: 'error', text: MONTH_MISSING_TEXT });
    expect(typedPreview('bald', ctx())).toEqual({ kind: 'error', text: NO_DATE_TEXT });
    expect(typedPreview('31.4.', ctx())).toEqual({ kind: 'error', text: 'Den 31.4. gibt es nicht.' });
  });

  it('emptied where a date is needed: blank, no error; where none is allowed: „Ohne Datum“ (or the caller’s words)', () => {
    expect(typedPreview('  ', ctx())).toEqual({ kind: 'empty' });
    expect(typedPreview('', ctx({ allowNone: true }))).toEqual({ kind: 'pick', value: { none: true }, text: 'Ohne Datum' });
    expect(typedPreview('offen', ctx({ allowNone: true, noneLabel: 'Offen' }))).toEqual({ kind: 'pick', value: { none: true }, text: 'Offen' });
  });

  it('an end: its start is the earliest day of a typed year, an earlier day is an error', () => {
    // start 14.11.2026: „3.1.“ is the coming January, „1.11.“ (no year) the next November, „1.11.2026“ before the start
    const end = ctx({ rangeFrom: '2026-11-14' });
    expect(typedPreview('3.1.', end)).toMatchObject({ kind: 'pick', value: { date: '2027-01-03' } });
    expect(typedPreview('1.11.', end)).toMatchObject({ kind: 'pick', value: { date: '2027-11-01' } });
    expect(typedPreview('1.11.2026', end)).toEqual({ kind: 'error', text: 'Frühestens Sa, 14.11.2026.' });
    // a min later than the start wins
    expect(typedPreview('20.11.2026', ctx({ rangeFrom: '2026-11-14', min: '2026-11-30' }))).toEqual({ kind: 'error', text: 'Frühestens Mo, 30.11.2026.' });
  });

  it('a day the caller does not allow is an error with its reason', () => {
    const weekend = (d: string) => (['2026-10-10', '2026-10-11'].includes(d) ? 'Wochenende' : undefined);
    expect(typedPreview('morgen', ctx({ disabled: weekend }))).toEqual({ kind: 'error', text: 'Nicht wählbar – wochenende.' });
    expect(typedPreview('10.10.', ctx({ disabled: () => 'vor Beginn' }))).toEqual({ kind: 'error', text: 'Nicht wählbar – vor Beginn.' });
    expect(typedPreview('12.10.', ctx({ disabled: weekend }))).toMatchObject({ kind: 'pick', value: { date: '2026-10-12' } });
  });

  it('week mode previews the week', () => {
    expect(typedPreview('46', ctx({ mode: 'week' }))).toEqual({ kind: 'pick', value: { week: '2026-W46' }, text: 'KW 46 · 9.–15. Nov 2026' });
  });

  it('the limits apply to what is typed', () => {
    expect(typedPreview('5.10.2026', ctx({ min: '2026-10-09' }))).toEqual({ kind: 'error', text: 'Frühestens Fr, 9.10.2026.' });
    expect(typedPreview('übermorgen', ctx({ max: '2026-10-10' }))).toEqual({ kind: 'error', text: 'Spätestens Sa, 10.10.2026.' });
  });
});

describe('quickChoices without the days the caller does not allow (r13-g27)', () => {
  it('a blocked day is left out like one outside min/max', () => {
    const noTomorrow = (d: string) => (d === '2026-10-10' ? 'belegt' : undefined);
    expect(quickChoices('start', { today: TODAY, disabled: noTomorrow }).map((c) => c.key)).toEqual(['today', 'nextMonday', 'in1Week', 'in2Weeks']);
    // „Ohne Datum“ is no day: it stays
    expect(quickChoices('deadline', { today: TODAY, disabled: () => 'nein' }).map((c) => c.key)).toEqual(['none']);
  });

  it('an end counts from its start; nothing lies before it', () => {
    const before = (d: string) => (d < '2026-10-14' ? 'vor Beginn' : undefined);
    expect(quickChoices('end', { today: TODAY, from: '2026-10-14', disabled: before }).map((c) => [c.key, 'date' in c.value ? c.value.date : '-'])).toEqual([
      ['long4Weeks', '2026-11-10'],
      ['long3Months', '2027-01-13'],
      ['long6Months', '2027-04-13'],
      ['yearEnd', '2026-12-31'],
    ]);
  });
});
