import { describe, expect, it } from 'vitest';

import { PAGE_STAGES, pageDates, pageDatesFrom, pageFirst, pageIndexOf, pageOfDate, pageStep, pageWindow, realignOrigin, stagedPages } from '../../src/core/layout/pager';

describe('pageStep / pageFirst', () => {
  it('Schrittweite je Ansicht', () => {
    expect(pageStep('week')).toBe(7);
    expect(pageStep('3day')).toBe(3);
    expect(pageStep('day')).toBe(1);
  });

  it('Woche beginnt am Montag, 3 Tage und Tag am Anker selbst', () => {
    expect(pageFirst('week', '2026-10-09')).toBe('2026-10-05');
    expect(pageFirst('week', '2026-10-05')).toBe('2026-10-05');
    expect(pageFirst('3day', '2026-10-09')).toBe('2026-10-09');
    expect(pageFirst('day', '2026-10-09')).toBe('2026-10-09');
  });
});

describe('pageDates', () => {
  it('Seite 0 ist die Seite des Ursprungs, ±1 die Nachbarn', () => {
    expect(pageDates('week', '2026-10-05', 0)[0]).toBe('2026-10-05');
    expect(pageDates('week', '2026-10-05', 0)).toHaveLength(7);
    expect(pageDates('week', '2026-10-05', 1)[0]).toBe('2026-10-12');
    expect(pageDates('week', '2026-10-05', -1)[6]).toBe('2026-10-04');
    expect(pageDates('3day', '2026-10-09', 1)).toEqual(['2026-10-12', '2026-10-13', '2026-10-14']);
    expect(pageDates('day', '2026-10-09', -2)).toEqual(['2026-10-07']);
  });

  it('Wochen laufen über den Jahreswechsel und die Sommerzeit ohne Tagesverlust', () => {
    expect(pageDates('week', '2026-12-28', 1)[0]).toBe('2027-01-04');
    expect(pageDates('week', '2026-10-19', 1)[0]).toBe('2026-10-26'); // Sommerzeit endet am 25.10.
    expect(pageDatesFrom('week', '2026-12-28')[4]).toBe('2027-01-01');
  });
});

describe('pageIndexOf', () => {
  it('Woche: ganzzahlig, Vor- und Folgewoche ±1', () => {
    expect(pageIndexOf('week', '2026-10-05', '2026-10-09')).toEqual({ index: 0, aligned: true });
    expect(pageIndexOf('week', '2026-10-05', '2026-10-14')).toEqual({ index: 1, aligned: true });
    expect(pageIndexOf('week', '2026-10-05', '2026-09-30')).toEqual({ index: -1, aligned: true });
  });

  it('3 Tage: nur Vielfache der Schrittweite sind ausgerichtet', () => {
    expect(pageIndexOf('3day', '2026-10-09', '2026-10-12')).toEqual({ index: 1, aligned: true });
    expect(pageIndexOf('3day', '2026-10-09', '2026-10-10')).toEqual({ index: 0, aligned: false });
  });

  it('Tag: immer ausgerichtet', () => {
    expect(pageIndexOf('day', '2026-10-09', '2026-11-09')).toEqual({ index: 31, aligned: true });
  });

  it('Seite → Tage → Seite bleibt gleich', () => {
    for (const mode of ['week', '3day', 'day'] as const) {
      const origin = pageFirst(mode, '2026-10-09');
      for (const i of [-5, -1, 0, 1, 7]) expect(pageIndexOf(mode, origin, pageDates(mode, origin, i)[0])).toEqual({ index: i, aligned: true });
    }
  });
});

describe('pageWindow', () => {
  it('in Ruhe: vor, jetzt, nach', () => {
    expect(pageWindow(4, 4)).toEqual([3, 4, 5]);
  });

  it('beim Blättern bleibt die verlassene Seite montiert, bis die Feder ruht', () => {
    expect(pageWindow(4, 5)).toEqual([3, 4, 5, 6]);
    expect(pageWindow(4, 2)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('pageOfDate', () => {
  it('Woche: Seite der Kalenderwoche des Datums', () => {
    expect(pageOfDate('week', '2026-10-05', '2026-10-11')).toBe(0);
    expect(pageOfDate('week', '2026-10-05', '2026-10-12')).toBe(1);
    expect(pageOfDate('week', '2026-10-05', '2026-10-04')).toBe(-1);
  });

  it('3 Tage: ein Datum mitten in der Seite rundet ab (nicht zur nächsten Seite)', () => {
    expect(pageOfDate('3day', '2026-10-05', '2026-10-07')).toBe(0);
    expect(pageOfDate('3day', '2026-10-05', '2026-10-08')).toBe(1);
    expect(pageOfDate('3day', '2026-10-05', '2026-10-04')).toBe(-1);
  });

  it('jedes Datum einer Seite liegt auf ihr', () => {
    for (const mode of ['week', '3day', 'day'] as const) {
      const origin = pageFirst(mode, '2026-10-09');
      for (const i of [-3, 0, 2]) for (const d of pageDates(mode, origin, i)) expect(pageOfDate(mode, origin, d)).toBe(i);
    }
  });
});

describe('realignOrigin', () => {
  it('der Anker landet ausgerichtet auf der gewünschten Seite', () => {
    for (const mode of ['week', '3day', 'day'] as const) {
      for (const keep of [-2, 0, 3]) {
        const origin = realignOrigin(mode, '2026-10-09', keep);
        expect(pageIndexOf(mode, origin, '2026-10-09')).toEqual({ index: keep, aligned: true });
      }
    }
  });

  it('Woche bleibt am Montag verankert', () => {
    expect(realignOrigin('week', '2026-10-09', 2)).toBe('2026-09-21');
    expect(realignOrigin('3day', '2026-10-09', 1)).toBe('2026-10-06');
  });
});

describe('stagedPages', () => {
  it('Stufe 0 nur die aktuelle Seite, Stufe 1 dazu die folgende, danach das volle Fenster', () => {
    expect(stagedPages(0, 4, 5)).toEqual([5]);
    expect(stagedPages(1, 4, 5)).toEqual([5, 6]);
    expect(stagedPages(PAGE_STAGES, 4, 5)).toEqual(pageWindow(4, 5));
    expect(stagedPages(-1, 0, 0)).toEqual([0]);
  });
});
