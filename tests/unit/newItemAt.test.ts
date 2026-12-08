import { describe, expect, it } from 'vitest';

import { newItemAt } from '../../src/core/domain/moveRules';

describe('newItemAt – neues Element per Klick im Kalender', () => {
  it('Ganztägig: nur Tag und Woche', () => {
    expect(newItemAt({ kind: 'allDay', date: '2026-10-08' }, 15, 60)).toEqual({ date: '2026-10-08', week: '2026-W41' });
  });

  it('Zeitbereich: Tag, Woche und Bereich, keine Uhrzeit', () => {
    expect(newItemAt({ kind: 'range', date: '2026-10-08', timeRangeId: 'tr1' }, 15, 60)).toEqual({ date: '2026-10-08', week: '2026-W41', timeRangeId: 'tr1' });
  });

  it('Uhrzeit: rundet auf den Rasterschritt ab und hängt die Standarddauer an', () => {
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 9 * 60 + 52 }, 15, 60)).toMatchObject({ start: '09:45', end: '10:45' });
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 9 * 60 + 52 }, 30, 90)).toMatchObject({ start: '09:30', end: '11:00' });
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 600 }, 15, 60)).toMatchObject({ start: '10:00', end: '11:00' });
  });

  it('Mitternacht und Tagesende: Beginn nie vor 00:00, Ende nie nach 23:59', () => {
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: -20 }, 15, 60)).toMatchObject({ start: '00:00', end: '01:00' });
    // 23:50 angeklickt, Dauer 60: der Beginn rückt nach vorn, damit das Ende 23:59 nicht überschreitet
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 23 * 60 + 50 }, 15, 60)).toMatchObject({ start: '22:59', end: '23:59' });
  });

  it('Dauer mindestens 15 min, auch bei unsinniger Standarddauer; Rasterschritt mindestens 1', () => {
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 600 }, 15, 5)).toMatchObject({ start: '10:00', end: '10:15' });
    expect(newItemAt({ kind: 'time', date: '2026-10-08', minute: 601.7 }, 0, 30)).toMatchObject({ start: '10:01', end: '10:31' });
  });

  it('Woche folgt dem Datum (ISO-Jahreswechsel)', () => {
    expect(newItemAt({ kind: 'allDay', date: '2027-01-01' }, 15, 60).week).toBe('2026-W53');
  });
});
