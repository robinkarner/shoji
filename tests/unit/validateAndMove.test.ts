import { describe, expect, it } from 'vitest';

import {
  applyPatch,
  beforeOf,
  keepsRangeOnAllDay,
  moveToCell,
  newItemAt,
  placeAllDay,
  placeAtTime,
  placeInTimeRange,
  placeOnAllDayRow,
  placeOnDay,
  resizeEnd,
  resizeStart,
  shiftWeeks,
  spanTimes,
  toggleDone,
  unplace,
} from '../../src/core/domain/moveRules';
import { precisionOf } from '../../src/core/domain/placement';
import type { Item, TimeRange } from '../../src/core/domain/types';
import {
  MIN_DURATION_MIN,
  TITLE_MAX,
  timeRangeErrors,
  type ValidationCode,
  validateItem,
  validateTimeRange,
  validateTimeRangeSet,
  validateTimeRanges,
} from '../../src/core/domain/validate';

const ctx = { columns: [{ id: 'c1' }, { id: 'c2' }], timeRanges: [{ id: 'tr1' }] };

function item(over: Partial<Item> = {}): Item {
  return { id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: 1, updatedAt: 1, ...over };
}

describe('validateItem', () => {
  it('I1 Titel-Länge', () => {
    expect(validateItem(item({ title: ' ' }), ctx).map((e) => e.code)).toContain('TITLE_LENGTH');
    expect(validateItem(item({ title: 'x'.repeat(121) }), ctx).map((e) => e.code)).toContain('TITLE_LENGTH');
    expect(validateItem(item(), ctx)).toEqual([]);
  });
  it('I2 Spalte muss existieren', () => {
    expect(validateItem(item({ columnId: 'nope' }), ctx).map((e) => e.code)).toContain('COLUMN_MISSING');
  });
  it('I3 Datum muss in der Woche liegen', () => {
    expect(validateItem(item({ date: '2026-10-12' }), ctx).map((e) => e.code)).toContain('WEEK_MISMATCH');
    expect(validateItem(item({ date: '2026-10-07' }), ctx)).toEqual([]);
  });
  it('I4 Zeitfelder brauchen ein Datum', () => {
    expect(validateItem(item({ start: '10:00', end: '11:00' }), ctx).map((e) => e.code)).toContain('TIME_WITHOUT_DATE');
  });
  it('I5 Zeitbereich und Uhrzeit schließen sich aus', () => {
    const codes = validateItem(item({ date: '2026-10-07', timeRangeId: 'tr1', start: '10:00', end: '11:00' }), ctx).map((e) => e.code);
    expect(codes).toContain('RANGE_AND_TIME');
  });
  it('I6 Ende ≥ 15 min nach Start', () => {
    expect(validateItem(item({ date: '2026-10-07', start: '10:00', end: '10:10' }), ctx).map((e) => e.code)).toContain('TIME_ORDER');
    expect(validateItem(item({ date: '2026-10-07', start: '10:00', end: '10:15' }), ctx)).toEqual([]);
  });
  it('I8 sortKey ist in der Zelle eindeutig (nur mit Zellkontext geprüft)', () => {
    const cell = [item({ id: 'other', sortKey: 'a0' }), item()];
    expect(validateItem(item(), { ...ctx, cellItems: cell }).map((e) => e.code)).toContain('SORT_DUPLICATE');
    expect(validateItem(item({ sortKey: 'a1' }), { ...ctx, cellItems: cell })).toEqual([]);
    expect(validateItem(item(), ctx)).toEqual([]); // das Element selbst zählt nicht als Dublette
  });
});

