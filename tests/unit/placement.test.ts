import { describe, expect, it } from 'vitest';

import { durationMin, metaLabel, PRECISION_LABELS, precisionOf, timeLabel } from '../../src/core/domain/placement';
import type { TimeRange } from '../../src/core/domain/types';

const ranges: TimeRange[] = [
  { id: 'tr-abend', name: 'Abend', from: '18:00', to: '22:00', order: 0 },
  { id: 'tr-vm', name: 'Vormittag', from: '08:00', to: '12:00', order: 1 },
];

describe('precisionOf', () => {
  it('Woche · Tag · Zeitbereich · Uhrzeit', () => {
    expect(precisionOf({})).toBe(0);
    expect(precisionOf({ timeRangeId: 'tr-abend' })).toBe(0); // ohne Datum zählt nur die Woche
    expect(precisionOf({ date: '2026-10-06' })).toBe(1);
    expect(precisionOf({ date: '2026-10-06', timeRangeId: 'tr-abend' })).toBe(2);
    expect(precisionOf({ date: '2026-10-06', start: '14:00', end: '15:30' })).toBe(3);
    expect(precisionOf({ date: '2026-10-06', start: '14:00' })).toBe(1); // halbe Uhrzeit ist keine Stufe 3
  });
  it('PRECISION_LABELS deckt alle vier Stufen ab', () => {
    expect(Object.keys(PRECISION_LABELS)).toEqual(['0', '1', '2', '3']);
  });
});

describe('durationMin', () => {
  it('Minuten zwischen Von und Bis, sonst undefined', () => {
    expect(durationMin({ start: '14:00', end: '15:30' })).toBe(90);
    expect(durationMin({ start: '23:44', end: '23:59' })).toBe(15);
    expect(durationMin({ start: '14:00' })).toBeUndefined();
    expect(durationMin({ end: '15:00' })).toBeUndefined();
    expect(durationMin({})).toBeUndefined();
  });
});

describe('metaLabel', () => {
  it('Uhrzeit: „Di 14:00–15:30“, kompakt nur Beginn', () => {
    const it0 = { date: '2026-10-06', start: '14:00', end: '15:30' }; // Dienstag
    expect(metaLabel(it0, ranges)).toBe('Di 14:00–15:30');
    expect(metaLabel(it0, ranges, true)).toBe('Di 14:00');
  });
  it('Zeitbereich: „Do · Abend“; unbekannter Bereich → nur der Tag', () => {
    expect(metaLabel({ date: '2026-10-08', timeRangeId: 'tr-abend' }, ranges)).toBe('Do · Abend');
    expect(metaLabel({ date: '2026-10-08', timeRangeId: 'tr-abend' }, ranges, true)).toBe('Do · Abend');
    expect(metaLabel({ date: '2026-10-08', timeRangeId: 'gibt-es-nicht' }, ranges)).toBe('Do');
  });
  it('nur Tag → Wochentag; ohne Datum leer', () => {
    expect(metaLabel({ date: '2026-10-11' }, ranges)).toBe('So');
    expect(metaLabel({}, ranges)).toBe('');
    expect(metaLabel({ start: '14:00', end: '15:00' }, ranges)).toBe('');
  });
});

describe('timeLabel', () => {
  it('„HH:MM–HH:MM“ aus Minuten, geklemmt auf den Tag', () => {
    expect(timeLabel(14 * 60, 15 * 60 + 30)).toBe('14:00–15:30');
    expect(timeLabel(0, 15)).toBe('00:00–00:15');
    expect(timeLabel(23 * 60, 24 * 60 + 30)).toBe('23:00–23:59');
  });
});
