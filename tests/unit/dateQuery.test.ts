import { describe, expect, it } from 'vitest';

import {
  DATE_NEEDED_TEXT,
  MONTH_MISSING_TEXT,
  NO_DATE_TEXT,
  parseDateQuery,
  type DateQueryContext,
} from '../../src/core/domain/dateQuery';

// 1.11.2026 is a Sunday in 2026-W44 (G25-E3's example day); 2026 has 53 ISO weeks, 2027 has 52.
const TODAY = '2026-11-01';
const day = (over: Partial<DateQueryContext> = {}): DateQueryContext => ({ today: TODAY, mode: 'day', ...over });
const week = (over: Partial<DateQueryContext> = {}): DateQueryContext => ({ today: TODAY, mode: 'week', ...over });

describe('parseDateQuery: dates (G25-E4)', () => {
  it.each([
    ['28.10.2026', '2026-10-28'],
    ['28.10.26', '2026-10-28'],
    ['28.10.', '2026-10-28'],
    ['28.10', '2026-10-28'],
    ['2026-10-28', '2026-10-28'],
    ['28. Okt', '2026-10-28'],
    ['28 oktober 2026', '2026-10-28'],
    ['28. Okt. 2026', '2026-10-28'],
    ['28.okt.26', '2026-10-28'],
    ['  28 .  10 . 2026 ', '2026-10-28'],
    ['3.1.', '2027-01-03'],
    ['15. Jänner', '2027-01-15'],
    ['15. Januar', '2027-01-15'],
    ['15. Jän', '2027-01-15'],
    ['15. Jän.', '2027-01-15'],
    ['15 jan', '2027-01-15'],
    ['15 Jaenner', '2027-01-15'],
    ['15. JÄN', '2027-01-15'],
    ['1. Mrz', '2027-03-01'],
    ['1. März', '2027-03-01'],
    ['1 maerz', '2027-03-01'],
    ['1. Mär', '2027-03-01'],
    ['1 mar', '2027-03-01'],
    ['5. Februar', '2027-02-05'],
    ['5. Feber', '2027-02-05'],
    ['5 feb', '2027-02-05'],
    ['5. April', '2027-04-05'],
    ['5 apr', '2027-04-05'],
    ['5. Mai', '2026-05-05'],
    ['5. Juni', '2026-06-05'],
    ['5 jun', '2026-06-05'],
    ['5. Juli', '2026-07-05'],
    ['5 jul', '2026-07-05'],
    ['5. August', '2026-08-05'],
    ['5 aug', '2026-08-05'],
    ['5. September', '2026-09-05'],
    ['5. Sept.', '2026-09-05'],
    ['5 sep', '2026-09-05'],
    ['5. November', '2026-11-05'],
    ['5 nov', '2026-11-05'],
    ['5. Dezember', '2026-12-05'],
    ['5 dez', '2026-12-05'],
    ['29.2.2028', '2028-02-29'],
  ])('%s → %s', (text, date) => {
    expect(parseDateQuery(text, day())).toEqual({ date });
  });

  it('impossible days are named, with the year where it decides (G25-E5)', () => {
    expect(parseDateQuery('31.4.', day())).toEqual({ error: 'Den 31.4. gibt es nicht.' });
    expect(parseDateQuery('31. April', day())).toEqual({ error: 'Den 31.4. gibt es nicht.' });
    expect(parseDateQuery('31.4.2026', day())).toEqual({ error: 'Den 31.4.2026 gibt es nicht.' });
    expect(parseDateQuery('29.2.2027', day())).toEqual({ error: 'Den 29.2.2027 gibt es nicht.' });
    expect(parseDateQuery('32.10.', day())).toEqual({ error: 'Den 32.10. gibt es nicht.' });
    expect(parseDateQuery('1.13.', day())).toEqual({ error: 'Den 1.13. gibt es nicht.' });
    expect(parseDateQuery('0.5.', day())).toEqual({ error: 'Den 0.5. gibt es nicht.' });
  });

  it('29.2. without a year takes the year of G25-E3 and says when that year has none', () => {
    expect(parseDateQuery('29.2.', day())).toEqual({ error: 'Den 29.2.2027 gibt es nicht.' });
    expect(parseDateQuery('29.2.', day({ today: '2027-11-01' }))).toEqual({ date: '2028-02-29' });
  });

  it('29.2. is checked against min as itself in a leap year, not as the 28th (R13-G25-B1)', () => {
    expect(parseDateQuery('29.2.', day({ today: '2028-02-28', min: '2028-02-29' }))).toEqual({ date: '2028-02-29' });
    // the 28th still stands in where the year has no 29th: the year is chosen, then reported
    expect(parseDateQuery('29.2.', day({ today: '2027-02-27', min: '2027-02-28' }))).toEqual({ error: 'Den 29.2.2027 gibt es nicht.' });
  });

  it('names the bound 29.2. breaks when only the 28th of that leap year is allowed', () => {
    expect(parseDateQuery('29.2.', day({ today: '2028-02-01', max: '2028-02-28' }))).toEqual({ error: 'Spätestens Mo, 28.2.2028.' });
  });
});