describe('validateItem: je Verstoß genau ein Fehlercode (I1–I6)', () => {
  const d = '2026-10-07'; // Mittwoch in 2026-W41
  it.each<[string, Partial<Item>, ValidationCode]>([
    ['I1 Titel nur Leerzeichen', { title: '   ' }, 'TITLE_LENGTH'],
    ['I1 Titel mit 121 Zeichen', { title: 'x'.repeat(TITLE_MAX + 1) }, 'TITLE_LENGTH'],
    ['I1 Titel mit 121 Emoji (Code-Points)', { title: '🏃'.repeat(TITLE_MAX + 1) }, 'TITLE_LENGTH'],
    ['I2 Spalte fehlt', { columnId: 'nope' }, 'COLUMN_MISSING'],
    ['I3 Woche 2026-W54', { week: '2026-W54' }, 'WEEK_INVALID'],
    ['I3 Woche 2025-W53 (2025 hat 52 Wochen)', { week: '2025-W53' }, 'WEEK_INVALID'],
    ['I3 Woche ohne „W“', { week: '2026-41' }, 'WEEK_INVALID'],
    ['I3 Woche 0999-W53 (frühes Jahr: Code statt Ausnahme)', { week: '0999-W53' }, 'WEEK_INVALID'],
    ['I3 Woche 0000-W53', { week: '0000-W53' }, 'WEEK_INVALID'],
    ['I3 Woche mit dreistelligem Jahr', { week: '999-W01' }, 'WEEK_INVALID'],
    ['I3 0000-01-01 liegt in -0001-W52, nicht in 0000-W01', { week: '0000-W01', date: '0000-01-01' }, 'WEEK_MISMATCH'],
    ['I3 Datum 2026-02-30', { date: '2026-02-30' }, 'DATE_INVALID'],
    ['I3 Datum im falschen Format', { date: '7.10.2026' }, 'DATE_INVALID'],
    ['I3 Datum außerhalb der Woche', { date: '2026-10-12' }, 'WEEK_MISMATCH'],
    ['I4 Zeitbereich ohne Datum', { timeRangeId: 'tr1' }, 'TIME_WITHOUT_DATE'],
    ['I4 Uhrzeit ohne Datum', { start: '10:00', end: '11:00' }, 'TIME_WITHOUT_DATE'],
    ['I5 Zeitbereich und Uhrzeit', { date: d, timeRangeId: 'tr1', start: '10:00', end: '11:00' }, 'RANGE_AND_TIME'],
    ['Zeitbereich existiert nicht', { date: d, timeRangeId: 'gibt-es-nicht' }, 'TIME_RANGE_MISSING'],
    ['nur Start ohne Ende', { date: d, start: '10:00' }, 'TIME_INVALID'],
    ['nur Ende ohne Start', { date: d, end: '10:00' }, 'TIME_INVALID'],
    ['24:00 ist keine Uhrzeit (Ende ≤ 23:59)', { date: d, start: '23:00', end: '24:00' }, 'TIME_INVALID'],
    ['I6 Ende vor Start', { date: d, start: '11:00', end: '10:00' }, 'TIME_ORDER'],
    ['I6 Ende gleich Start', { date: d, start: '11:00', end: '11:00' }, 'TIME_ORDER'],
    ['I6 nur 14 min', { date: d, start: '10:00', end: '10:14' }, 'TIME_ORDER'],
  ])('%s → %s', (_name, over, code) => {
    expect(validateItem(item(over), ctx).map((e) => e.code)).toEqual([code]);
  });

  it.each<[string, Partial<Item>]>([
    ['Titel mit genau 1 Zeichen', { title: 'x' }],
    ['Titel mit genau 120 Zeichen', { title: 'x'.repeat(TITLE_MAX) }],
    ['Titel mit 120 Emoji (240 UTF-16-Einheiten)', { title: '🏃'.repeat(TITLE_MAX) }],
    ['Titel aus 1 Emoji', { title: '🏃' }],
    ['Titel mit Leerraum, nach Trim 1 Zeichen', { title: '  x  ' }],
    ['KW 53 mit 1. Jänner des Folgejahres', { week: '2026-W53', date: '2027-01-01' }],
    ['frühes Jahr 0999-W01 mit Datum 0999-01-04', { week: '0999-W01', date: '0999-01-04' }],
    ['0999-W01 beginnt am 0998-12-31', { week: '0999-W01', date: '0998-12-31' }],
    ['Stufe 2 mit bekanntem Zeitbereich', { date: d, timeRangeId: 'tr1' }],
    ['genau 15 min bis 23:59', { date: d, start: '23:44', end: '23:59' }],
    ['genau 15 min ab Mitternacht', { date: d, start: '00:00', end: '00:15' }],
  ])('gültig: %s', (_name, over) => {
    expect(validateItem(item(over), ctx)).toEqual([]);
  });

  it('Mindestdauer und Titelgrenze sind die Planwerte', () => {
    expect(MIN_DURATION_MIN).toBe(15);
    expect(TITLE_MAX).toBe(120);
  });

  it('I1 zählt Code-Points (deterministisch, ohne Intl.Segmenter): eine ZWJ-Familie zählt 7', () => {
    const family = '👨‍👩‍👧‍👦'; // 4 Personen + 3 Verbinder, 11 UTF-16-Einheiten
    expect(validateItem(item({ title: family.repeat(17) }), ctx)).toEqual([]); // 119 Code-Points
    expect(validateItem(item({ title: family.repeat(18) }), ctx).map((e) => e.code)).toEqual(['TITLE_LENGTH']); // 126
  });

  it('mehrere Verstöße liefern alle Codes mit Feld', () => {
    const errors = validateItem(item({ title: '', columnId: 'nope', start: '10:00', end: '11:00' }), ctx);
    expect(errors.map((e) => [e.code, e.field])).toEqual([
      ['TITLE_LENGTH', 'title'],
      ['COLUMN_MISSING', 'columnId'],
      ['TIME_WITHOUT_DATE', 'date'],
    ]);
  });
});

