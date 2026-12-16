import { describe, expect, it } from 'vitest';

import { appendKey, appendKeys, cellItems, compareBySortKey, ensureSortKeys, keyAbove, keyForInsert } from '../../src/core/domain/sortKeys';
import type { Item, Patch } from '../../src/core/domain/types';

function item(id: string, sortKey: string, over: Partial<Item> = {}): Item {
  return { id, title: id, columnId: 'c1', week: '2026-W41', sortKey, createdAt: 1, updatedAt: 1, ...over };
}

function applyAll(items: Item[], patches: Patch[]): Item[] {
  return items.map((it) => {
    const p = patches.find((x) => x.itemId === it.id);
    return p ? { ...it, ...(p.after as Partial<Item>) } : it;
  });
}

function strictlyAscending(keys: string[]): boolean {
  return keys.every((k, i) => i === 0 || keys[i - 1] < k);
}

describe('compareBySortKey', () => {
  it('ordnet nach sortKey, bei Gleichstand nach Id (stabile Board-Reihenfolge)', () => {
    expect(compareBySortKey(item('b', 'a0'), item('a', 'a1'))).toBeLessThan(0);
    expect(compareBySortKey(item('a', 'a1'), item('b', 'a0'))).toBeGreaterThan(0);
    expect(compareBySortKey(item('a', 'a0'), item('b', 'a0'))).toBeLessThan(0);
    expect(compareBySortKey(item('b', 'a0'), item('a', 'a0'))).toBeGreaterThan(0);
    expect(compareBySortKey(item('a', 'a0'), item('a', 'a0'))).toBe(0);
    const sorted = [item('c', 'a0'), item('a', 'Zz'), item('b', 'a0')].sort(compareBySortKey);
    expect(sorted.map((i) => i.id)).toEqual(['a', 'b', 'c']); // „Z“ < „a“ (Codepunkt, wie fractional-indexing)
  });
});

describe('appendKey / appendKeys', () => {
  it('liegt hinter dem größten Schlüssel der Zelle, unabhängig von der Reihenfolge', () => {
    const cell = [item('a', 'a2'), item('b', 'a0'), item('c', 'a1')];
    const k = appendKey(cell);
    expect(k > 'a2').toBe(true);
    expect(appendKey([])).toBe('a0');
  });
  it('liefert n aufeinanderfolgende Schlüssel hinter dem Ende', () => {
    const keys = appendKeys([item('a', 'a0')], 3);
    expect(keys).toHaveLength(3);
    expect(strictlyAscending(['a0', ...keys])).toBe(true);
    expect(appendKeys([], 0)).toEqual([]);
  });
});

describe('keyForInsert', () => {
  it('ohne Dubletten: Schlüssel zwischen Vorgänger und Nachfolger, keine weiteren Patches', () => {
    const cell = [item('a', 'a0'), item('b', 'a2')];
    const { sortKey, rekey } = keyForInsert(cell, 1);
    expect(rekey).toEqual([]);
    expect(sortKey > 'a0' && sortKey < 'a2').toBe(true);
    expect(keyForInsert(cell, 0).sortKey < 'a0').toBe(true);
    expect(keyForInsert(cell, 2).sortKey > 'a2').toBe(true);
  });
  it('bei Dubletten (a0, a0) landet das Element exakt am Drop-Index und die ganze Zelle wird neu nummeriert', () => {
    const cell = [item('a', 'a0'), item('b', 'a0'), item('c', 'a1')];
    const moving = item('m', 'zz', { columnId: 'c2' });
    for (let idx = 0; idx <= cell.length; idx++) {
      const { sortKey, rekey } = keyForInsert(cell, idx);
      expect(rekey.length).toBeGreaterThan(0);
      const after = [...applyAll(cell, rekey), { ...moving, sortKey }].sort((x, y) => (x.sortKey < y.sortKey ? -1 : 1));
      expect(after.map((i) => i.id).indexOf('m')).toBe(idx);
      expect(strictlyAscending(after.map((i) => i.sortKey))).toBe(true);
    }
  });
  it('ungültiger Schlüssel in einer sonst sortierten Zelle: neu nummerieren statt werfen', () => {
    const cell = [item('a', 'a0'), item('b', 'b')]; // „b“ ist kein gültiger fractional-indexing-Schlüssel
    const { sortKey, rekey } = keyForInsert(cell, 1);
    expect(sortKey).toBe('a1');
    expect(rekey).toEqual([{ itemId: 'b', before: { sortKey: 'b' }, after: { sortKey: 'a2' } }]);
  });
  it('klemmt den Index auf die Zellgrenzen', () => {
    const cell = [item('a', 'a0')];
    expect(keyForInsert(cell, 99).sortKey > 'a0').toBe(true);
    expect(keyForInsert(cell, -5).sortKey < 'a0').toBe(true);
  });
});