describe('parseDateQuery: the year of an entry without one (G25-E3)', () => {
  it('takes the year nearest to today, the coming one on a tie', () => {
    expect(parseDateQuery('28.10.', day())).toEqual({ date: '2026-10-28' });
    expect(parseDateQuery('3.1.', day())).toEqual({ date: '2027-01-03' });
    // 2.3.2027 and 2.3.2028 lie 183 days either side of 1.9.2027 (29.2.2028 in between)
    expect(parseDateQuery('2.3.', day({ today: '2027-09-01' }))).toEqual({ date: '2028-03-02' });
  });

  it('stays inside min and max', () => {
    expect(parseDateQuery('28.10.', day({ min: '2026-11-02' }))).toEqual({ date: '2027-10-28' });
    expect(parseDateQuery('3.1.', day({ max: '2026-12-31' }))).toEqual({ date: '2026-01-03' });
    expect(parseDateQuery('3.1.', day({ min: '2030-05-01' }))).toEqual({ date: '2031-01-03' });
    expect(parseDateQuery('3.1.', day({ max: '2020-02-01' }))).toEqual({ date: '2020-01-03' });
  });

  it('names the bound when no year fits', () => {
    const narrow = day({ min: '2026-11-02', max: '2026-12-31' });
    expect(parseDateQuery('28.10.', narrow)).toEqual({ error: 'Frühestens Mo, 2.11.2026.' });
    expect(parseDateQuery('3.1.', narrow)).toEqual({ error: 'Spätestens Do, 31.12.2026.' });
  });

  it('checks a date with its year against min and max', () => {
    expect(parseDateQuery('28.10.2026', day({ min: '2026-11-02' }))).toEqual({ error: 'Frühestens Mo, 2.11.2026.' });
    expect(parseDateQuery('1.1.2027', day({ max: '2026-12-31' }))).toEqual({ error: 'Spätestens Do, 31.12.2026.' });
    expect(parseDateQuery('2.11.2026', day({ min: '2026-11-02', max: '2026-11-02' }))).toEqual({ date: '2026-11-02' });
  });
});

describe('parseDateQuery: relative words (G25-E4)', () => {
  it.each([
    ['heute', '2026-11-01'],
    ['HEUTE', '2026-11-01'],
    ['morgen', '2026-11-02'],
    ['übermorgen', '2026-11-03'],
    ['Übermorgen', '2026-11-03'],
    ['uebermorgen', '2026-11-03'],
    ['gestern', '2026-10-31'],
    ['vorgestern', '2026-10-30'],
    ['in 3 Tagen', '2026-11-04'],
    ['in 1 Tag', '2026-11-02'],
    ['in 0 Tagen', '2026-11-01'],
    ['in 2 Wochen', '2026-11-15'],
    ['in 1 Woche', '2026-11-08'],
    ['in einer Woche', '2026-11-08'],
    ['in 1 Monat', '2026-12-01'],
    ['in einem Monat', '2026-12-01'],
    ['in 3 Monaten', '2027-02-01'],
    ['in 1 Jahr', '2027-11-01'],
    ['in 2 Jahren', '2028-11-01'],
  ])('%s → %s', (text, date) => {
    expect(parseDateQuery(text, day())).toEqual({ date });
  });

  it('a month on is cut at the month end', () => {
    expect(parseDateQuery('in 1 Monat', day({ today: '2027-01-31' }))).toEqual({ date: '2027-02-28' });
    expect(parseDateQuery('in 1 Monat', day({ today: '2028-01-31' }))).toEqual({ date: '2028-02-29' });
  });

  it('relative dates respect min and max', () => {
    expect(parseDateQuery('gestern', day({ min: TODAY }))).toEqual({ error: 'Frühestens So, 1.11.2026.' });
    expect(parseDateQuery('in 2 Wochen', day({ max: '2026-11-10' }))).toEqual({ error: 'Spätestens Di, 10.11.2026.' });
  });
});

