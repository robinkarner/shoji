import { generateKeyBetween } from 'fractional-indexing';
import { describe, expect, it } from 'vitest';

import { compareBySortKey } from '../../src/core/domain/sortKeys';
import { type BoardEntry, type ListEntry, type ListInsertInput, listInsertKey } from '../../src/core/layout/neighbourRule';
import { mulberry32 } from '../../src/core/store/seed';

// r13-kd6b (Paket KD6b requirement 1, KD6b-E2): the neighbour rule of a drop at a shown place of a section or the all-day row – the
// list shows items of several board cells in one order (key, then id); the drop's key puts the item exactly there (1), next to its
// neighbour of the same column in the board (2), keeps its place without one (3), and never moves another item in its cell (4).

const W = '2026-W45';
const W2 = '2026-W46';

function e(id: string, sortKey: string, columnId: string, week = W): BoardEntry {
  return { id, sortKey, columnId, week };
}

/** The board after the result: the item's new key and the re-keyed neighbours. */
function applied(board: readonly BoardEntry[], item: BoardEntry, sortKey: string | undefined, rekey: { itemId: string; after: { sortKey?: string } }[]): BoardEntry[] {
  const keys = new Map(rekey.map((p) => [p.itemId, p.after.sortKey ?? '']));
  const out = board.filter((b) => b.id !== item.id).map((b) => (keys.has(b.id) ? { ...b, sortKey: keys.get(b.id) ?? b.sortKey } : b));
  out.push({ ...item, sortKey: sortKey ?? item.sortKey });
  return out;
}

function cellIds(board: readonly BoardEntry[], week: string, columnId: string): string[] {
  return board
    .filter((b) => b.week === week && b.columnId === columnId)
    .sort(compareBySortKey)
    .map((b) => b.id);
}

/** The shown list's sortable part after the drop, in the list's order (key, then id). */
function shownAfter(list: readonly ListEntry[], board: readonly BoardEntry[], itemId: string): string[] {
  const now = new Map(board.map((b) => [b.id, b]));
  return [...list.filter((x) => !x.fixed && x.id !== itemId).map((x) => now.get(x.id) ?? x), now.get(itemId) as BoardEntry].sort(compareBySortKey).map((x) => x.id);
}

/** Checks rules (1) and (4) for a result and returns the board after it. */
function check(input: ListInsertInput): { board: BoardEntry[]; sortKey: string | undefined; rekeyed: string[] } {
  const r = listInsertKey(input);
  expect(r.exact, 'rule (1) met').toBe(true);
  const after = applied(input.board, input.item, r.sortKey, r.rekey);
  // (1) the item stands at the shown place, the others keep their order
  const sortable = input.list.filter((x) => !x.fixed && x.id !== input.item.id).map((x) => x.id);
  const lead = input.list.filter((x) => x.fixed === 'lead').length;
  const want = [...sortable];
  want.splice(r.index - lead, 0, input.item.id);
  expect(shownAfter(input.list, after, input.item.id)).toEqual(want);
  // (4) no other item moves in its cell; keys stay unique in the item's cell
  const cells = new Set(input.board.map((b) => `${b.week}|${b.columnId}`));
  for (const c of cells) {
    const [week, col] = c.split('|');
    const before = cellIds(input.board, week, col).filter((id) => id !== input.item.id);
    expect(cellIds(after, week, col).filter((id) => id !== input.item.id), `cell ${c}`).toEqual(before);
  }
  const own = after.filter((b) => b.week === input.item.week && b.columnId === input.item.columnId).map((b) => b.sortKey);
  expect(new Set(own).size, 'unique keys in the cell').toBe(own.length);
  return { board: after, sortKey: r.sortKey, rekeyed: r.rekey.map((p) => p.itemId) };
}

/** Position of `id` in its cell after the drop, and its neighbours there. */
function around(board: readonly BoardEntry[], item: BoardEntry, id = item.id): { before: string | undefined; after: string | undefined } {
  const ids = cellIds(board, item.week, item.columnId);
  const at = ids.indexOf(id);
  return { before: ids[at - 1], after: ids[at + 1] };
}