describe('ensureSortKeys', () => {
  const items: Record<string, Item> = {
    x: item('x', 'a0'),
    y: item('y', 'a1'),
    t1: item('t1', 'a0', { columnId: 'c2' }),
    t2: item('t2', 'a1', { columnId: 'c2' }),
  };
  it('ergänzt bei Spaltenwechsel ohne sortKey einen Schlüssel ans Ende der Zielzelle (mit before)', () => {
    const [p] = ensureSortKeys(items, [{ itemId: 'x', before: { columnId: 'c1' }, after: { columnId: 'c2' } }]);
    expect(p.after.sortKey! > 'a1').toBe(true);
    expect(p.before.sortKey).toBe('a0');
  });
  it('lässt Patches mit sortKey oder ohne Zellwechsel unverändert', () => {
    const withKey: Patch = { itemId: 'x', before: {}, after: { columnId: 'c2', sortKey: 'b0' } };
    const noMove: Patch = { itemId: 'x', before: {}, after: { title: 'Neu' } };
    expect(ensureSortKeys(items, [withKey, noMove])).toEqual([withKey, noMove]);
  });
  it('mehrere Patches in dieselbe Zelle bekommen aufeinanderfolgende Schlüssel', () => {
    const out = ensureSortKeys(items, [
      { itemId: 'x', before: {}, after: { columnId: 'c2' } },
      { itemId: 'y', before: {}, after: { columnId: 'c2' } },
    ]);
    expect(strictlyAscending(['a1', out[0].after.sortKey!, out[1].after.sortKey!])).toBe(true);
  });
  it('cellItems sortiert nach sortKey und Id und lässt das bewegte Element aus', () => {
    expect(cellItems(items, '2026-W41', 'c1', 'x').map((i) => i.id)).toEqual(['y']);
    expect(cellItems(Object.values(items), '2026-W41', 'c2').map((i) => i.id)).toEqual(['t1', 't2']);
  });
});

describe('keyAbove (r12fs/fs3 Anf. 3, I8, W26)', () => {
  const cell = [item('a', 'a0'), item('b', 'a2'), item('c', 'a4')];

  it('lies between the floor and the next greater key of the cell – the item moves only as far as needed', () => {
    const k = keyAbove(cell, 'a2');
    expect(k > 'a2' && k < 'a4').toBe(true);
    // a floor from another cell (a time range gathers several columns) between two keys of this cell
    const between = keyAbove(cell, 'a1');
    expect(between > 'a1' && between < 'a2').toBe(true);
  });

  it('above the whole cell: after its last key; null floor: before its first key; empty cell', () => {
    const top = keyAbove(cell, 'a9');
    expect(top > 'a9').toBe(true);
    const first = keyAbove(cell, null);
    expect(first < 'a0').toBe(true);
    expect(typeof keyAbove([], 'a5')).toBe('string');
    expect(keyAbove([], 'a5') > 'a5').toBe(true);
  });

  it('unique in the cell, also when the floor equals a key of the cell or the cell holds duplicates', () => {
    const dup = [item('a', 'a0'), item('b', 'a3'), item('c', 'a3'), item('d', 'a5')];
    for (const floor of ['a0', 'a3', 'a5', 'a1']) {
      const k = keyAbove(dup, floor);
      expect(k > floor).toBe(true);
      expect(dup.some((it) => it.sortKey === k)).toBe(false);
    }
  });

  it('an invalid key falls back to a valid one instead of throwing', () => {
    expect(() => keyAbove([item('a', 'a0'), item('b', 'zzzz~')], 'a0')).not.toThrow();
    expect(() => keyAbove(cell, '~~')).not.toThrow();
  });
});