describe('parseDateQuery: weekdays (G25-E4)', () => {
  it.each([
    ['mo', '2026-11-02'],
    ['Montag', '2026-11-02'],
    ['di', '2026-11-03'],
    ['dienstag', '2026-11-03'],
    ['mi', '2026-11-04'],
    ['Mittwoch', '2026-11-04'],
    ['do', '2026-11-05'],
    ['donnerstag', '2026-11-05'],
    ['fr', '2026-11-06'],
    ['Fr.', '2026-11-06'],
    ['freitag', '2026-11-06'],
    ['sa', '2026-11-07'],
    ['Samstag', '2026-11-07'],
    ['so', '2026-11-01'],
    ['sonntag', '2026-11-01'],
    ['nächster so', '2026-11-08'],
    ['nächsten Sonntag', '2026-11-08'],
    ['naechster mo', '2026-11-02'],
    ['nächste fr', '2026-11-06'],
  ])('on Sunday 1.11.2026: %s → %s', (text, date) => {
    expect(parseDateQuery(text, day())).toEqual({ date });
  });

  it('on that very weekday: plain means today, „nächster“ a week on', () => {
    const friday = day({ today: '2026-11-06' });
    expect(parseDateQuery('fr', friday)).toEqual({ date: '2026-11-06' });
    expect(parseDateQuery('freitag', friday)).toEqual({ date: '2026-11-06' });
    expect(parseDateQuery('nächster fr', friday)).toEqual({ date: '2026-11-13' });
    expect(parseDateQuery('nächsten Freitag', friday)).toEqual({ date: '2026-11-13' });
  });
});

describe('parseDateQuery: calendar weeks (G25-E4)', () => {
  it.each([
    ['kw 46', '2026-11-09'],
    ['kw46', '2026-11-09'],
    ['KW 46', '2026-11-09'],
    ['kw. 46', '2026-11-09'],
    ['kw 46 2027', '2027-11-15'],
    ['kw 46/2027', '2027-11-15'],
    ['kw46/2027', '2027-11-15'],
    ['46/2027', '2027-11-15'],
    ['46 / 2027', '2027-11-15'],
    ['kw 1', '2027-01-04'],
    ['kw 53', '2026-12-28'],
  ])('day mode: %s → its Monday %s', (text, date) => {
    expect(parseDateQuery(text, day())).toEqual({ date });
  });

  it('a week the year does not have is an error (2027 has 52)', () => {
    expect(parseDateQuery('kw 53 2027', day())).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
    expect(parseDateQuery('53/2027', week())).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
    // in September 2027 the nearest KW 52 is 2027's, and 2027 has no KW 53
    expect(parseDateQuery('kw 53', day({ today: '2027-09-01' }))).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
    expect(parseDateQuery('kw 54', day())).toEqual({ error: '2026 hat die Kalenderwochen 1 bis 53.' });
    expect(parseDateQuery('kw 0', day())).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
  });

  it('kw 53 typed in the first days of January means the week running', () => {
    expect(parseDateQuery('kw 53', week({ today: '2027-01-02' }))).toEqual({ week: '2026-W53' });
  });

  it('kw 53 is checked against min as itself where the year has it, not as KW 52 (R13-G25-B1)', () => {
    // 29.12.2026 lies in 2026-W53; with min tomorrow, KW 52 2026 is out, KW 53 2026 is not
    const lateDecember = { today: '2026-12-29', min: '2026-12-30' };
    expect(parseDateQuery('kw 53', week(lateDecember))).toEqual({ week: '2026-W53' });
    expect(parseDateQuery('53', week(lateDecember))).toEqual({ week: '2026-W53' });
    // day mode: an end after a start on 23.12.2026 – Monday 28.12. is allowed, Monday 21.12. of KW 52 is not
    expect(parseDateQuery('kw 53', day({ today: '2026-12-22', min: '2026-12-23' }))).toEqual({ date: '2026-12-28' });
  });

  it('names the bound kw 53 breaks when only KW 52 of that year is allowed', () => {
    expect(parseDateQuery('kw 53', week({ today: '2026-12-22', max: '2026-12-27' }))).toEqual({
      error: 'Spätestens KW 52 · 21.–27. Dez 2026.',
    });
  });

  it('the year of a week follows G25-E3 inside min', () => {
    expect(parseDateQuery('kw 44', day({ min: '2026-11-02' }))).toEqual({ date: '2027-11-01' });
    expect(parseDateQuery('kw 44', day({ min: '2026-11-02', max: '2026-12-31' }))).toEqual({
      error: 'Frühestens Mo, 2.11.2026.',
    });
  });
});