describe('applyPatch', () => {
  it('löscht ein Feld bei undefined UND bei null (persistiertes Undo-Log)', () => {
    const it0 = item({ date: '2026-10-07', note: 'x' });
    const next = applyPatch(it0, { date: undefined, note: null as unknown as undefined, title: 'Neu' });
    expect(next.date).toBeUndefined();
    expect('date' in next).toBe(false);
    expect('note' in next).toBe(false);
    expect(next.title).toBe('Neu');
  });
});

describe('validateTimeRanges (I7)', () => {
  const tr = (id: string, from: string, to: string): TimeRange => ({ id, name: id, from, to, order: 0 });
  it('berührende Bereiche überschneiden sich nicht', () => {
    expect(validateTimeRanges([tr('a', '12:00', '13:00'), tr('b', '13:00', '14:00')])).toEqual([]);
  });
  it('überlappende Bereiche werden gemeldet', () => {
    const o = validateTimeRanges([tr('a', '12:00', '13:30'), tr('b', '13:00', '14:00')]);
    expect(o).toHaveLength(1);
    expect([o[0].a.id, o[0].b.id].sort()).toEqual(['a', 'b']);
  });
  it('enthaltener Bereich und mehrere Paare werden einzeln gemeldet, nach Beginn sortiert', () => {
    const o = validateTimeRanges([tr('c', '10:00', '11:00'), tr('a', '08:00', '18:00'), tr('b', '09:00', '10:30')]);
    expect(o.map((x) => [x.a.id, x.b.id])).toEqual([
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
    ]);
  });

  it('validateTimeRange: Name, HH:MM und from < to mit Code', () => {
    expect(validateTimeRange(tr('a', '08:00', '12:00'))).toEqual([]);
    expect(validateTimeRange(tr('a', '14:00', '13:00')).map((e) => [e.code, e.rangeId])).toEqual([['RANGE_ORDER', 'a']]);
    expect(validateTimeRange(tr('a', '13:00', '13:00')).map((e) => e.code)).toEqual(['RANGE_ORDER']);
    expect(validateTimeRange(tr('a', '8:00', '12:00')).map((e) => e.code)).toEqual(['RANGE_INVALID']);
    expect(validateTimeRange(tr('a', '22:00', '24:00')).map((e) => e.code)).toEqual(['RANGE_INVALID']);
    expect(validateTimeRange({ name: ' ', from: '08:00', to: '09:00' }).map((e) => e.code)).toEqual(['RANGE_NAME']);
    expect(validateTimeRange({ name: '', from: 'x', to: 'y' }).map((e) => e.code)).toEqual(['RANGE_NAME', 'RANGE_INVALID']);
    // fehlender Name aus einem fremden Import wirft nicht, sondern wird gemeldet
    expect(validateTimeRange({ name: undefined as unknown as string, from: '08:00', to: '09:00' }).map((e) => e.code)).toEqual(['RANGE_NAME']);
  });

  it('validateTimeRangeSet: RANGE_OVERLAP mit Paar, berührende Bereiche sind gültig', () => {
    expect(validateTimeRangeSet([tr('a', '08:00', '12:00'), tr('b', '12:00', '13:00'), tr('c', '13:00', '23:59')])).toEqual([]);
    const errors = validateTimeRangeSet([tr('b', '13:00', '14:00'), tr('a', '12:00', '13:30')]);
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('RANGE_OVERLAP');
    expect(errors[0].pair).toEqual(['a', 'b']);
    expect(errors[0].message).toBe('Zeitbereiche „a“ und „b“ überschneiden sich');
  });

  it('validateTimeRangeSet: verkehrte Bereiche melden RANGE_ORDER und nehmen am Überschneidungstest nicht teil', () => {
    const errors = validateTimeRangeSet([tr('a', '14:00', '13:00'), tr('b', '12:00', '15:00'), tr('c', 'kaputt', '15:00')]);
    expect(errors.map((e) => [e.code, e.rangeId])).toEqual([
      ['RANGE_ORDER', 'a'],
      ['RANGE_INVALID', 'c'],
    ]);
    expect(errors[0].message).toBe('Zeitbereich „a“: Bis muss nach Von liegen');
    expect(validateTimeRangeSet([])).toEqual([]);
    // ohne Namen nennt die Meldung die Id
    expect(validateTimeRangeSet([{ ...tr('tr-9', '08:00', '09:00'), name: '' }]).map((e) => e.message)).toEqual(['Zeitbereich „tr-9“: Name fehlt']);
  });

  it('timeRangeErrors liefert die Editor-Meldungen ohne Präfix', () => {
    expect(timeRangeErrors({ name: 'Abend', from: '18:00', to: '22:00' })).toEqual([]);
    expect(timeRangeErrors({ name: '', from: '18:00', to: '22:00' })).toEqual(['Name fehlt']);
    expect(timeRangeErrors({ name: 'Abend', from: '18:00', to: '1800' })).toEqual(['Von/Bis müssen HH:MM sein']);
    expect(timeRangeErrors({ name: 'Abend', from: '22:00', to: '18:00' })).toEqual(['Bis muss nach Von liegen']);
  });
});