describe('listInsertKey – the neighbour rule (KD6b-E2)', () => {
  // a section on Wednesday: columns A and B mixed by key; A's cell holds a hidden item h (another day) between a2 and a3
  const a1 = e('a1', 'a1', 'A');
  const a2 = e('a2', 'a3', 'A');
  const h = e('h', 'a4', 'A'); // hidden in the list (another day, a hidden done one)
  const a3 = e('a3', 'a5', 'A');
  const b1 = e('b1', 'a2', 'B');
  const b2 = e('b2', 'a4V', 'B');
  const b3 = e('b3', 'a6', 'B');
  const board = [a1, a2, h, a3, b1, b2, b3];
  // shown: a1 (a1) · b1 (a2) · a2 (a3) · b2 (a4V) · a3 (a5) · b3 (a6)
  const list: ListEntry[] = [a1, b1, a2, b2, a3, b3];

  it('table 1: a B item drawn up past an A item stands directly before the next B item of the list in the board', () => {
    // b3 to place 2 (between b1 and a2): the next following B item of the list is b2 → directly before it
    const r = check({ list: list.filter((x) => x.id !== 'b3'), index: 2, item: b3, inCell: true, board });
    expect(around(r.board, b3)).toEqual({ before: 'b1', after: 'b2' });
  });

  it('table 2: directly before the next item of its column, behind a hidden item of the cell, and drawn up past items of other columns', () => {
    // a1 to place 2 (between a2 „a3“ and b2 „a4V“): the next A item of the list is a3 – directly before it is behind the hidden h
    // („a4“), and a4 < k < a4V meets the shown place
    const r = check({ list: list.filter((x) => x.id !== 'a1'), index: 2, item: a1, inCell: true, board });
    expect(around(r.board, a1)).toEqual({ before: 'h', after: 'a3' });
    // a3 to place 1 (between a1 „a1“ and b1 „a2“): the next A item is a2 („a3“) – directly before it, a1 < k < a2
    const s = check({ list: list.filter((x) => x.id !== 'a3'), index: 1, item: a3, inCell: true, board });
    expect(around(s.board, a3)).toEqual({ before: 'a1', after: 'a2' });
  });

  it('table 3: the shown place forbids directly before the next item of its column – between the two neighbours, nearest to it', () => {
    // A's cell: x1 (a1) · hidden y (a5) · x2 (a6); the list: x1 (a1) · c1 (a2, column C) · c2 (a3) · x2 (a6). The moved x3 (a7)
    // goes between c1 and c2 (a2 < k < a3): directly before x2 would need a5 < k < a6 – not possible; between x1 and x2 it is
    const x1 = e('x1', 'a1', 'X');
    const y = e('y', 'a5', 'X');
    const x2 = e('x2', 'a6', 'X');
    const x3 = e('x3', 'a7', 'X');
    const c1 = e('c1', 'a2', 'C');
    const c2 = e('c2', 'a3', 'C');
    const b = [x1, y, x2, x3, c1, c2];
    const r = check({ list: [x1, c1, c2, x2], index: 2, item: x3, inCell: true, board: b });
    expect(around(r.board, x3)).toEqual({ before: 'x1', after: 'y' });
  });

  it('table 4: without a following item of its column it stands directly behind the preceding one', () => {
    // a1 to the end of the list: the preceding A item is a3 → directly behind it
    const r = check({ list: list.filter((x) => x.id !== 'a1'), index: 5, item: a1, inCell: true, board });
    expect(around(r.board, a1)).toEqual({ before: 'a3', after: undefined });
  });

  it('table 5: index 0 – before every item, directly before the first of its column', () => {
    const r = check({ list: list.filter((x) => x.id !== 'b2'), index: 0, item: b2, inCell: true, board });
    expect(around(r.board, b2)).toEqual({ before: undefined, after: 'b1' });
  });

  it('table 6: the place it has already – no new key', () => {
    const r = listInsertKey({ list: list.filter((x) => x.id !== 'b2'), index: 3, item: b2, inCell: true, board });
    expect(r).toEqual({ sortKey: undefined, rekey: [], index: 3, exact: true });
  });

  it('table 7: no item of its column in the list – it keeps its board place where the shown place allows it', () => {
    // C's cell: c (a3V) only shown here; the list a1 · b1 · a2 · b2 – c between b1 (a2) and a2 (a3)? its key a3V is not in there
    const c = e('c', 'a3V', 'C');
    const c0 = e('c0', 'a0', 'C'); // hidden, first in C's cell
    const b = [...board, c, c0];
    // to place 3 (between a2 a3 and b2 a4V): a3V already lies there – unchanged
    expect(listInsertKey({ list: [a1, b1, a2, b2], index: 3, item: c, inCell: true, board: b }).sortKey).toBeUndefined();
    // to place 1 (between a1 and b1): its place in C (after c0) stays – a1 < k < a2, still after c0 (a0)
    const r = check({ list: [a1, b1, a2, b2], index: 1, item: c, inCell: true, board: b });
    expect(r.sortKey).not.toBeUndefined();
    expect(around(r.board, c)).toEqual({ before: 'c0', after: undefined });
  });

  it('table 8: no item of its column in the list and its place does not fit – the nearest board place', () => {
    // C's cell: c0 (a0) · c (a1V) · c9 (a9, hidden); to the list's end (after b2 a4V): its place (between c0 and c9) still fits
    // a4V < k < a9; to index 0 (before a1): k < a1 – before c0? c0 is a0, a0 < k < a1 keeps it behind c0
    const c0 = e('c0', 'a0', 'C');
    const c = e('c', 'a1V', 'C');
    const c9 = e('c9', 'a9', 'C');
    const b = [a1, b1, a2, b2, c0, c, c9];
    const end = check({ list: [a1, b1, a2, b2], index: 4, item: c, inCell: true, board: b });
    expect(around(end.board, c)).toEqual({ before: 'c0', after: 'c9' });
    // c9 to index 0: k < a1; its own place is last (after c), the nearest that fits is behind c0 (a0 < k < a1)
    const top = check({ list: [a1, b1, a2, b2], index: 0, item: c9, inCell: true, board: b });
    expect(around(top.board, c9)).toEqual({ before: 'c0', after: 'c' });
  });

  it('table 9: from another week (a drop from another day) – next to its neighbours there, else the end of the target cell', () => {
    // the item came from week W2; its target cell is A of week W; place 3 (between a2 and b2): the next A item of the list is a3 →
    // directly before it, behind the hidden h
    const moved = e('m', 'a0', 'A', W2);
    const target = { ...moved, week: W };
    const r = check({ list, index: 3, item: target, inCell: false, board: [...board, moved] });
    expect(around(r.board, target)).toEqual({ before: 'h', after: 'a3' });
    // into a column with no item in the list: the end of its cell if it fits, else the nearest place
    const d1 = e('d1', 'a0', 'D');
    const lone = { ...moved, columnId: 'D', week: W };
    const s = check({ list, index: 6, item: lone, inCell: false, board: [...board, moved, d1] });
    expect(around(s.board, lone)).toEqual({ before: 'd1', after: undefined });
  });

  it('table 10: tied keys of different cells („a0“, CAL-22) – the fewest neighbours get new keys, each keeps its cell place', () => {
    // three cells were empty: each first item has „a0“, the id decides (p < q < r); a new item of column P (a1, behind p) goes
    // between q and r
    const p = e('p', 'a0', 'P');
    const qq = e('q', 'a0', 'Q');
    const r0 = e('r', 'a0', 'R');
    const p2 = e('p2', 'a1', 'P');
    const b = [p, qq, r0, p2];
    const res = check({ list: [p, qq, r0], index: 2, item: p2, inCell: true, board: b });
    expect(res.rekeyed.length).toBe(1);
    // it stays behind p in its cell (rule 2: the preceding P item)
    expect(around(res.board, p2)).toEqual({ before: 'p', after: undefined });
    // between p and q: the ids would allow „a0“, but p holds it in the same cell – p moves down (one key) rather than q and r up
    const res2 = check({ list: [p, qq, r0], index: 1, item: p2, inCell: true, board: b });
    expect(res2.rekeyed.length).toBe(1);
  });

  it('table 11: a tie where the ids already allow the shared key – no new key for anybody', () => {
    // m (column M, its cell without „a0“) between k0 and z0 (both „a0“, ids k < m < z): „a0“ itself is free in M's cell
    const k0 = e('k', 'a0', 'K');
    const z0 = e('z', 'a0', 'Z');
    const m = e('m', 'a5', 'M');
    const res = check({ list: [k0, z0], index: 1, item: m, inCell: true, board: [k0, z0, m] });
    expect(res.sortKey).toBe('a0');
    expect(res.rekeyed).toEqual([]);
  });

  it('table 12: items with a clock time and routine days stand fixed – the place never lies among them, a timed neighbour counts in the board', () => {
    // section: t (09:00, column A, key a8) and a routine day lead, then the sortable a1 · b1 · a2; the moved a3 to index 0 lands
    // after the fixed ones; its preceding A item in the list is the timed t, its following one a1 → directly before a1
    const t = { ...e('t', 'a8', 'A'), fixed: 'lead' as const };
    const routine = { id: 'routine', sortKey: ' 0~s', week: W, columnId: 'A', fixed: 'lead' as const };
    const res = check({ list: [t, routine, a1, b1, a2], index: 0, item: a3, inCell: true, board: [t, a1, a2, a3, b1] });
    expect(listInsertKey({ list: [t, routine, a1, b1, a2], index: 0, item: a3, inCell: true, board: [t, a1, a2, a3, b1] }).index).toBe(2);
    expect(around(res.board, a3)).toEqual({ before: undefined, after: 'a1' });
    // no following A item: behind the timed one in the board (t is the preceding A item of the list)
    const lone = e('n', 'a9', 'A');
    const res2 = check({ list: [t, routine, b1], index: 3, item: lone, inCell: true, board: [t, b1, lone] });
    expect(around(res2.board, lone)).toEqual({ before: 't', after: undefined });
  });

  it('table 13: the all-day row – routine days trail, a drop behind them lands before them', () => {
    const routine = { id: 'routine', sortKey: ' 0~s', week: W, columnId: 'B', fixed: 'trail' as const };
    const r = listInsertKey({ list: [a1, b1, routine], index: 3, item: a2, inCell: true, board });
    expect(r.index).toBe(2);
    expect(r.exact).toBe(true);
  });

  it('table 14: hidden items of the cell keep their places (a drop next to them)', () => {
    // b-cell with hidden g (a3V) between b1 (a2) and b2 (a4V): b3 to place 3 (between a2 a3 and b2): directly before b2 = after g
    const g = e('g', 'a3V', 'B');
    const b = [...board, g];
    const r = check({ list: list.filter((x) => x.id !== 'b3'), index: 3, item: b3, inCell: true, board: b });
    expect(around(r.board, b3)).toEqual({ before: 'g', after: 'b2' });
  });

  it('a duplicate key inside a cell (an old state) unties like keys of different cells', () => {
    // two A items share „a0“, the list puts B's u between them: d2 moves up to a key of its own (its cell order stays)
    const d1 = e('d1', 'a0', 'A');
    const d2 = e('d2', 'a0', 'A');
    const u = e('u', 'a5', 'B');
    const r = listInsertKey({ list: [d1, d2], index: 1, item: u, inCell: true, board: [d1, d2, u] });
    expect(r.exact).toBe(true);
    expect(r.rekey.length).toBe(1);
  });

  it('random boards with ties, hidden items, timed ones and other weeks keep rules (1) and (4), and (2) where a neighbour exists', () => {
    const rnd = mulberry32(64);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    let cases = 0;
    for (let n = 0; n < 400; n++) {
      const cols = ['A', 'B', 'C', 'D'].slice(0, 2 + Math.floor(rnd() * 3));
      const b: BoardEntry[] = [];
      for (const c of cols) {
        // each cell: unique ascending keys; most first items have „a0“ (an empty cell's first key, CAL-22), the rest start later
        let k: string | null = rnd() < 0.6 ? null : generateKeyBetween(generateKeyBetween(null, null), null);
        const len = Math.floor(rnd() * 5);
        for (let i = 0; i < len; i++) {
          k = generateKeyBetween(k, rnd() < 0.3 && k !== null ? generateKeyBetween(k, null) : null);
          b.push(e(`${c}${i}-${n}`, k, c));
        }
      }
      if (b.length < 2) continue;
      // the moved item: one of the board, or (a quarter) one of another week dropped into a cell of this one
      const foreign = rnd() < 0.25;
      const from = foreign ? e(`f-${n}`, generateKeyBetween(null, null), pick(cols), W2) : pick(b);
      const item = foreign ? { ...from, week: W, columnId: pick(cols) } : from;
      const board = foreign ? [...b, from] : b;
      // the list: the shown items of one day (a random subset, hidden ones left out), sorted by key and id; sometimes the first
      // one has a clock time (fixed, it leads)
      const shown = b.filter((x) => x.id !== item.id && rnd() < 0.75).sort(compareBySortKey);
      const timed = rnd() < 0.3 && shown.length > 0 ? shown.splice(0, 1).map((x) => ({ ...x, fixed: 'lead' as const })) : [];
      const fullList: ListEntry[] = [...timed, ...shown];
      const index = Math.floor(rnd() * (fullList.length + 1));
      const res = check({ list: fullList, index, item, inCell: !foreign, board });
      // (2): with neighbours of its column on both sides, it stands between them in its cell
      const at = Math.max(timed.length, index);
      const next = fullList.slice(at).find((x) => x.columnId === item.columnId);
      const prev = [...fullList.slice(0, at)].reverse().find((x) => x.columnId === item.columnId);
      const ids = cellIds(res.board, item.week, item.columnId);
      if (next) expect(ids.indexOf(item.id)).toBeLessThan(ids.indexOf(next.id));
      if (prev && !prev.fixed) expect(ids.indexOf(item.id)).toBeGreaterThan(ids.indexOf(prev.id));
      cases++;
    }
    expect(cases).toBeGreaterThan(300);
  });
});