describe('parseDateQuery: week mode (G25-E4)', () => {
  it.each([
    ['46', '2026-W46'],
    ['kw 46', '2026-W46'],
    ['46/2027', '2027-W46'],
    ['kw 46 2027', '2027-W46'],
    ['diese woche', '2026-W44'],
    ['Diese Woche', '2026-W44'],
    ['nächste woche', '2026-W45'],
    ['naechste woche', '2026-W45'],
    ['übernächste woche', '2026-W46'],
    ['vorige woche', '2026-W43'],
    ['28.10.', '2026-W44'],
    ['3.1.', '2026-W53'],
    ['1.1.2027', '2026-W53'],
    ['morgen', '2026-W45'],
    ['heute', '2026-W44'],
    ['in 2 wochen', '2026-W46'],
    ['fr', '2026-W45'],
    ['1', '2027-W01'],
  ])('%s → %s', (text, w) => {
    expect(parseDateQuery(text, week())).toEqual({ week: w });
  });

  it('a week counts when one of its days lies inside min and max', () => {
    // min on the Wednesday of KW 45: KW 45 still counts, KW 44 goes to the next year
    expect(parseDateQuery('45', week({ min: '2026-11-04' }))).toEqual({ week: '2026-W45' });
    expect(parseDateQuery('44', week({ min: '2026-11-04' }))).toEqual({ week: '2027-W44' });
    expect(parseDateQuery('diese woche', week({ min: '2026-11-04' }))).toEqual({ error: 'Frühestens KW 45 · 2.–8. Nov 2026.' });
    expect(parseDateQuery('1.1.2027', week({ max: '2026-12-30' }))).toEqual({ week: '2026-W53' });
    expect(parseDateQuery('kw 50 2026', week({ max: '2026-11-20' }))).toEqual({ error: 'Spätestens KW 47 · 16.–22. Nov 2026.' });
  });

  it('week words are week mode only', () => {
    expect(parseDateQuery('nächste woche', day())).toEqual({ error: NO_DATE_TEXT });
    expect(parseDateQuery('diese woche', day())).toEqual({ error: NO_DATE_TEXT });
  });
});

describe('parseDateQuery: no date (G25-E4)', () => {
  it.each(['', '   ', 'ohne', 'Ohne ', 'offen', 'kein', '–', '-', '—'])('„%s“ with allowNone → none', (text) => {
    expect(parseDateQuery(text, day({ allowNone: true }))).toEqual({ none: true });
    expect(parseDateQuery(text, week({ allowNone: true }))).toEqual({ none: true });
  });

  it('only blanks without allowNone is empty, not an error', () => {
    expect(parseDateQuery('', day())).toEqual({ empty: true });
    expect(parseDateQuery('  ', week())).toEqual({ empty: true });
  });

  it('a none word without allowNone says a date is needed', () => {
    expect(parseDateQuery('ohne', day())).toEqual({ error: DATE_NEEDED_TEXT });
    expect(parseDateQuery('offen', week())).toEqual({ error: DATE_NEEDED_TEXT });
  });
});

describe('parseDateQuery: everything else is an error with an example (G25-E5)', () => {
  it('the error texts', () => {
    expect(NO_DATE_TEXT).toBe('Kein Datum erkannt – z. B. 15.11., morgen, Fr oder KW 46.');
    expect(MONTH_MISSING_TEXT).toBe('Monat fehlt – z. B. 15.11.');
  });

  it('a bare day number in day mode lacks its month', () => {
    expect(parseDateQuery('15', day())).toEqual({ error: MONTH_MISSING_TEXT });
    expect(parseDateQuery('15.', day())).toEqual({ error: MONTH_MISSING_TEXT });
    expect(parseDateQuery('15.', week())).toEqual({ error: MONTH_MISSING_TEXT });
    expect(parseDateQuery('46', day())).toEqual({ error: NO_DATE_TEXT });
    expect(parseDateQuery('0', day())).toEqual({ error: NO_DATE_TEXT });
  });

  it.each([
    'xyz',
    'termin am 28.10.',
    '28.10.2026 14:00',
    'morgen früh',
    'in drei tagen',
    'in 3 stunden',
    'in 1000 tagen',
    '28.10.202',
    '28 10',
    'oktober',
    'mai',
    'kw',
    'kw462027',
    'nächster xyz',
    '28. foo',
    'constructor',
    'toString',
    '__proto__',
    '2026-10',
  ])('„%s“ → error', (text) => {
    expect(parseDateQuery(text, day())).toEqual({ error: NO_DATE_TEXT });
  });
});