describe('moveRules halten die Invarianten', () => {
  it('shiftWeeks behält Wochentag und Zeit', () => {
    const it0 = item({ date: '2026-10-07', start: '14:00', end: '15:00' });
    const p = shiftWeeks(it0, 2);
    expect(p).toEqual({ date: '2026-10-21', week: '2026-W43' });
    const moved = applyPatch(it0, p);
    expect(validateItem(moved, ctx)).toEqual([]);
    expect(moved.start).toBe('14:00');
  });
  it('shiftWeeks ohne Datum wechselt nur die Woche', () => {
    expect(shiftWeeks(item(), -1)).toEqual({ week: '2026-W40' });
    expect(shiftWeeks(item(), 0)).toEqual({});
  });
  it('moveToCell in andere Woche verschiebt das Datum um 7·n', () => {
    const p = moveToCell(item({ date: '2026-10-07', timeRangeId: 'tr1' }), '2026-W42', 'c2', 'b0');
    expect(p).toEqual({ columnId: 'c2', sortKey: 'b0', date: '2026-10-14', week: '2026-W42' });
  });
  it('placeAtTime leert den Zeitbereich und hält die Dauer', () => {
    const p = placeAtTime(item({ date: '2026-10-07', timeRangeId: 'tr1' }), '2026-10-08', 9 * 60, 60);
    expect(p).toEqual({ date: '2026-10-08', week: '2026-W41', timeRangeId: undefined, start: '09:00', end: '10:00' });
    expect(precisionOf(applyPatch(item(), p))).toBe(3);
  });
  it('placeInTimeRange leert die Uhrzeit', () => {
    const p = placeInTimeRange(item({ date: '2026-10-07', start: '09:00', end: '10:00' }), '2026-10-07', 'tr1');
    const moved = applyPatch(item({ date: '2026-10-07', start: '09:00', end: '10:00' }), p);
    expect(moved.start).toBeUndefined();
    expect(moved.timeRangeId).toBe('tr1');
    expect(precisionOf(moved)).toBe(2);
  });
  it('placeOnDay und unplace', () => {
    expect(placeOnDay(item(), '2026-10-09')).toEqual({ date: '2026-10-09', week: '2026-W41' });
    const un = applyPatch(item({ date: '2026-10-09', start: '09:00', end: '10:00' }), unplace(item()));
    expect(un.date).toBeUndefined();
    expect(un.start).toBeUndefined();
    expect(precisionOf(un)).toBe(0);
  });
  it('resize hält Mindestdauer und Tagesgrenze', () => {
    const it0 = item({ date: '2026-10-07', start: '10:00', end: '11:00' });
    expect(resizeEnd(it0, 10 * 60 + 5)).toEqual({ end: '10:15' });
    expect(resizeEnd(it0, 25 * 60)).toEqual({ end: '23:59' });
    expect(resizeStart(it0, 10 * 60 + 50)).toEqual({ start: '10:45' });
  });
  it('beforeOf liefert die berührten Felder für Undo', () => {
    const it0 = item({ date: '2026-10-07' });
    const p = unplace(it0);
    const before = beforeOf(it0, p);
    expect(before).toEqual({ date: '2026-10-07', timeRangeId: undefined, start: undefined, end: undefined });
    expect(applyPatch(applyPatch(it0, p), before)).toEqual(it0);
  });
  it('placeOnDay behält Zeitbereich und Uhrzeit (Stufe bleibt)', () => {
    const timed = item({ date: '2026-10-07', start: '14:00', end: '15:00' });
    const moved = applyPatch(timed, placeOnDay(timed, '2026-10-16'));
    expect(moved).toMatchObject({ date: '2026-10-16', week: '2026-W42', start: '14:00', end: '15:00' });
    expect(precisionOf(moved)).toBe(3);
  });
  it('placeAllDay setzt Stufe 1: Tag und Woche, Zeitbereich und Uhrzeit leer („Ganztägig“-Zeile)', () => {
    const ranged = item({ date: '2026-10-07', timeRangeId: 'tr1' });
    const timed = item({ date: '2026-10-07', start: '14:00', end: '15:00' });
    for (const src of [item(), item({ date: '2026-10-07' }), ranged, timed]) {
      const p = placeAllDay(src, '2026-10-08');
      // r13-kd7 (KV-10 row 3): leaving a clock time keeps its duration as the estimate
      expect(p).toEqual({ date: '2026-10-08', week: '2026-W41', timeRangeId: undefined, start: undefined, end: undefined, ...(src === timed ? { durationMin: 60 } : {}) });
      const moved = applyPatch(src, p);
      expect(precisionOf(moved)).toBe(1);
      expect('start' in moved || 'end' in moved || 'timeRangeId' in moved).toBe(false);
      expect(validateItem(moved, ctx)).toEqual([]);
      expect(applyPatch(moved, beforeOf(src, p))).toEqual(src);
    }
    // anderer Tag in einer anderen Woche: Woche wandert mit
    expect(placeAllDay(timed, '2027-01-01')).toMatchObject({ date: '2027-01-01', week: '2026-W53' });
  });
  // r13-kf2 (Anf. 5b): the drop on the hour view's all-day row – a range item keeps its range, only its day changes
  it('placeOnAllDayRow: in the hour view a range item keeps its range (Stufe 2), the day changes; every other item becomes Stufe 1', () => {
    const ranged = item({ date: '2026-10-07', timeRangeId: 'tr1', sortKey: 'a7' });
    const p = placeOnAllDayRow(ranged, '2026-10-08', true);
    expect(p).toEqual({ date: '2026-10-08', week: '2026-W41', timeRangeId: 'tr1', start: undefined, end: undefined });
    const moved = applyPatch(ranged, p);
    expect(precisionOf(moved)).toBe(2);
    expect(moved.sortKey, 'the board key stays').toBe('a7');
    expect(validateItem(moved, ctx)).toEqual([]);
    expect(applyPatch(moved, beforeOf(ranged, p))).toEqual(ranged);
    // back on its own day: no change at all (no undo entry, the store drops an empty patch)
    expect(applyPatch(ranged, placeOnAllDayRow(ranged, '2026-10-07', true))).toEqual(ranged);
    // the counter-cases: the band view, an all-day item, a timed item (also one with a range) – Stufe 1 as before (placeAllDay)
    expect(placeOnAllDayRow(ranged, '2026-10-08', false)).toEqual(placeAllDay(ranged, '2026-10-08'));
    for (const src of [item({ date: '2026-10-07' }), item({ date: '2026-10-07', start: '14:00', end: '15:00' }), item({ date: '2026-10-07', timeRangeId: 'tr1', start: '09:00', end: '10:00' })]) {
      expect(keepsRangeOnAllDay(src, true)).toBe(false);
      expect(placeOnAllDayRow(src, '2026-10-08', true)).toEqual(placeAllDay(src, '2026-10-08'));
    }
    // a range that no longer exists stays too (the item is never stripped of it)
    expect(placeOnAllDayRow(item({ date: '2026-10-07', timeRangeId: 'tr-gone' }), '2026-10-09', true)).toMatchObject({ timeRangeId: 'tr-gone', date: '2026-10-09' });
  });
  it('toggleDone setzt und löscht doneAt (Hin und Zurück)', () => {
    const open = item();
    const p1 = toggleDone(open, 1_790_000_000_000);
    expect(p1).toEqual({ doneAt: 1_790_000_000_000 });
    const done = applyPatch(open, p1);
    const p2 = toggleDone(done, 1_790_000_100_000);
    expect(p2).toEqual({ doneAt: undefined });
    const reopened = applyPatch(done, p2);
    expect('doneAt' in reopened).toBe(false);
    expect(reopened).toEqual(open);
  });
  it('resize ohne Uhrzeit liefert keinen Patch; resizeStart hält Mindestdauer und Mitternacht', () => {
    expect(resizeEnd(item({ date: '2026-10-07' }), 600)).toEqual({});
    expect(resizeStart(item({ date: '2026-10-07' }), 600)).toEqual({});
    const it0 = item({ date: '2026-10-07', start: '00:30', end: '01:00' });
    expect(resizeStart(it0, -45)).toEqual({ start: '00:00' });
    expect(resizeStart(it0, 59.6)).toEqual({ start: '00:45' });
  });
  it('spanTimes/newItemAt „span“ (KAL-06): Von–Bis wie gezogen, Reihenfolge egal, Mindestdauer und 23:59, gültig', () => {
    expect(spanTimes(9 * 60, 10 * 60 + 30)).toEqual({ start: '09:00', end: '10:30' });
    expect(spanTimes(10 * 60 + 15, 9 * 60)).toEqual({ start: '09:00', end: '10:15' });
    expect(spanTimes(600, 605)).toEqual({ start: '10:00', end: '10:15' });
    expect(spanTimes(23 * 60 + 50, 24 * 60 + 30)).toEqual({ start: '23:44', end: '23:59' });
    expect(spanTimes(-20, 30)).toEqual({ start: '00:00', end: '00:30' });
    expect(spanTimes(599.6, 690.4)).toEqual({ start: '10:00', end: '11:30' });
    const p = newItemAt({ kind: 'span', date: '2026-10-08', startMin: 9 * 60, endMin: 10 * 60 + 30 }, 15, 60);
    expect(p).toEqual({ date: '2026-10-08', week: '2026-W41', start: '09:00', end: '10:30' });
    const created = { ...item(), ...p };
    expect(validateItem(created, ctx)).toEqual([]);
    expect(precisionOf(created)).toBe(3);
    // Snap und Standarddauer gelten für die Spanne nicht (die Dauer ist gezogen)
    expect(newItemAt({ kind: 'span', date: '2026-10-08', startMin: 9 * 60 + 7, endMin: 9 * 60 + 52 }, 15, 60)).toMatchObject({ start: '09:07', end: '09:52' });
  });
  it('placeAtTime klemmt an die Tagesgrenze und erzwingt 15 min Mindestdauer', () => {
    expect(placeAtTime(item(), '2026-10-07', 23 * 60 + 30, 60)).toMatchObject({ start: '22:59', end: '23:59' });
    expect(placeAtTime(item(), '2026-10-07', -30, 60)).toMatchObject({ start: '00:00', end: '01:00' });
    expect(placeAtTime(item(), '2026-10-07', 600, 5)).toMatchObject({ start: '10:00', end: '10:15' });
  });
});
