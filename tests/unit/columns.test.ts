import { describe, expect, it } from 'vitest';

import { canAddColumn, canRemoveColumn, insertColumnAt, MAX_COLUMNS, nextColumnColorKey, removalTargets } from '../../src/core/domain/columns';
import { precisionLabel } from '../../src/core/domain/placement';
import { CATEGORY_COLOR_KEYS } from '../../src/core/domain/types';

describe('nextColumnColorKey', () => {
  it('nimmt die erste freie Farbe in Palettenreihenfolge', () => {
    expect(nextColumnColorKey([])).toBe('blue');
    expect(nextColumnColorKey([{ colorKey: 'blue' }, { colorKey: 'red' }])).toBe('violet');
    expect(nextColumnColorKey([{ colorKey: 'red' }])).toBe('blue');
  });
  it('bei voller Palette die am seltensten genutzte, bei Gleichstand die erste', () => {
    const all = CATEGORY_COLOR_KEYS.map((colorKey) => ({ colorKey }));
    expect(nextColumnColorKey(all)).toBe('blue');
    expect(nextColumnColorKey([...all, { colorKey: 'blue' }])).toBe('red');
  });
});

describe('canAddColumn', () => {
  it('erlaubt höchstens acht Spalten', () => {
    expect(MAX_COLUMNS).toBe(8);
    expect(canAddColumn(0)).toBe(true);
    expect(canAddColumn(7)).toBe(true);
    expect(canAddColumn(8)).toBe(false);
  });
});

describe('precisionLabel', () => {
  it('liefert deutsche Wörter für alle vier Stufen', () => {
    expect([0, 1, 2, 3].map((p) => precisionLabel(p as 0 | 1 | 2 | 3))).toEqual(['Woche', 'Tag', 'Zeitbereich', 'Uhrzeit']);
  });
});

describe('insertColumnAt', () => {
  const col = (id: string, order: number) => ({ id, order, updatedAt: 1 });
  const base = [col('a', 0), col('b', 1), col('c', 2)];

  it('ganz rechts: nur die neue Spalte ändert sich', () => {
    const out = insertColumnAt(base, 3, col('n', 99), 5);
    expect(out).toEqual([{ id: 'n', order: 3, updatedAt: 1 }]);
  });

  it('dazwischen: die neue Spalte bekommt die Stelle, spätere rücken lückenlos nach (mit neuem Zeitstempel)', () => {
    const out = insertColumnAt(base, 1, col('n', 99), 5);
    expect(out.map((c) => [c.id, c.order])).toEqual([
      ['n', 1],
      ['b', 2],
      ['c', 3],
    ]);
    expect(out.find((c) => c.id === 'b')?.updatedAt).toBe(5);
    expect(out.find((c) => c.id === 'n')?.updatedAt).toBe(1);
  });

  it('ganz links schiebt alle anderen', () => {
    const out = insertColumnAt(base, 0, col('n', 99), 5);
    expect(out.map((c) => [c.id, c.order]).sort()).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
      ['n', 0],
    ]);
  });

  it('ordnet zuerst nach order (unsortierte Eingabe, Lücken nach Löschungen)', () => {
    const out = insertColumnAt([col('c', 7), col('a', 2), col('b', 5)], 2, col('n', 99), 5);
    expect(out.map((c) => [c.id, c.order])).toEqual([
      ['a', 0],
      ['b', 1],
      ['n', 2],
      ['c', 3],
    ]);
  });

  it('klemmt den Index auf 0..Länge und verändert die Eingabe nicht', () => {
    const copy = JSON.parse(JSON.stringify(base));
    expect(insertColumnAt(base, -4, col('n', 99), 5).find((c) => c.id === 'n')?.order).toBe(0);
    expect(insertColumnAt(base, 40, col('n', 99), 5).find((c) => c.id === 'n')?.order).toBe(3);
    expect(base).toEqual(copy);
  });
});

describe('canRemoveColumn and removalTargets (Sammel-Nachbesserung Los B, P12-B5: one rule for board and manager)', () => {
  it('the last visible column stays, so does the only column; a hidden one may go while a visible one stays', () => {
    expect(canRemoveColumn(false, 2, 4)).toBe(true);
    expect(canRemoveColumn(false, 1, 4), 'the last visible one').toBe(false);
    expect(canRemoveColumn(true, 1, 4), 'a hidden one beside the last visible one').toBe(true);
    expect(canRemoveColumn(false, 1, 1), 'the only column').toBe(false);
    expect(canRemoveColumn(true, 0, 1)).toBe(false);
  });
  it('targets: the other columns in their order, hidden ones marked', () => {
    const cols = [
      { id: 'c', order: 2 },
      { id: 'a', order: 0 },
      { id: 'b', order: 1 },
    ];
    expect(removalTargets(cols, ['c'], 'a').map((t) => [t.column.id, t.hidden])).toEqual([
      ['b', false],
      ['c', true],
    ]);
  });
});
