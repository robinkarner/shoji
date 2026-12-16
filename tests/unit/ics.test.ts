// ICS-Export Stufe 1 (Plan §8.4): exakte Ausgabe für alle Präzisionsstufen, Faltung nach UTF-8-Oktetten, Escaping, Sommerzeit.
// r13-w6 (W6 requirements 1, 2 and 6): recurrence series as real series – an RRULE per pattern of G1 (the examples of RFC 5545
// §3.8.5.3 where they fit), EXDATE, RECURRENCE-ID, the form of UNTIL, „Ab hier“ and pauses as sections of their own, whole-week
// patterns as items, the fallback EXDATE plus a single VEVENT, folding of long lines; and a property: the file, expanded by an
// independent RFC 5545 expander (icsExpand.ts), holds exactly the app's occurrences, each once.
/// <reference types="node" />

import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildIcs, escapeIcsText, foldIcsLine, ICS_UID_DOMAIN, icsFileName, icsUtcStamp } from '../../src/core/calendar/ics';
import { addDays, civilFromDays, dateToDays, daysToDate, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Column, Item, Recurrence, RecurrenceDay, TimeRange, Weekday } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { occurrences } from '../../src/core/recurrence/pattern';
import { splitSeries } from '../../src/core/recurrence/splitSeries';
import type { DayTime } from '../../src/core/recurrence/calendarDays';
import { indexSeries, resolvedIn } from '../../src/core/recurrence/days';
import { pauseRows } from '../../src/core/recurrence/exceptions';
import { expandIcs, isoDatesOf, parseIcsEvents, prop, unfoldIcs } from './icsExpand';

const NOW = Date.UTC(2026, 9, 9, 12, 0, 0);
const MADE = Date.UTC(2026, 9, 1, 8, 30, 0);

const columns: Column[] = [
  { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: MADE, updatedAt: MADE },
  { id: 'c2', name: 'Medizin, Termine', colorKey: 'red', order: 1, createdAt: MADE, updatedAt: MADE },
];
const timeRanges: TimeRange[] = [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }];
const item = (over: Partial<Item>): Item => ({ id: 'x', title: 'x', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: MADE, updatedAt: MADE, ...over });

const items: Item[] = [
  item({ id: 'c', title: 'Zahnarzt', columnId: 'c2', week: '2026-W43', date: '2026-10-25', start: '14:00', end: '15:30', note: 'Karte\nmitnehmen' }),
  item({ id: 'w', title: 'Wochenziel' }),
  item({ id: 'b', title: 'Einkauf; Markt', week: '2026-W41', date: '2026-10-10', timeRangeId: 't1' }),
  item({ id: 'a', title: 'Laufen', date: '2026-10-09' }),
];

const lines = (...l: string[]) => `${l.join('\r\n')}\r\n`;

describe('buildIcs', () => {
  it('bildet Stufe 1–3 exakt ab, Stufe 0 wird nicht exportiert', () => {
    const r = buildIcs(items, columns, timeRanges, { now: NOW, calendarName: 'Kalender' });
    expect(r).toMatchObject({ exported: 3, skippedWeekOnly: 1, skippedDone: 0, skippedInvalid: 0 });
    expect(r.ics).toBe(
      lines(
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Shoji//Shoji//DE',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Kalender',
        'BEGIN:VEVENT',
        'UID:a@boardy',
        'DTSTAMP:20261009T120000Z',
        'DTSTART;VALUE=DATE:20261009',
        'DTEND;VALUE=DATE:20261010',
        'SUMMARY:Laufen',
        'CATEGORIES:Sport',
        'TRANSP:TRANSPARENT',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261001T083000Z',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:b@boardy',
        'DTSTAMP:20261009T120000Z',
        'DTSTART:20261010T080000',
        'DTEND:20261010T120000',
        'SUMMARY:Einkauf\\; Markt',
        'DESCRIPTION:Zeitbereich: Vormittag (08:00–12:00)',
        'CATEGORIES:Sport',
        'TRANSP:TRANSPARENT',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261001T083000Z',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:c@boardy',
        'DTSTAMP:20261009T120000Z',
        'DTSTART:20261025T140000',
        'DTEND:20261025T153000',
        'SUMMARY:Zahnarzt',
        'DESCRIPTION:Karte\\nmitnehmen',
        'CATEGORIES:Medizin\\, Termine',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261001T083000Z',
        'END:VEVENT',
        'END:VCALENDAR',
      ),
    );
  });

  it('ist deterministisch und unabhängig von der Eingabereihenfolge', () => {
    const a = buildIcs(items, columns, timeRanges, { now: NOW }).ics;
    const b = buildIcs([...items].reverse(), columns, timeRanges, { now: NOW }).ics;
    expect(a).toBe(b);
  });

  it('Sommerzeit-Umstellung (25.10. und 29.03.) verschiebt nichts; ganztägig über den Jahreswechsel', () => {
    const r = buildIcs(
      [
        item({ id: 'd', title: 'Umstellung', week: '2026-W13', date: '2026-03-29', start: '02:00', end: '03:30' }),
        item({ id: 'e', title: 'Silvester', week: '2026-W53', date: '2026-12-31' }),
      ],
      columns,
      timeRanges,
      { now: NOW },
    ).ics;
    expect(r).toContain('DTSTART:20260329T020000\r\nDTEND:20260329T033000\r\n');
    expect(r).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n');
  });

  it('Spaltenfilter, Erledigte, Farbe und ungültige Platzierungen', () => {
    const list = [
      ...items,
      item({ id: 'f', title: 'Fertig', date: '2026-10-09', doneAt: NOW }),
      item({ id: 'g', title: 'Bereich fehlt', date: '2026-10-09', timeRangeId: 'weg' }),
      item({ id: 'h', title: 'Ende vor Start', date: '2026-10-09', start: '10:00', end: '09:00' }),
      item({ id: 'k', title: 'Spalte fehlt', columnId: 'weg', date: '2026-10-09' }),
    ];
    const all = buildIcs(list, columns, timeRanges, { now: NOW, includeDone: false });
    expect(all).toMatchObject({ exported: 3, skippedWeekOnly: 1, skippedDone: 1, skippedInvalid: 3 });
    const sport = buildIcs(list, columns, timeRanges, { now: NOW, columnIds: ['c2'], colorOf: (c) => (c.colorKey === 'red' ? 'crimson' : undefined) });
    expect(sport.exported).toBe(1);
    expect(sport.ics).toContain('UID:c@boardy');
    expect(sport.ics).toContain('\r\nCOLOR:crimson\r\n');
    expect(sport.ics).not.toContain('UID:a@boardy');
  });

  it('nur CRLF, keine nackten Zeilenumbrüche, keine Zeile über 75 Oktette', () => {
    const long = item({ id: 'l', title: `Sehr langer Titel mit Umlauten ÄÖÜäöüß und Emoji 😀🎉 ${'x'.repeat(80)}`, date: '2026-10-09', note: 'a\r\nb\rc' });
    const ics = buildIcs([long], columns, timeRanges, { now: NOW }).ics;
    expect(/(?<!\r)\n/.test(ics)).toBe(false);
    for (const physical of ics.split('\r\n')) expect(Buffer.byteLength(physical, 'utf8')).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, '')).toContain('DESCRIPTION:a\\nb\\nc');
  });
});

