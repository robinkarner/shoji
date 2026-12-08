import { describe, expect, it } from 'vitest';

import { plural } from '../../src/core/domain/plural';

describe('plural', () => {
  it('nimmt die Einzahl nur bei genau 1', () => {
    expect(plural(1, 'Element', 'Elemente')).toBe('1 Element');
    expect(plural(1, 'Änderung', 'Änderungen')).toBe('1 Änderung');
  });

  it('nimmt sonst die Mehrzahl, auch bei 0', () => {
    expect(plural(0, 'Element', 'Elemente')).toBe('0 Elemente');
    expect(plural(2, 'Spalte', 'Spalten')).toBe('2 Spalten');
    expect(plural(426, 'Änderung', 'Änderungen')).toBe('426 Änderungen');
  });
});