describe('Escaping und Faltung', () => {
  it('escaped \\ ; , und Zeilenumbrüche; Steuerzeichen außer Tab entfallen', () => {
    expect(escapeIcsText('a,b;c\\d\ne\r\nf\rg')).toBe('a\\,b\\;c\\\\d\\ne\\nf\\ng');
    expect(escapeIcsText('x\u0000y\u0007z\tw\u007f')).toBe('xyz\tw');
  });

  it('faltet ASCII bei 75, Folgezeilen mit Leerzeichen bei 74 + 1', () => {
    expect(foldIcsLine('A'.repeat(160))).toBe(`${'A'.repeat(75)}\r\n ${'A'.repeat(74)}\r\n ${'A'.repeat(11)}`);
    expect(foldIcsLine('A'.repeat(75))).toBe('A'.repeat(75));
  });

  it('zerreißt keine Umlaute: „SUMMARY:“ + 40 × Ä (2 Oktette) bricht nach 74 Oktetten', () => {
    expect(foldIcsLine(`SUMMARY:${'Ä'.repeat(40)}`)).toBe(`SUMMARY:${'Ä'.repeat(33)}\r\n ${'Ä'.repeat(7)}`);
  });

  it('zerreißt keine Emoji (4 Oktette, Surrogatpaar)', () => {
    const folded = foldIcsLine(`SUMMARY:${'😀'.repeat(30)}`);
    for (const physical of folded.split('\r\n')) {
      expect(Buffer.byteLength(physical, 'utf8')).toBeLessThanOrEqual(75);
      expect(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(physical)).toBe(false);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'😀'.repeat(30)}`);
  });
});

describe('Hilfen', () => {
  it('UTC-Zeitstempel ohne Date', () => {
    expect(icsUtcStamp(0)).toBe('19700101T000000Z');
    expect(icsUtcStamp(Date.UTC(2026, 9, 25, 1, 30, 59, 999))).toBe('20261025T013059Z');
    expect(icsUtcStamp(Date.UTC(2028, 1, 29, 23, 59, 0))).toBe('20280229T235900Z');
  });

  it('Dateinamen ohne Umlaute und Sonderzeichen', () => {
    // r13-sn1: the file name says shoji, the UIDs inside keep …@boardy (ICS_UID_DOMAIN)
    expect(icsFileName('2026-10-09')).toBe('shoji-2026-10-09.ics');
    expect(icsFileName('2026-10-09', 'Medizin, Termine')).toBe('shoji-medizin-termine-2026-10-09.ics');
    expect(icsFileName('2026-10-09', 'Freizeit & Übung')).toBe('shoji-freizeit-uebung-2026-10-09.ics');
    expect(icsFileName('2026-10-09', '🎉')).toBe('shoji-2026-10-09.ics');
    expect(ICS_UID_DOMAIN).toBe('boardy');
  });
});

// ---------------------------------------------------------------------------------------------
// r13-w6: recurrence series
// ---------------------------------------------------------------------------------------------

const sec = (over: Partial<Recurrence> & Pick<Recurrence, 'unit' | 'every' | 'from'>): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Dehnen', columnId: 'c1', createdAt: MADE, updatedAt: MADE, ...over });
const entry = (key: string, over: Partial<RecurrenceDay> = {}, seriesId = 's1'): RecurrenceDay => ({ id: `${seriesId}~${key}`, seriesId, key, updatedAt: MADE, ...over });
const NINE = { start: '09:00', end: '10:00' };

/** The .ics of `sections` (with their day entries and items) and its instances up to `horizon`. */
function seriesIcs(sections: Recurrence[], days: RecurrenceDay[] = [], list: Item[] = [], horizon = '20301231', extra: Partial<Parameters<typeof buildIcs>[3]> = {}) {
  const r = buildIcs(list, columns, timeRanges, { now: NOW, recurrences: sections, recurrenceDays: days, ...extra });
  return { ...r, events: parseIcsEvents(r.ics), instances: expandIcs(r.ics, horizon) };
}

const rruleLine = (ics: string, uid = 's1@boardy') => {
  const e = parseIcsEvents(ics).find((x) => prop(x, 'UID')?.value === uid && prop(x, 'RRULE'));
  return e ? `RRULE:${prop(e, 'RRULE')!.value}` : undefined;
};

/** Days of a list like those in RFC 5545 §3.8.5.3: [year, month, [days]] … */
const rfcDays = (...parts: [number, number, number[]][]) => parts.flatMap(([y, m, ds]) => ds.map((d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`));
const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const oct = (d: number) => `202610${String(d).padStart(2, '0')}`;

describe('buildIcs: Serien wie RFC 5545 §3.8.5.3 (r13-w6)', () => {
  // the RFC's examples start 1997-09-02 09:00 New York; the app writes floating local time (WDH-27) – the set of days is the same.
  // An RFC UNTIL of 19971224T000000Z (23 Dec, 19:00 local) is the inclusive end date 1997-12-23 in the app; it writes BYDAY
  // also where the RFC takes the day from DTSTART, and WKST=MO where the RFC has SU (none of these examples spans a Sunday).
  const cases: { name: string; section: Recurrence; rrule: string; days: string[]; horizon?: string }[] = [
    { name: 'Daily for 10 occurrences', section: sec({ unit: 'day', every: 1, from: '1997-09-02', count: 10, ...NINE }), rrule: 'RRULE:FREQ=DAILY;COUNT=10', days: rfcDays([1997, 9, range(2, 11)]) },
    {
      name: 'Daily until December 24, 1997',
      section: sec({ unit: 'day', every: 1, from: '1997-09-02', until: '1997-12-23', ...NINE }),
      rrule: 'RRULE:FREQ=DAILY;UNTIL=19971223T090000',
      days: rfcDays([1997, 9, range(2, 30)], [1997, 10, range(1, 31)], [1997, 11, range(1, 30)], [1997, 12, range(1, 23)]),
    },
    { name: 'Every other day - forever', section: sec({ unit: 'day', every: 2, from: '1997-09-02', ...NINE }), rrule: 'RRULE:FREQ=DAILY;INTERVAL=2', days: rfcDays([1997, 9, range(2, 30, 2)], [1997, 10, range(2, 30, 2)]), horizon: '19971031' },
    { name: 'Every 10 days, 5 occurrences', section: sec({ unit: 'day', every: 10, from: '1997-09-02', count: 5, ...NINE }), rrule: 'RRULE:FREQ=DAILY;INTERVAL=10;COUNT=5', days: rfcDays([1997, 9, [2, 12, 22]], [1997, 10, [2, 12]]) },
    {
      name: 'Weekly for 10 occurrences',
      section: sec({ unit: 'week', every: 1, weekdays: [2], from: '1997-09-02', count: 10, ...NINE }),
      rrule: 'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=10',
      days: rfcDays([1997, 9, [2, 9, 16, 23, 30]], [1997, 10, [7, 14, 21, 28]], [1997, 11, [4]]),
    },
    {
      name: 'Every other week - forever',
      section: sec({ unit: 'week', every: 2, weekdays: [2], from: '1997-09-02', ...NINE }),
      rrule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=MO;BYDAY=TU',
      days: rfcDays([1997, 9, [2, 16, 30]], [1997, 10, [14, 28]], [1997, 11, [11, 25]], [1997, 12, [9, 23]], [1998, 1, [6, 20]], [1998, 2, [3, 17]]),
      horizon: '19980228',
    },
    {
      name: 'Weekly on Tuesday and Thursday for five weeks',
      section: sec({ unit: 'week', every: 1, weekdays: [2, 4], from: '1997-09-02', count: 10, ...NINE }),
      rrule: 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=10',
      days: rfcDays([1997, 9, [2, 4, 9, 11, 16, 18, 23, 25, 30]], [1997, 10, [2]]),
    },
    {
      name: 'Every other week on Monday, Wednesday, and Friday until December 24, 1997',
      section: sec({ unit: 'week', every: 2, weekdays: [1, 3, 5], from: '1997-09-01', until: '1997-12-23', ...NINE }),
      rrule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=MO;BYDAY=MO,WE,FR;UNTIL=19971222T090000',
      days: rfcDays([1997, 9, [1, 3, 5, 15, 17, 19, 29]], [1997, 10, [1, 3, 13, 15, 17, 27, 29, 31]], [1997, 11, [10, 12, 14, 24, 26, 28]], [1997, 12, [8, 10, 12, 22]]),
    },
    {
      name: 'Monthly on the first Friday for 10 occurrences',
      section: sec({ unit: 'month', every: 1, monthBy: 'weekday', from: '1997-09-05', count: 10, ...NINE }),
      rrule: 'RRULE:FREQ=MONTHLY;BYDAY=1FR;COUNT=10',
      days: rfcDays([1997, 9, [5]], [1997, 10, [3]], [1997, 11, [7]], [1997, 12, [5]], [1998, 1, [2]], [1998, 2, [6]], [1998, 3, [6]], [1998, 4, [3]], [1998, 5, [1]], [1998, 6, [5]]),
    },
    {
      name: 'Monthly on the first Friday until December 24, 1997',
      section: sec({ unit: 'month', every: 1, monthBy: 'weekday', from: '1997-09-05', until: '1997-12-23', ...NINE }),
      rrule: 'RRULE:FREQ=MONTHLY;BYDAY=1FR;UNTIL=19971205T090000',
      days: rfcDays([1997, 9, [5]], [1997, 10, [3]], [1997, 11, [7]], [1997, 12, [5]]),
    },
  ];
  for (const c of cases) {
    it(`${c.name}: RRULE, days as in the RFC and as in the core`, () => {
      const r = seriesIcs([c.section], [], [], c.horizon ?? '19991231');
      expect(r.series).toBe(1);
      expect(rruleLine(r.ics)).toBe(c.rrule);
      expect(isoDatesOf(r.instances)).toEqual(c.days);
      const last = c.days[c.days.length - 1];
      expect(occurrences([c.section], c.section.from, last).map((o) => o.date)).toEqual(c.days);
    });
  }
});

describe('buildIcs: Wiederholungen als echte Serie (r13-w6)', () => {
  it('one routine: one VEVENT with RRULE, EXDATE for the skipped day, RECURRENCE-ID for the moved one; week items not one by one', () => {
    const MOVED_AT = Date.UTC(2026, 9, 8, 6, 0, 0);
    const routine = sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const days = [entry('2026-10-06', { doneAt: MADE }), entry('2026-10-07', { skipped: true }), entry('2026-10-08', { movedDate: '2026-10-10', movedStart: '09:00', movedEnd: '09:30', updatedAt: MOVED_AT })];
    const weekItems = [item({ id: 's1', title: 'Dehnen', recurrenceId: 's1', week: '2026-W41' }), item({ id: weekItemId('s1', '2026-W42'), title: 'Dehnen', recurrenceId: 's1', week: '2026-W42' })];
    const r = buildIcs([...weekItems, item({ id: 'a', title: 'Laufen', date: '2026-10-09' })], columns, timeRanges, { now: NOW, recurrences: [routine], recurrenceDays: days });
    expect(r).toMatchObject({ exported: 2, series: 1, moved: 1, skippedWeekOnly: 0, skippedDone: 0, skippedInvalid: 0 });
    expect(r.ics).toBe(
      lines(
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Shoji//Shoji//DE',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:s1@boardy',
        'DTSTAMP:20261009T120000Z',
        'DTSTART:20261005T070000',
        'DTEND:20261005T073000',
        'RRULE:FREQ=DAILY',
        'EXDATE:20261007T070000',
        'SUMMARY:Dehnen',
        'CATEGORIES:Sport',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261001T083000Z',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:s1@boardy',
        'DTSTAMP:20261009T120000Z',
        'RECURRENCE-ID:20261008T070000',
        'DTSTART:20261010T090000',
        'DTEND:20261010T093000',
        'SUMMARY:Dehnen',
        'CATEGORIES:Sport',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261008T060000Z',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:a@boardy',
        'DTSTAMP:20261009T120000Z',
        'DTSTART;VALUE=DATE:20261009',
        'DTEND;VALUE=DATE:20261010',
        'SUMMARY:Laufen',
        'CATEGORIES:Sport',
        'TRANSP:TRANSPARENT',
        'CREATED:20261001T083000Z',
        'LAST-MODIFIED:20261001T083000Z',
        'END:VEVENT',
        'END:VCALENDAR',
      ),
    );
    const starts = expandIcs(r.ics, '20261011').filter((i) => i.uid === 's1@boardy').map((i) => i.start);
    expect(starts.sort()).toEqual(['20261005T070000', '20261006T070000', '20261009T070000', '20261010T070000', '20261010T090000', '20261011T070000']);
  });

  it('an RRULE for every pattern of G1; whole-week patterns (x times a week, without a day) stay items', () => {
    const rule = (over: Partial<Recurrence> & Pick<Recurrence, 'unit' | 'every' | 'from'>) => rruleLine(seriesIcs([sec(over)]).ics);
    expect(rule({ unit: 'day', every: 1, from: '2026-10-05' })).toBe('RRULE:FREQ=DAILY');
    expect(rule({ unit: 'day', every: 3, from: '2026-10-05' })).toBe('RRULE:FREQ=DAILY;INTERVAL=3');
    expect(rule({ unit: 'day', every: 14, from: '2026-10-05' })).toBe('RRULE:FREQ=DAILY;INTERVAL=14');
    expect(rule({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5], from: '2026-10-05' })).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(rule({ unit: 'week', every: 1, weekdays: [5], from: '2026-10-09' })).toBe('RRULE:FREQ=WEEKLY;BYDAY=FR');
    expect(rule({ unit: 'week', every: 3, weekdays: [2, 7], from: '2026-10-06' })).toBe('RRULE:FREQ=WEEKLY;INTERVAL=3;WKST=MO;BYDAY=TU,SU');
    expect(rule({ unit: 'month', every: 1, monthBy: 'day', from: '2026-10-28' })).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=28');
    expect(rule({ unit: 'month', every: 2, monthBy: 'weekday', from: '2026-10-28' })).toBe('RRULE:FREQ=MONTHLY;INTERVAL=2;BYDAY=4WE');
    expect(rule({ unit: 'month', every: 1, monthBy: 'lastWeekday', from: '2026-10-28' })).toBe('RRULE:FREQ=MONTHLY;BYDAY=-1WE');
    expect(rule({ unit: 'year', every: 1, from: '2026-10-28' })).toBe('RRULE:FREQ=YEARLY');
    expect(rule({ unit: 'year', every: 4, from: '2028-02-29' })).toBe('RRULE:FREQ=YEARLY;INTERVAL=4');
    // days a month or year lacks are left out, in the core and in the file
    const r31 = seriesIcs([sec({ unit: 'month', every: 1, monthBy: 'day', from: '2026-01-31', count: 4 })], [], [], '20271231');
    expect(isoDatesOf(r31.instances)).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31']);
    const leap = seriesIcs([sec({ unit: 'year', every: 1, from: '2028-02-29' })], [], [], '20361231');
    expect(isoDatesOf(leap.instances)).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
    // whole weeks: no RRULE – their week items go out like items without a date (left out) or with one (a single event)
    for (const week of [sec({ unit: 'week', every: 1, timesPerWeek: 3, from: '2026-10-05' }), sec({ unit: 'week', every: 1, from: '2026-10-05' })]) {
      const list = [item({ id: 's1', recurrenceId: 's1', week: '2026-W41' }), item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', date: '2026-10-14' })];
      const r = seriesIcs([week], [], list);
      expect(r).toMatchObject({ series: 0, exported: 1, skippedWeekOnly: 1 });
      expect(r.events.map((e) => prop(e, 'UID')?.value)).toEqual([`${weekItemId('s1', '2026-W42')}@boardy`]);
      expect(r.ics).not.toContain('RRULE');
    }
  });

  it('UNTIL in the form of DTSTART: a date all day, local time otherwise (clock time and time range)', () => {
    const base = { unit: 'day' as const, every: 1, from: '2026-10-05', until: '2026-10-31' };
    expect(rruleLine(seriesIcs([sec(base)]).ics)).toBe('RRULE:FREQ=DAILY;UNTIL=20261031');
    expect(rruleLine(seriesIcs([sec({ ...base, start: '18:00', end: '19:00' })]).ics)).toBe('RRULE:FREQ=DAILY;UNTIL=20261031T180000');
    const ranged = seriesIcs([sec({ ...base, timeRangeId: 't1' })]);
    expect(rruleLine(ranged.ics)).toBe('RRULE:FREQ=DAILY;UNTIL=20261031T080000');
    expect(ranged.ics).toContain('DTSTART:20261005T080000\r\nDTEND:20261005T120000\r\n');
    expect(ranged.ics).toContain('DESCRIPTION:Zeitbereich: Vormittag (08:00–12:00)\r\n');
    // the last occurrence, not the end date: every 3 days until the 31st ends on the 29th
    expect(rruleLine(seriesIcs([sec({ ...base, every: 3, start: '18:00', end: '19:00' })]).ics)).toBe('RRULE:FREQ=DAILY;INTERVAL=3;UNTIL=20261029T180000');
    // all day, EXDATE and RECURRENCE-ID take VALUE=DATE like DTSTART
    const allDay = seriesIcs([sec({ unit: 'day', every: 1, from: '2026-10-05' })], [entry('2026-10-06', { skipped: true }), entry('2026-10-07', { movedDate: '2026-10-09' })]);
    expect(allDay.ics).toContain('EXDATE;VALUE=DATE:20261006\r\n');
    expect(allDay.ics).toContain('RECURRENCE-ID;VALUE=DATE:20261007\r\nDTSTART;VALUE=DATE:20261009\r\nDTEND;VALUE=DATE:20261010\r\n');
  });

  it('„Ab hier“ and pausing: each section a series of its own (UID of the section); no day twice, nothing in the gap', () => {
    const first = sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const split = splitSeries([first], '2026-10-14', { now: NOW, change: { start: '06:30', end: '07:00' } })!;
    const r = seriesIcs(split, [], [], '20261031');
    expect(r.series).toBe(2);
    expect(rruleLine(r.ics)).toBe('RRULE:FREQ=DAILY;UNTIL=20261013T070000');
    expect(rruleLine(r.ics, 's1~2026-10-14@boardy')).toBe('RRULE:FREQ=DAILY');
    expect(r.instances.map((i) => i.start.slice(0, 8))).toEqual(range(5, 31).map(oct));
    // pausing from the 20th until the 25th: the gap has no occurrence
    const paused = pauseRows(split, '2026-10-20', '2026-10-25', NOW);
    if ('error' in paused) throw new Error(paused.error);
    const merged = [...split.filter((s) => !paused.put.some((p) => p.id === s.id)), ...paused.put];
    const p = seriesIcs(merged, [], [], '20261031');
    expect(p.series).toBe(3);
    expect(p.instances.map((i) => i.start.slice(0, 8))).toEqual([...range(5, 19), ...range(26, 31)].map(oct));
    // „nach n Mal“: the head ends with UNTIL, the rest goes on with COUNT
    const counted = splitSeries([sec({ unit: 'day', every: 1, from: '2026-10-05', count: 10 })], '2026-10-09', { now: NOW, change: { start: '06:30', end: '07:00' } })!;
    const c = seriesIcs(counted, [], [], '20261031');
    expect(rruleLine(c.ics)).toBe('RRULE:FREQ=DAILY;UNTIL=20261008');
    expect(rruleLine(c.ics, 's1~2026-10-09@boardy')).toBe('RRULE:FREQ=DAILY;COUNT=6');
    expect(c.instances).toHaveLength(10);
  });

  it('sections a sync left overlapping: the later governs from its start (UNTIL before it); the same start: only one', () => {
    const a = sec({ unit: 'day', every: 2, from: '2026-10-05', until: '2026-12-31' });
    const b = sec({ id: 's1~2026-10-20', unit: 'week', every: 1, weekdays: [1, 4], from: '2026-10-20' });
    const r = seriesIcs([a, b], [], [], '20261031');
    expect(rruleLine(r.ics)).toBe('RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261019');
    expect(isoDatesOf(r.instances)).toEqual(['2026-10-05', '2026-10-07', '2026-10-09', '2026-10-11', '2026-10-13', '2026-10-15', '2026-10-17', '2026-10-19', '2026-10-22', '2026-10-26', '2026-10-29']);
    const same = seriesIcs([a, { ...b, id: 's1~x', from: '2026-10-05' }], [], [], '20261031');
    expect(same.series).toBe(1);
    expect(same.events.map((e) => prop(e, 'UID')?.value)).toEqual(['s1~x@boardy']);
  });

  it('the item a series was made from, written on its own (its week led by a whole-week section), takes no UID of a series', () => {
    // daily from Monday, „Ab hier“ from Wednesday to „every week without a day“: the week is the new section's; its item has a day
    const head = sec({ unit: 'day', every: 1, from: '2026-10-05', until: '2026-10-06' });
    const tail = sec({ id: 's1~2026-10-07', unit: 'week', every: 1, from: '2026-10-07' });
    const r = seriesIcs([head, tail], [], [item({ id: 's1', recurrenceId: 's1', week: '2026-W41', date: '2026-10-08' })], '20261031');
    expect(r).toMatchObject({ exported: 2, series: 1 });
    expect(r.events.map((e) => prop(e, 'UID')?.value).sort()).toEqual(['s1@boardy', 's1~2026-W41@boardy']);
    expect(r.instances.map((i) => i.start)).toEqual(['20261005', '20261006', '20261008']);
  });

  it('one day a week: a moved week item is an occurrence with RECURRENCE-ID, also into another week; without a date it is left out', () => {
    const friday = sec({ unit: 'week', every: 1, weekdays: [5], from: '2026-10-09', start: '18:00', end: '19:00' });
    const list = [
      item({ id: 's1', recurrenceId: 's1', week: '2026-W41', date: '2026-10-09', start: '18:00', end: '19:00' }), // where the rule puts it
      item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', date: '2026-10-17', start: '10:00', end: '11:00', note: 'Mit Anna' }), // Saturday
      item({ id: weekItemId('s1', '2026-W43'), recurrenceId: 's1', week: '2026-W44', date: '2026-10-27', start: '18:00', end: '19:00', columnId: 'c2' }), // into the next week
      item({ id: weekItemId('s1', '2026-W45'), recurrenceId: 's1', week: '2026-W45' }), // its day taken away: in no calendar
    ];
    const r = seriesIcs([friday], [], list, '20261115');
    expect(r).toMatchObject({ exported: 1, series: 1, moved: 2, skippedWeekOnly: 1 });
    expect(r.events).toHaveLength(3);
    expect(r.ics).toContain('EXDATE:20261106T180000\r\n');
    const sat = r.events.find((e) => prop(e, 'RECURRENCE-ID')?.value === '20261016T180000')!;
    expect(prop(sat, 'DTSTART')?.value).toBe('20261017T100000');
    expect(prop(sat, 'DESCRIPTION')?.value).toBe('Mit Anna');
    const tue = r.events.find((e) => prop(e, 'RECURRENCE-ID')?.value === '20261023T180000')!;
    expect(prop(tue, 'DTSTART')?.value).toBe('20261027T180000');
    expect(prop(tue, 'CATEGORIES')?.value).toBe('Medizin\\, Termine');
    expect(r.instances.map((i) => i.start)).toEqual(['20261009T180000', '20261017T100000', '20261027T180000', '20261030T180000', '20261113T180000']);
    // the week items are never single events (the first one's id is the series id: three VEVENTs above are all of the series)
    for (const it of list.slice(1)) expect(r.ics).not.toContain(`UID:${it.id}@`);
  });

  it('fallback: a moved occurrence as EXDATE plus a single VEVENT of its own', () => {
    const routine = sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const r = seriesIcs([routine], [entry('2026-10-08', { movedDate: '2026-10-10' })], [], '20261011', { movedAs: 'exdate' });
    expect(r).toMatchObject({ series: 1, moved: 1 });
    expect(r.ics).toContain('EXDATE:20261008T070000\r\n');
    expect(r.ics).not.toContain('RECURRENCE-ID');
    const single = r.events.find((e) => prop(e, 'UID')?.value === 's1~2026-10-08@boardy')!;
    expect(prop(single, 'DTSTART')?.value).toBe('20261010T070000');
    expect(prop(single, 'RRULE')).toBeUndefined();
    expect(r.instances.map((i) => i.start).sort()).toEqual(['20261005T070000', '20261006T070000', '20261007T070000', '20261009T070000', '20261010T070000', '20261010T070000', '20261011T070000']);
  });

  it('R13-W6-B1: a week item in another column goes with its column (CATEGORIES, „Eine Spalte“), like the app’s calendar', () => {
    const friday = sec({ unit: 'week', every: 1, weekdays: [5], from: '2026-10-09', start: '18:00', end: '19:00' });
    const at = Date.UTC(2026, 9, 8, 6, 0, 0);
    // KW 42 where the rule puts it, but in „Medizin, Termine“ for this week only
    const list = [item({ id: 's1', recurrenceId: 's1', week: '2026-W41', date: '2026-10-09', start: '18:00', end: '19:00' }), item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', date: '2026-10-16', start: '18:00', end: '19:00', columnId: 'c2', updatedAt: at })];
    const all = seriesIcs([friday], [], list, '20261031');
    expect(all).toMatchObject({ exported: 1, series: 1, moved: 1 });
    const own = all.events.find((e) => prop(e, 'RECURRENCE-ID')?.value === '20261016T180000')!;
    expect([prop(own, 'DTSTART')?.value, prop(own, 'CATEGORIES')?.value, prop(own, 'SUMMARY')?.value, prop(own, 'LAST-MODIFIED')?.value]).toEqual(['20261016T180000', 'Medizin\\, Termine', 'Dehnen', '20261008T060000Z']);
    expect(all.instances.map((i) => i.start)).toEqual(['20261009T180000', '20261016T180000', '20261023T180000', '20261030T180000']);
    // only the series' column: that Friday is not in it
    const sport = seriesIcs([friday], [], list, '20261031', { columnIds: ['c1'] });
    expect(sport).toMatchObject({ exported: 1, series: 1, moved: 0 });
    expect(sport.ics).toContain('EXDATE:20261016T180000\r\n');
    expect(sport.instances.map((i) => i.start)).toEqual(['20261009T180000', '20261023T180000', '20261030T180000']);
    // only its own column: that Friday alone, as a single VEVENT (no RECURRENCE-ID without its master)
    const med = seriesIcs([friday], [], list, '20261031', { columnIds: ['c2'] });
    expect(med).toMatchObject({ exported: 1, series: 0, moved: 0 });
    expect(med.events.map((e) => [prop(e, 'UID')?.value, prop(e, 'DTSTART')?.value, prop(e, 'CATEGORIES')?.value, prop(e, 'RRULE'), prop(e, 'RECURRENCE-ID')])).toEqual([['s1~2026-10-16@boardy', '20261016T180000', 'Medizin\\, Termine', undefined, undefined]]);
    // a week with points in another column: each of its days with that column (the title is the series' everywhere)
    const daily = sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const week42 = [item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', columnId: 'c2', title: 'Dehnen' })];
    const points = seriesIcs([daily], [], week42, '20261025');
    expect(points).toMatchObject({ series: 1, moved: 7 });
    const overrides = points.events.filter((e) => prop(e, 'RECURRENCE-ID'));
    expect(overrides.map((e) => prop(e, 'RECURRENCE-ID')?.value)).toEqual(range(12, 18).map((d) => `${oct(d)}T070000`));
    expect(new Set(overrides.map((e) => `${prop(e, 'CATEGORIES')?.value}|${prop(e, 'SUMMARY')?.value}`))).toEqual(new Set(['Medizin\\, Termine|Dehnen']));
    // in the series' own column it is the same week item: nothing of its own
    expect(seriesIcs([daily], [], [{ ...week42[0], columnId: 'c1' }], '20261025')).toMatchObject({ series: 1, moved: 0 });
    expect(seriesIcs([daily], [], week42, '20261025', { columnIds: ['c2'] })).toMatchObject({ exported: 7, series: 0 });
    // the fallback writes it as EXDATE plus a single VEVENT as well
    const fallback = seriesIcs([friday], [], list, '20261031', { movedAs: 'exdate' });
    expect(fallback.ics).toContain('EXDATE:20261016T180000\r\n');
    expect(fallback.events.find((e) => prop(e, 'UID')?.value === 's1~2026-10-16@boardy')).toBeDefined();
  });

  it('a whole week skipped, done ones left out, an appointment series, the column filter, a time range that is gone', () => {
    const routine = sec({ unit: 'week', every: 1, weekdays: [1, 3, 5], from: '2026-10-05' });
    const week = seriesIcs([routine], [entry('2026-W42', { skipped: true })], [], '20261025');
    expect(week.ics).toContain('EXDATE;VALUE=DATE:20261012,20261014,20261016\r\n');
    const done = seriesIcs([routine], [entry('2026-10-05', { doneAt: MADE }), entry('2026-10-07', { doneAt: MADE })], [], '20261011', { includeDone: false });
    expect(done).toMatchObject({ skippedDone: 2 });
    expect(isoDatesOf(done.instances)).toEqual(['2026-10-09']);
    expect(seriesIcs([{ ...routine, kind: 'event', start: '18:00', end: '19:00' }]).ics).toContain('TRANSP:OPAQUE\r\n');
    expect(seriesIcs([routine]).ics).toContain('TRANSP:TRANSPARENT\r\n');
    const filtered = buildIcs([item({ id: 's1', recurrenceId: 's1', week: '2026-W41' })], columns, timeRanges, { now: NOW, recurrences: [routine], columnIds: ['c2'] });
    expect(filtered).toMatchObject({ exported: 0, series: 0, skippedWeekOnly: 0 });
    const broken = seriesIcs([{ ...routine, timeRangeId: 'weg' }], [], [item({ id: 's1', recurrenceId: 's1', week: '2026-W41' })]);
    expect(broken).toMatchObject({ exported: 0, series: 0, skippedInvalid: 1, skippedWeekOnly: 0 });
  });

  it('broken or odd data: nothing is written twice, nothing throws, every left-out occurrence is counted', () => {
    const friday = sec({ unit: 'week', every: 1, weekdays: [5], from: '2026-10-09', start: '18:00', end: '19:00' });
    const list = [
      item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', date: '2026-10-16', timeRangeId: 't1' }), // moved into a time range
      item({ id: weekItemId('s1', '2026-W43'), recurrenceId: 's1', week: '2026-W43', date: 'kaputt' }), // a date nobody can place
      item({ id: 'fremd', recurrenceId: 'weg', week: '2026-W41', date: '2026-10-09' }), // its series is gone: an ordinary item
    ];
    const daily = sec({ id: 'd1', seriesId: 'd1', unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const days = [entry('2026-10-06', { movedTimeRangeId: 'weg' }, 'd1'), entry('2026-10-07', { skipped: true }, 'nirgends')];
    const r = seriesIcs([friday, daily, sec({ id: 'leer', seriesId: 'leer', unit: 'day', every: 1, from: '2026-10-05', count: 0 })], days, list, '20261025');
    expect(r).toMatchObject({ series: 2, moved: 1, skippedInvalid: 2, exported: 3 });
    const ranged = r.events.find((e) => prop(e, 'RECURRENCE-ID')?.value === '20261016T180000')!;
    expect(prop(ranged, 'DTSTART')?.value).toBe('20261016T080000');
    expect(prop(ranged, 'DESCRIPTION')?.value).toBe('Zeitbereich: Vormittag (08:00–12:00)');
    expect(r.ics).toContain('EXDATE:20261023T180000\r\n'); // the broken day
    expect(r.ics).toContain('EXDATE:20261006T070000\r\n'); // the time range that is gone
    expect(r.ics).toContain('UID:fremd@boardy\r\n');
    expect(r.ics).not.toContain('UID:leer');
    // a series whose column is gone is not written (and counted); a section without a series id is ignored
    const lost = buildIcs([], columns, timeRanges, { now: NOW, recurrences: [{ ...daily, columnId: 'weg' }, { ...daily, id: 'x', seriesId: undefined as unknown as string }] });
    expect(lost).toMatchObject({ exported: 0, series: 0, skippedInvalid: 1 });
  });

  it('long EXDATE lines are folded (≤ 75 octets), complete when unfolded', () => {
    const routine = sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30' });
    const skipped = range(0, 29).map((k) => entry(addDays('2026-10-05', k * 2), { skipped: true }));
    const r = seriesIcs([routine], skipped, [], '20261231');
    for (const physical of r.ics.split('\r\n')) expect(Buffer.byteLength(physical, 'utf8')).toBeLessThanOrEqual(75);
    expect(unfoldIcs(r.ics).find((l) => l.startsWith('EXDATE:'))!.split(',')).toHaveLength(30);
    expect(r.instances).toHaveLength(88 - 30);
  });

  it('r13-g17 (G17-E3): the series’ note in every VEVENT of the series – each section, a moved day, a week item on its own; a week’s own note wins', () => {
    const desc = (r: { events: ReturnType<typeof parseIcsEvents> }, uid: string, recurrenceId?: string) =>
      prop(r.events.find((e) => prop(e, 'UID')?.value === `${uid}@boardy` && prop(e, 'RECURRENCE-ID')?.value === recurrenceId)!, 'DESCRIPTION')?.value;
    // daily, „Ab hier“ from the 14th: a VEVENT per section, both with the note of the first; a stale copy on the later section is passed over
    const [first, tail] = splitSeries([sec({ unit: 'day', every: 1, from: '2026-10-05', start: '07:00', end: '07:30', note: 'Laufschuhe mitnehmen' })], '2026-10-14', { now: NOW, change: { start: '06:30', end: '07:00' } })!;
    const daily = seriesIcs([first, { ...tail, note: 'alt' }], [entry('2026-10-08', { movedDate: '2026-10-10' })], [], '20261020');
    expect(daily.series).toBe(2);
    expect(desc(daily, 's1')).toBe('Laufschuhe mitnehmen');
    expect(desc(daily, 's1~2026-10-14')).toBe('Laufschuhe mitnehmen');
    expect(desc(daily, 's1', '20261008T070000')).toBe('Laufschuhe mitnehmen');
    // one day a week: the moved week item with a note of its own keeps it, the one without shows the series'
    const friday = sec({ unit: 'week', every: 1, weekdays: [5], from: '2026-10-09', start: '18:00', end: '19:00', note: 'Netz einpacken' });
    const weekItems = [
      item({ id: 's1', recurrenceId: 's1', week: '2026-W41', date: '2026-10-09', start: '18:00', end: '19:00' }),
      item({ id: weekItemId('s1', '2026-W42'), recurrenceId: 's1', week: '2026-W42', date: '2026-10-17', start: '10:00', end: '11:00', note: 'Mit Anna' }),
      item({ id: weekItemId('s1', '2026-W43'), recurrenceId: 's1', week: '2026-W43', date: '2026-10-21', start: '18:00', end: '19:00' }),
    ];
    const weekly = seriesIcs([friday], [], weekItems, '20261031');
    expect(weekly).toMatchObject({ series: 1, moved: 2 });
    expect(desc(weekly, 's1')).toBe('Netz einpacken');
    expect(desc(weekly, 's1', '20261016T180000')).toBe('Mit Anna');
    expect(desc(weekly, 's1', '20261023T180000')).toBe('Netz einpacken');
    // the fallback writes the moved one as a single VEVENT: the same note
    expect(desc(seriesIcs([friday], [], weekItems, '20261031', { movedAs: 'exdate' }), 's1~2026-10-23')).toBe('Netz einpacken');
    // a week item written on its own (its week led by a whole-week section) shows the series' note too
    const head = sec({ unit: 'day', every: 1, from: '2026-10-05', until: '2026-10-06', note: 'Laufschuhe mitnehmen' });
    const week = sec({ id: 's1~2026-10-07', unit: 'week', every: 1, from: '2026-10-07' });
    const own = seriesIcs([head, week], [], [item({ id: 's1', recurrenceId: 's1', week: '2026-W41', date: '2026-10-08' })], '20261031');
    expect(desc(own, 's1~2026-W41')).toBe('Laufschuhe mitnehmen');
    // without a series' note: no DESCRIPTION, as before
    expect(desc(seriesIcs([{ ...friday, note: undefined }], [], weekItems, '20261031'), 's1', '20261023T180000')).toBeUndefined();
  });

  it('r13-g17 (G17-E4): an estimated duration is never written – the same file with and without it (a day stays all day, a clock time keeps its end)', () => {
    const list = [item({ id: 'd1', title: 'Steuer', date: '2026-10-07' }), item({ id: 'd2', title: 'Anruf', date: '2026-10-08', start: '09:00', end: '09:30' }), item({ id: 'd3', title: 'Woche', week: '2026-W41' })];
    const plain = buildIcs(list, columns, timeRanges, { now: NOW });
    const timed = buildIcs(
      list.map((it) => ({ ...it, durationMin: 45 })),
      columns,
      timeRanges,
      { now: NOW },
    );
    expect(timed).toEqual(plain);
    expect(plain.ics).not.toContain('DURATION');
    const steuer = parseIcsEvents(timed.ics).find((e) => prop(e, 'UID')?.value === 'd1@boardy')!;
    expect([prop(steuer, 'DTSTART')?.value, prop(steuer, 'DTEND')?.value]).toEqual(['20261007', '20261008']);
  });
});

// ---------------------------------------------------------------------------------------------
// Property: the file holds exactly the app's occurrences, each once (W6 „Abnahme in Zahlen“)
// ---------------------------------------------------------------------------------------------

const BASE = '2026-09-07'; // a Monday
const HORIZON_DAYS = 3 * 371 - 1; // a Sunday: a day moved within its week stays inside
type Pattern = Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'monthBy'>;
const arbWeekdays: fc.Arbitrary<Weekday[]> = fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1, maxLength: 7 }).map((a) => [...a].sort((x, y) => x - y) as Weekday[]);
const arbPattern: fc.Arbitrary<Pattern> = fc.oneof(
  fc.record({ unit: fc.constant('day' as const), every: fc.integer({ min: 1, max: 30 }) }),
  fc.record({ unit: fc.constant('week' as const), every: fc.integer({ min: 1, max: 4 }), weekdays: arbWeekdays }),
  fc.record({ unit: fc.constant('month' as const), every: fc.integer({ min: 1, max: 3 }), monthBy: fc.constantFrom('day' as const, 'weekday' as const, 'lastWeekday' as const) }),
  fc.record({ unit: fc.constant('year' as const), every: fc.integer({ min: 1, max: 2 }) }),
);
const TIMES: DayTime[] = [{ kind: 'allDay' }, { kind: 'time', start: '07:00', end: '07:30' }, { kind: 'range', timeRangeId: 't1' }];
const arbTime = fc.integer({ min: 0, max: 2 }).map((k) => TIMES[k]);
const timeFields = (t: DayTime): Partial<Recurrence> => (t.kind === 'time' ? { start: t.start, end: t.end } : t.kind === 'range' ? { timeRangeId: t.timeRangeId } : {});
const arbEnd = fc.oneof(fc.constant({}), fc.record({ until: fc.integer({ min: 0, max: 500 }) }), fc.record({ count: fc.integer({ min: 1, max: 40 }) }));
const arbSecond = fc.oneof(
  fc.constant(undefined),
  fc.record({ kind: fc.constant('split' as const), at: fc.integer({ min: 0, max: 400 }), pattern: arbPattern, time: arbTime }),
  fc.record({ kind: fc.constant('pause' as const), at: fc.integer({ min: 1, max: 300 }), gap: fc.integer({ min: 1, max: 60 }), pattern: arbPattern, time: arbTime }),
);
const arbEntry = fc.record({
  offset: fc.integer({ min: 0, max: 450 }),
  // a move counts only on a day with points: it is drawn more often
  action: fc.constantFrom('skip' as const, 'done' as const, 'move' as const, 'move' as const, 'move' as const, 'skipWeek' as const),
  to: fc.integer({ min: 0, max: 6 }),
  time: fc.option(arbTime, { nil: undefined }),
});

function propSection(id: string, from: string, p: Pattern, t: DayTime, end: { until?: number; count?: number } = {}): Recurrence {
  const s = sec({ id, ...p, from, ...timeFields(t) });
  if (s.unit === 'month' && s.monthBy === 'lastWeekday') {
    const d = dateToDays(from);
    const { y, m } = civilFromDays(d);
    const next = dateToDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`);
    if (d + 7 < next) s.monthBy = 'weekday';
  }
  if (end.until !== undefined) s.until = addDays(from, end.until);
  if (end.count !== undefined) s.count = end.count;
  return s;
}

const valueOf = (date: string, t: DayTime) => {
  const d = date.replace(/-/g, '');
  return t.kind === 'time' ? `${d}T${t.start.replace(':', '')}00` : t.kind === 'range' ? `${d}T080000` : d;
};

describe('buildIcs: property – exactly the core’s occurrences, each once (r13-w6)', () => {
  it('500 random series (patterns of G1, ends, „Ab hier“, pauses, overlaps, exceptions, moves): expanded = core', () => {
    const horizon = addDays(BASE, HORIZON_DAYS);
    const stats = { sections: 0, moved: 0, skipped: 0, instances: 0 };
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), arbPattern, arbTime, arbEnd, arbSecond, fc.array(arbEntry, { maxLength: 14 }), (startOffset, pattern, time, end, second, raw) => {
        const from = addDays(BASE, startOffset);
        let sections = [propSection('s1', from, pattern, time, end)];
        if (second?.kind === 'split') sections.push(propSection(`s1~${addDays(from, second.at)}`, addDays(from, second.at), second.pattern, second.time));
        if (second?.kind === 'pause') {
          const head: Recurrence = { ...sections[0], until: addDays(from, second.at - 1), pause: {} };
          delete head.count;
          const tailFrom = addDays(from, second.at + second.gap);
          sections = [head, propSection(`s1~${tailFrom}`, tailFrom, second.pattern, second.time)];
        }
        const byId = new Map<string, RecurrenceDay>();
        for (const e of raw) {
          const date = addDays(BASE, e.offset);
          if (e.action === 'skipWeek') {
            const week = isoWeekOf(date);
            byId.set(`s1~${week}`, entry(week, { skipped: true }));
            continue;
          }
          const over: Partial<RecurrenceDay> = e.action === 'skip' ? { skipped: true } : e.action === 'done' ? { doneAt: MADE } : {};
          if (e.action === 'move') {
            const monday = addDays(date, -((dateToDays(date) + 3) % 7));
            over.movedDate = addDays(monday, e.to);
            if (e.time?.kind === 'time') Object.assign(over, { movedStart: '10:00', movedEnd: '10:45' });
            if (e.time?.kind === 'range') over.movedTimeRangeId = 't1';
          }
          byId.set(`s1~${date}`, entry(date, over));
        }
        const days = [...byId.values()];
        // expected: the core's occurrences, skipped ones out, each where the app's calendar puts it (calendarDays.ts)
        const idx = indexSeries('s1', sections, days, []);
        const expected: string[] = [];
        for (const r of resolvedIn(idx, dateToDays(BASE), dateToDays(horizon))) {
          if (r.occ.date === undefined || r.skipped) continue;
          const s = r.occ.section;
          const ruleTime: DayTime = s.timeRangeId !== undefined ? { kind: 'range', timeRangeId: s.timeRangeId } : s.start !== undefined && s.end !== undefined ? { kind: 'time', start: s.start, end: s.end } : { kind: 'allDay' };
          let date = r.occ.date;
          let at = ruleTime;
          if (r.points) {
            const e = idx.entries.get(r.occ.date);
            if (r.day !== undefined) date = daysToDate(r.day);
            if (e?.movedTimeRangeId !== undefined) at = { kind: 'range', timeRangeId: e.movedTimeRangeId };
            else if (e?.movedStart !== undefined && e.movedEnd !== undefined) at = { kind: 'time', start: e.movedStart, end: e.movedEnd };
          }
          expected.push(`${s.id}@boardy|${valueOf(r.occ.date, ruleTime)}|${valueOf(date, at)}`);
        }
        const out = buildIcs([], columns, timeRanges, { now: NOW, recurrences: sections, recurrenceDays: days });
        const got = expandIcs(out.ics, horizon.replace(/-/g, '')).map((i) => `${i.uid}|${i.recurrenceId}|${i.start}`);
        expect(got).toEqual([...expected].sort());
        // exactly one VEVENT per section with occurrences plus one per moved occurrence
        const events = parseIcsEvents(out.ics);
        expect(events.filter((e) => prop(e, 'RRULE'))).toHaveLength(out.series);
        expect(events).toHaveLength(out.series + out.moved);
        // the fallback holds the same days
        const fallback = buildIcs([], columns, timeRanges, { now: NOW, recurrences: sections, recurrenceDays: days, movedAs: 'exdate' });
        const starts = expandIcs(fallback.ics, horizon.replace(/-/g, '')).map((i) => i.start);
        expect(starts.sort()).toEqual(expected.map((x) => x.split('|')[2]).sort());
        stats.sections += out.series;
        stats.moved += out.moved;
        stats.skipped += unfoldIcs(out.ics).filter((l) => l.startsWith('EXDATE')).reduce((n, l) => n + l.split(',').length, 0);
        stats.instances += got.length;
      }),
      { seed: 20261030, numRuns: 500 },
    );
    expect(stats.moved).toBeGreaterThan(20);
    expect(stats.skipped).toBeGreaterThan(20);
    expect(stats.sections).toBeGreaterThan(500);
    if (process.env.ICS_STATS) writeFileSync(process.env.ICS_STATS, `${JSON.stringify(stats, null, 2)}\n`);
  }, 120_000);
});
