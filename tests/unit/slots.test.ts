// Compartments of a column (r12s/p13 requirement 1; early check (a) and (c)): weekday from the label, the compartment a card
// stands in (explicit reference and date), the patches „Element in Fach“ and „Fach entfernen → Elemente ohne Fach“ with their
// undo, the insert index of a section in its cell, and the list check. Deterministic: fixed items and a seeded generator.

import { generateNKeysBetween } from 'fractional-indexing';
import { describe, expect, it } from 'vitest';

import { addDays, isoWeekday, weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import {
  applySlotTemplate,
  canonicalSlotId,
  cellIndexForSectionInsert,
  cellSections,
  effectiveSlotId,
  makeSlot,
  MAX_SLOTS,
  normalizeSlotPatch,
  sectionEndSpot,
  sectionOf,
  SLOT_LABEL_MAX,
  SLOT_TEMPLATES,
  slotChangePatches,
  slotDropPatch,
  slotForDate,
  slotForWeekday,
  slotListErrors,
  slotsOf,
  weekdayFromLabel,
  withSlots,
} from '../../src/core/domain/slots';
import { compareBySortKey, keysBelow } from '../../src/core/domain/sortKeys';
import type { Column, ColumnSlot, Item, Patch } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle } from '../../src/core/store/repository';
import { mulberry32 } from '../../src/core/store/seed';
import { invertPatches } from '../../src/core/store/undo';
import { packHlc } from '../../src/core/sync/hlc';
import { checkOp, putOps } from '../../src/core/sync/ops';

const DEV = 'dev-a';
const H = packHlc({ wall: 1_760_000_000_000, counter: 0, node: DEV });

const WEEK = '2026-W41'; // Mo 2026-10-05 … So 2026-10-11
const DAYS = weekDays(WEEK);
const T = 1_760_000_000_000;

const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: WEEK, sortKey: 'a0', createdAt: T, updatedAt: T, ...extra });

const MO = makeSlot('s-mo', 'Mo');
const DI = makeSlot('s-di', 'Di');
const MI = makeSlot('s-mi', 'Mittwoch');
const NOTES = makeSlot('s-notes', 'Notizen');
const DI2 = makeSlot('s-di2', 'Dienstag'); // a second compartment of the same weekday
const column = (slots: ColumnSlot[]): Pick<Column, 'id' | 'slots'> => ({ id: 'c1', slots });

const ctx = { columns: [{ id: 'c1' }, { id: 'c2' }], timeRanges: [{ id: 'r1' }] };

describe('weekdayFromLabel', () => {
  it('German short forms and full names, any case, blanks and one trailing dot ignored', () => {
    const names = [
      ['Mo', 'Montag'],
      ['Di', 'Dienstag'],
      ['Mi', 'Mittwoch'],
      ['Do', 'Donnerstag'],
      ['Fr', 'Freitag'],
      ['Sa', 'Samstag', 'Sonnabend'],
      ['So', 'Sonntag'],
    ];
    names.forEach((forms, i) => {
      for (const f of forms) {
        for (const v of [f, f.toLowerCase(), f.toUpperCase(), ` ${f} `, `${f}.`, ` ${f}. `]) expect(weekdayFromLabel(v), v).toBe(i + 1);
      }
    });
  });

  it('nothing else binds a day', () => {
    for (const v of ['', ' ', 'Montag 2', 'Mon', 'Monday', 'M', 'Mo..', 'Notizen', 'Wochenende', 'Mo–Fr', 'Mo Di']) expect(weekdayFromLabel(v), v).toBeUndefined();
  });

  it('makeSlot trims the label and keeps the weekday as data; templates', () => {
    expect(makeSlot('a', '  Di ')).toEqual({ id: 'a', label: 'Di', weekday: 2 });
    expect(makeSlot('b', 'Notizen')).toEqual({ id: 'b', label: 'Notizen' });
    let k = 0;
    const work = applySlotTemplate([], 'workweek', () => `t${k++}`);
    expect(work.map((s) => [s.label, s.weekday])).toEqual(SLOT_TEMPLATES.workweek.map((l, i) => [l, i + 1]));
    expect(applySlotTemplate([], 'week', () => `w${k++}`).map((s) => s.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(work.map((s) => s.id)).size).toBe(5);
  });

  it('slotsOf and withSlots: none is the absent field (canonical), lists are copied', () => {
    expect(slotsOf(undefined)).toEqual([]);
    expect(slotsOf({})).toEqual([]);
    const col = { id: 'c1', name: 'x', slots: [MO] };
    expect(withSlots(col, [])).toEqual({ id: 'c1', name: 'x' });
    const next = withSlots(col, [DI]);
    expect(next.slots).toEqual([DI]);
    expect(next.slots![0]).not.toBe(DI);
  });
});

describe('effectiveSlotId (where a card stands)', () => {
  const slots = [MO, NOTES, DI, DI2];

  it('without compartments: none, whatever the item says', () => {
    expect(effectiveSlotId(item('a', { slotId: 's-mo', date: DAYS[0] }), [])).toBeUndefined();
  });

  it('a dated card stands in the first compartment of its weekday by itself', () => {
    expect(effectiveSlotId(item('a', { date: DAYS[0] }), slots)).toBe('s-mo');
    expect(effectiveSlotId(item('a', { date: DAYS[1] }), slots)).toBe('s-di');
    expect(effectiveSlotId(item('a', { date: DAYS[2] }), slots)).toBeUndefined(); // no Wednesday compartment
    expect(slotForDate(slots, DAYS[1])?.id).toBe('s-di');
    expect(slotForDate(slots, undefined)).toBeUndefined();
    expect(slotForWeekday(slots, 2)?.id).toBe('s-di');
  });

  it('an explicit plain compartment wins over the date; a bound one only while the date matches', () => {
    expect(effectiveSlotId(item('a', { slotId: 's-notes', date: DAYS[0] }), slots)).toBe('s-notes');
    expect(effectiveSlotId(item('a', { slotId: 's-notes' }), slots)).toBe('s-notes');
    expect(effectiveSlotId(item('a', { slotId: 's-di2', date: DAYS[1] }), slots)).toBe('s-di2');
    expect(effectiveSlotId(item('a', { slotId: 's-di2', date: DAYS[0] }), slots)).toBe('s-mo'); // date moved on: the date decides
    expect(effectiveSlotId(item('a', { slotId: 's-di2' }), slots)).toBeUndefined(); // bound, but no date
  });

  it('a reference to a compartment the column does not have means none (or the date decides)', () => {
    expect(effectiveSlotId(item('a', { slotId: 'gone' }), slots)).toBeUndefined();
    expect(effectiveSlotId(item('a', { slotId: 'gone', date: DAYS[0] }), slots)).toBe('s-mo');
  });

  it('sections: compartments in order, then the cards without one, each in board order', () => {
    const cards = [item('n1'), item('m1', { date: DAYS[0] }), item('x1', { slotId: 's-notes' }), item('m2', { date: DAYS[0] }), item('n2', { date: DAYS[3] })];
    const { ordered, counts } = cellSections(cards, slots);
    expect(ordered.map((c) => c.id)).toEqual(['m1', 'm2', 'x1', 'n1', 'n2']);
    expect(counts).toEqual([2, 1, 0, 0, 2]);
    expect(sectionOf(item('q'), slots)).toBe(4);
    expect(sectionOf(item('q', { slotId: 's-di2', date: DAYS[1] }), slots)).toBe(3);
    expect(cellSections(cards, []).counts).toEqual([5]);
  });

  it('cellIndexForSectionInsert: the index in the whole cell for an index in a section', () => {
    // cell in board order: sections 0 0 1 2 0 2
    const sections = [0, 0, 1, 2, 0, 2];
    expect(cellIndexForSectionInsert(sections, 0, 0)).toBe(0);
    expect(cellIndexForSectionInsert(sections, 0, 1)).toBe(1);
    expect(cellIndexForSectionInsert(sections, 0, 2)).toBe(4);
    expect(cellIndexForSectionInsert(sections, 0, 3)).toBe(5); // after the last member
    expect(cellIndexForSectionInsert(sections, 0, 99)).toBe(5);
    expect(cellIndexForSectionInsert(sections, 2, -1)).toBe(3);
    expect(cellIndexForSectionInsert(sections, 2, 2)).toBe(6);
    expect(cellIndexForSectionInsert(sections, 3, 0)).toBe(6); // empty section: end of the cell
    expect(cellIndexForSectionInsert([], 0, 0)).toBe(0);
  });

  it('canonicalSlotId: only where the date does not say it already', () => {
    expect(canonicalSlotId(DAYS[1], slots, 's-di')).toBeUndefined(); // the date gives it
    expect(canonicalSlotId(DAYS[1], slots, 's-di2')).toBe('s-di2'); // a second Tuesday: explicit
    expect(canonicalSlotId(undefined, slots, 's-notes')).toBe('s-notes');
    expect(canonicalSlotId(DAYS[0], slots, undefined)).toBeUndefined();
    expect(canonicalSlotId(DAYS[0], slots, 'gone')).toBeUndefined();
  });
});

describe('slotDropPatch („Element in Fach“)', () => {
  const slots = [MO, NOTES, DI, MI];

  it('into „Di“: the date becomes Tuesday of the week; time range and clock time stay', () => {
    const it1 = item('a', { date: DAYS[4], start: '09:00', end: '10:00' });
    const p = slotDropPatch(it1, slots, 's-di');
    expect(p).toEqual({ date: DAYS[1] });
    const after = applyPatch(it1, p);
    expect(isoWeekday(after.date!)).toBe(2);
    expect(after.start).toBe('09:00');
    expect(validateItem(after, ctx)).toEqual([]);
    expect(slotDropPatch(item('b'), slots, 's-di')).toEqual({ date: DAYS[1] });
  });

  it('into a plain compartment: the explicit reference, the date stays as it is', () => {
    expect(slotDropPatch(item('a', { date: DAYS[0] }), slots, 's-notes')).toEqual({ slotId: 's-notes' });
    expect(slotDropPatch(item('a'), slots, 's-notes')).toEqual({ slotId: 's-notes' });
  });

  it('below the compartments: a date that would take the card into a compartment goes (with its time); others stay', () => {
    expect(slotDropPatch(item('a', { date: DAYS[0], timeRangeId: 'r1' }), slots, null)).toEqual({ date: undefined, timeRangeId: undefined });
    // r13-kd7: the clock time's duration stays as the estimate
    expect(slotDropPatch(item('a', { date: DAYS[0], start: '08:00', end: '09:00' }), slots, null)).toEqual({ date: undefined, start: undefined, end: undefined, durationMin: 60 });
    expect(slotDropPatch(item('a', { date: DAYS[4] }), slots, null)).toEqual({}); // Friday: no compartment takes it
    expect(slotDropPatch(item('a', { slotId: 's-notes' }), slots, null)).toEqual({ slotId: undefined });
    expect(slotDropPatch(item('a', { date: DAYS[0] }), [], null)).toEqual({}); // a column without compartments: as before
  });

  it('an unknown target counts as „below the compartments“', () => {
    expect(slotDropPatch(item('a', { slotId: 's-notes' }), slots, 'gone')).toEqual({ slotId: undefined });
  });

  it('property: after the patch the card stands exactly in the target, the item is valid, a second drop changes nothing', () => {
    const rnd = mulberry32(13);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
    const lists: ColumnSlot[][] = [[], [MO], [NOTES], [MO, NOTES, DI, MI], [DI, DI2, NOTES], [makeSlot('so', 'So'), MO]];
    let checked = 0;
    for (let n = 0; n < 4000; n++) {
      const list = pick(lists);
      const day = rnd() < 0.7 ? DAYS[Math.floor(rnd() * 7)] : undefined;
      const time = day && rnd() < 0.4 ? (rnd() < 0.5 ? { timeRangeId: 'r1' } : { start: '10:00', end: '11:30' }) : {};
      const ref = rnd() < 0.5 ? pick([...list.map((s) => s.id), 'gone']) : undefined;
      const it1 = item(`i${n}`, { date: day, slotId: ref, ...time });
      const target = list.length && rnd() < 0.75 ? pick(list).id : null;
      const p = slotDropPatch(it1, list, target);
      const after = applyPatch(it1, p);
      expect(effectiveSlotId(after, list)).toBe(target ?? undefined);
      expect(validateItem(after, ctx)).toEqual([]);
      expect(slotDropPatch(after, list, target)).toEqual({});
      checked++;
    }
    expect(checked).toBe(4000);
  });
});

describe('sectionEndSpot („Fach“ in the details, r12fs/fs8 Anf. 7)', () => {
  const slots = [makeSlot('s-mo', 'Mo'), makeSlot('s-di', 'Di'), makeSlot('s-n', 'Notizen')];

  it('the section of the compartment and its end: the number of the other cards in it', () => {
    // the other cards of the cell in board order: Mo, Mo, Notizen, none, Di
    const sections = [0, 0, 2, 3, 1];
    expect(sectionEndSpot(sections, slots, 's-mo')).toEqual({ section: 0, index: 2 });
    expect(sectionEndSpot(sections, slots, 's-di')).toEqual({ section: 1, index: 1 });
    expect(sectionEndSpot(sections, slots, 's-n')).toEqual({ section: 2, index: 1 });
  });

  it('„Allgemein“ (null) is the section below the compartments; an unknown id counts as „Allgemein“; an empty section takes index 0', () => {
    expect(sectionEndSpot([0, 3, 3], slots, null)).toEqual({ section: 3, index: 2 });
    expect(sectionEndSpot([0], slots, 'gone')).toEqual({ section: 3, index: 0 });
    expect(sectionEndSpot([], slots, 's-di')).toEqual({ section: 1, index: 0 });
  });

  it('the spot puts the card below the last card of that section in the cell (cellIndexForSectionInsert)', () => {
    const sections = [0, 2, 0, 3];
    const spot = sectionEndSpot(sections, slots, 's-mo');
    // after the second Mo card (cell index 2), before the „Allgemein“ card
    expect(cellIndexForSectionInsert(sections, spot.section, spot.index)).toBe(3);
    const none = sectionEndSpot(sections, slots, null);
    expect(cellIndexForSectionInsert(sections, none.section, none.index)).toBe(4);
  });
});

describe('normalizeSlotPatch (after a calendar drop or another date: requirement 7)', () => {
  const slots = [MO, NOTES, DI, DI2];

  it('a bound compartment the new date does not fit loses the reference; the date decides (the new day’s compartment or none)', () => {
    const inDi2 = item('a', { slotId: 's-di2', date: DAYS[1] });
    const movedToMonday = applyPatch(inDi2, { date: DAYS[0] }); // calendar drop on Monday
    expect(normalizeSlotPatch(movedToMonday, slots)).toEqual({ slotId: undefined });
    expect(effectiveSlotId(movedToMonday, slots)).toBe('s-mo');
    const movedToFriday = applyPatch(inDi2, { date: DAYS[4] });
    expect(normalizeSlotPatch(movedToFriday, slots)).toEqual({ slotId: undefined });
    expect(effectiveSlotId(movedToFriday, slots)).toBeUndefined();
  });

  it('a plain compartment stays; a dangling or redundant reference goes; no reference = nothing', () => {
    expect(normalizeSlotPatch(item('a', { slotId: 's-notes', date: DAYS[0] }), slots)).toEqual({});
    expect(normalizeSlotPatch(item('a', { slotId: 'gone' }), slots)).toEqual({ slotId: undefined });
    expect(normalizeSlotPatch(item('a', { slotId: 's-di', date: DAYS[1] }), slots)).toEqual({ slotId: undefined });
    expect(normalizeSlotPatch(item('a', { date: DAYS[1] }), slots)).toEqual({});
    expect(normalizeSlotPatch(item('a', { slotId: 's-di2', date: DAYS[1] }), slots)).toEqual({});
  });

  it('property: never moves the card, and the result is canonical', () => {
    const rnd = mulberry32(7);
    const ids = [...slots.map((s) => s.id), 'gone'];
    for (let n = 0; n < 2000; n++) {
      const day = rnd() < 0.7 ? DAYS[Math.floor(rnd() * 7)] : undefined;
      const it1 = item(`i${n}`, { date: day, slotId: rnd() < 0.8 ? ids[Math.floor(rnd() * ids.length)] : undefined });
      const p = normalizeSlotPatch(it1, slots);
      const after = applyPatch(it1, p);
      expect(effectiveSlotId(after, slots)).toBe(effectiveSlotId(it1, slots));
      expect(normalizeSlotPatch(after, slots)).toEqual({});
    }
  });
});

describe('slotChangePatches (setColumnSlots) and their undo – early check (c)', () => {
  const apply = (items: Item[], patches: Patch[]) => {
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const p of patches) byId.set(p.itemId, applyPatch(byId.get(p.itemId)!, p.after));
    return items.map((i) => byId.get(i.id)!);
  };
  const cards = () => [
    item('a', { slotId: 's-notes' }),
    item('b', { slotId: 's-notes', date: DAYS[0] }),
    item('c', { date: DAYS[1] }), // in „Di“ by its date
    item('d', { date: DAYS[1], slotId: 's-di2' }),
    item('e', { date: DAYS[0] }),
    item('f'),
    item('g', { columnId: 'c2', slotId: 's-notes' }), // another column: untouched
  ];
  const slots = [MO, NOTES, DI, DI2];

  it('removing a compartment: its cards stand without one (or in another one of their weekday); undo restores every field', () => {
    const before = cards();
    const patches = slotChangePatches(before, column(slots), slots.filter((s) => s.id !== 's-notes'));
    expect(patches.map((p) => p.itemId)).toEqual(['a', 'b']);
    const after = apply(before, patches);
    const next = slots.filter((s) => s.id !== 's-notes');
    // r12fs/fs4: a comes to the top of „Allgemein“ – a key below f's (here all keys were 'a0', so it needs a new one)
    const a = after.find((i) => i.id === 'a')!;
    expect({ ...a, sortKey: 'a0' }).toEqual(item('a'));
    expect(a.sortKey < 'a0').toBe(true);
    expect(effectiveSlotId(after.find((i) => i.id === 'a')!, next)).toBeUndefined(); // „Elemente bleiben in der Zelle“
    expect(effectiveSlotId(after.find((i) => i.id === 'b')!, next)).toBe('s-mo'); // dated Monday: into „Mo“
    expect(after.find((i) => i.id === 'g')).toEqual(before.find((i) => i.id === 'g'));
    // undo: inverted patches give back exactly the items before
    expect(apply(after, invertPatches(patches))).toEqual(before);
  });

  it('removing a bound compartment needs no patch for cards that stood there by their date; explicit ones lose the reference', () => {
    const before = cards();
    const patches = slotChangePatches(before, column(slots), slots.filter((s) => s.id !== 's-di2'));
    expect(patches).toEqual([{ itemId: 'd', before: { slotId: 's-di2' }, after: { slotId: undefined } }]);
    const after = apply(before, patches);
    expect(effectiveSlotId(after.find((i) => i.id === 'd')!, [MO, NOTES, DI])).toBe('s-di'); // the other Tuesday
    expect(apply(after, invertPatches(patches))).toEqual(before);
    // removing „Di“: c moves to „Dienstag“ (s-di2) by its date; d's explicit „Dienstag“ is now what the date says (canonical)
    const p2 = slotChangePatches(before, column(slots), slots.filter((s) => s.id !== 's-di'));
    expect(p2).toEqual([{ itemId: 'd', before: { slotId: 's-di2' }, after: { slotId: undefined } }]);
    const after2 = apply(before, p2);
    expect(['c', 'd'].map((id) => effectiveSlotId(after2.find((i) => i.id === id)!, [MO, NOTES, DI2]))).toEqual(['s-di2', 's-di2']);
  });

  it('templates on a column with dated cards: no patch – the dated cards move in by themselves', () => {
    let k = 0;
    const work = applySlotTemplate([], 'workweek', () => `w${k++}`);
    const before = [item('a', { date: DAYS[0] }), item('b', { date: DAYS[2] }), item('c'), item('d', { date: DAYS[6] })];
    expect(slotChangePatches(before, column([]), work)).toEqual([]);
    expect(before.map((i) => effectiveSlotId(i, work))).toEqual(['w0', 'w2', undefined, undefined]);
  });

  it('a rename to another weekday moves the dates of its cards to that day; to a plain name it keeps them (explicit reference)', () => {
    const before = cards();
    const toMi = slots.map((s) => (s.id === 's-di' ? makeSlot('s-di', 'Mi') : s));
    const p1 = slotChangePatches(before, column(slots), toMi);
    // c follows its compartment to Wednesday; d (explicit „Dienstag“) is now the first Tuesday – its reference is redundant
    expect(p1).toEqual([
      { itemId: 'c', before: { date: DAYS[1] }, after: { date: DAYS[2] } },
      { itemId: 'd', before: { slotId: 's-di2' }, after: { slotId: undefined } },
    ]);
    expect(effectiveSlotId(apply(before, p1).find((i) => i.id === 'c')!, toMi)).toBe('s-di');
    const plain = slots.map((s) => (s.id === 's-di' ? makeSlot('s-di', 'Wichtig') : s));
    const p2 = slotChangePatches(before, column(slots), plain);
    expect(p2).toEqual([
      { itemId: 'c', before: { slotId: undefined }, after: { slotId: 's-di' } },
      { itemId: 'd', before: { slotId: 's-di2' }, after: { slotId: undefined } },
    ]);
    // a plain compartment renamed to a weekday: „Wochentag passend zum Datum, sonst Datum setzen“
    const notesToFr = slots.map((s) => (s.id === 's-notes' ? makeSlot('s-notes', 'Fr') : s));
    const p3 = slotChangePatches(before, column(slots), notesToFr);
    expect(p3.map((p) => [p.itemId, p.after])).toEqual([
      ['a', { date: DAYS[4], slotId: undefined }],
      ['b', { date: DAYS[4], slotId: undefined }],
    ]);
    for (const p of [p1, p2, p3]) expect(apply(apply(before, p), invertPatches(p))).toEqual(before);
  });

  it('reordering: every card stays in its compartment (a second compartment of a weekday keeps its cards)', () => {
    const before = cards();
    const reordered = [DI2, NOTES, MO, DI];
    const patches = slotChangePatches(before, column(slots), reordered);
    const after = apply(before, patches);
    for (const i of before.filter((x) => x.columnId === 'c1')) {
      expect(effectiveSlotId(after.find((x) => x.id === i.id)!, reordered), i.id).toBe(effectiveSlotId(i, slots));
    }
    expect(patches.map((p) => p.itemId)).toEqual(['c', 'd']); // c gets an explicit „Di“, d no longer needs one
  });

  it('property: kept compartments keep their cards, removed ones leave theirs without one or in one of their weekday; undo is exact', () => {
    const rnd = mulberry32(99);
    const pool = [MO, DI, MI, NOTES, DI2, makeSlot('s-x', 'Projekt'), makeSlot('s-fr', 'Fr')];
    for (let n = 0; n < 300; n++) {
      const prev = pool.filter(() => rnd() < 0.6);
      const next = [...pool.filter((s) => (prev.includes(s) ? rnd() < 0.7 : rnd() < 0.3))].sort(() => rnd() - 0.5).map((s) => (rnd() < 0.15 ? makeSlot(s.id, ['Mo', 'Sa', 'Liste'][Math.floor(rnd() * 3)]) : s));
      const ids = [...prev.map((s) => s.id), 'gone'];
      const items = Array.from({ length: 12 }, (_, k) => {
        const day = rnd() < 0.6 ? DAYS[Math.floor(rnd() * 7)] : undefined;
        return item(`i${n}-${k}`, { date: day, slotId: rnd() < 0.5 ? ids[Math.floor(rnd() * ids.length)] : undefined });
      });
      const patches = slotChangePatches(items, column(prev), next);
      const after = apply(items, patches);
      after.forEach((a, k) => {
        const was = effectiveSlotId(items[k], prev);
        const now = effectiveSlotId(a, next);
        if (was !== undefined && next.some((s) => s.id === was)) expect(now).toBe(was);
        else expect(now).toBe(slotForDate(next, a.date)?.id);
        expect(validateItem(a, ctx)).toEqual([]);
      });
      expect(apply(after, invertPatches(patches))).toEqual(items);
    }
  });
});

describe('slotChangePatches: the cards of removed compartments come to the top of „Allgemein“ in their board order (r12fs/fs4 Anf. 6)', () => {
  const apply = (items: Item[], patches: Patch[]) => {
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const p of patches) byId.set(p.itemId, applyPatch(byId.get(p.itemId)!, p.after));
    return items.map((i) => byId.get(i.id)!);
  };
  /** The board order of a cell: compartments in their order, each by sortKey, then „Allgemein“. */
  const boardOrder = (cards: readonly Item[], slots: readonly ColumnSlot[], week = WEEK) =>
    cellSections(cards.filter((c) => c.columnId === 'c1' && c.week === week).sort(compareBySortKey), slots).ordered.map((c) => c.id);

  it('all compartments removed (one undo entry): compartment by compartment above the old „Allgemein“; dates and times stay; keys unique; undo exact', () => {
    const slots = [NOTES, MO, DI];
    const before = [
      item('n1', { slotId: 's-notes', sortKey: 'a5' }),
      item('n2', { slotId: 's-notes', sortKey: 'a1' }),
      item('m1', { date: DAYS[0], sortKey: 'a3' }), // in „Mo“ by its date
      item('d1', { date: DAYS[1], start: '09:00', end: '10:00', sortKey: 'a0' }), // in „Di“ by its date, with a time
      item('f1', { sortKey: 'a2' }), // „Allgemein“
      item('f2', { sortKey: 'a4' }),
      item('x', { week: '2026-W42', slotId: 's-notes', sortKey: 'a0' }), // alone in another cell
    ];
    expect(boardOrder(before, slots)).toEqual(['n2', 'n1', 'm1', 'd1', 'f1', 'f2']);
    const patches = slotChangePatches(before, column(slots), []);
    const after = apply(before, patches);
    expect(boardOrder(after, [])).toEqual(['n2', 'n1', 'm1', 'd1', 'f1', 'f2']);
    expect(after.find((i) => i.id === 'd1')).toMatchObject({ date: DAYS[1], start: '09:00', end: '10:00' });
    expect(after.every((i) => i.slotId === undefined)).toBe(true);
    expect(after.find((i) => i.id === 'm1')?.date).toBe(DAYS[0]);
    // the old „Allgemein“ cards get no patch; x keeps its key (alone in its cell), only its reference goes
    expect(patches.map((p) => p.itemId)).toEqual(['n1', 'n2', 'm1', 'd1', 'x']);
    expect(patches.find((p) => p.itemId === 'x')).toEqual({ itemId: 'x', before: { slotId: 's-notes' }, after: { slotId: undefined } });
    const keys = after.filter((i) => i.week === WEEK).map((i) => i.sortKey);
    expect(new Set(keys).size, 'unique in the cell (I8)').toBe(keys.length);
    expect(apply(after, invertPatches(patches))).toEqual(before);
  });

  it('keys that already give the order (below the first card of „Allgemein“): only the references change, no new key', () => {
    const before = [item('n1', { slotId: 's-notes', sortKey: 'a0' }), item('n2', { slotId: 's-notes', sortKey: 'a1' }), item('f1', { sortKey: 'a2' })];
    const patches = slotChangePatches(before, column([NOTES, MO]), [MO]);
    expect(patches).toEqual([
      { itemId: 'n1', before: { slotId: 's-notes' }, after: { slotId: undefined } },
      { itemId: 'n2', before: { slotId: 's-notes' }, after: { slotId: undefined } },
    ]);
    expect(boardOrder(apply(before, patches), [MO])).toEqual(['n1', 'n2', 'f1']);
  });

  it('a template that drops a compartment: its cards on top of „Allgemein“, the dated cards it takes in leave „Allgemein“', () => {
    const before = [
      item('p1', { slotId: 's-x', sortKey: 'a3' }),
      item('f1', { sortKey: 'a1' }),
      item('f2', { date: DAYS[2], sortKey: 'a0' }), // „Allgemein“ now, Wednesday: the template takes it into „Mi“
    ];
    let k = 0;
    const work = applySlotTemplate([makeSlot('s-x', 'Projekt')], 'workweek', () => `w${k++}`);
    const patches = slotChangePatches(before, column([makeSlot('s-x', 'Projekt')]), work);
    const after = apply(before, patches);
    expect(boardOrder(after, work)).toEqual(['f2', 'p1', 'f1']); // „Mi“ first, then „Allgemein“: p1 above f1
    expect(patches.map((p) => p.itemId)).toEqual(['p1']);
    expect(apply(after, invertPatches(patches))).toEqual(before);
  });

  it('property: removing compartments keeps every cell’s board order with the removed ones’ cards on top of „Allgemein“; unique keys; untouched cards get no patch; undo exact', () => {
    const rnd = mulberry32(4711);
    const pool = [MO, DI, MI, NOTES, DI2, makeSlot('s-x', 'Projekt'), makeSlot('s-fr', 'Fr')];
    const weeks = [WEEK, '2026-W42'];
    for (let n = 0; n < 300; n++) {
      const prev = pool.filter(() => rnd() < 0.7);
      const next = prev.filter(() => rnd() < 0.5);
      const keyPool = generateNKeysBetween(null, null, 24);
      const items = Array.from({ length: 14 }, (_, k) => {
        const day = rnd() < 0.5 ? DAYS[Math.floor(rnd() * 7)] : undefined;
        const ref = rnd() < 0.5 && prev.length > 0 ? prev[Math.floor(rnd() * prev.length)].id : undefined;
        return item(`i${n}-${k}`, { week: weeks[k % 2], date: day, slotId: ref, sortKey: keyPool.splice(Math.floor(rnd() * keyPool.length), 1)[0] });
      });
      const patches = slotChangePatches(items, column(prev), next);
      const after = apply(items, patches);
      for (const week of weeks) {
        const cell = items.filter((i) => i.week === week);
        const leaving = cell.filter((i) => {
          const was = effectiveSlotId(i, prev);
          return was !== undefined && !next.some((s) => s.id === was) && slotForDate(next, i.date) === undefined;
        });
        const leavingIds = new Set(leaving.map((i) => i.id));
        const oldOrder = boardOrder(items, prev, week);
        const freeBefore = oldOrder.filter((id) => effectiveSlotId(cell.find((i) => i.id === id)!, prev) === undefined);
        const expectedFree = [...oldOrder.filter((id) => leavingIds.has(id)), ...freeBefore];
        const newOrder = boardOrder(after, next, week);
        expect(newOrder.slice(newOrder.length - expectedFree.length)).toEqual(expectedFree);
        const keys = after.filter((i) => i.week === week).map((i) => i.sortKey);
        expect(new Set(keys).size).toBe(keys.length);
      }
      // a card that neither leaves a compartment nor needs a canonical reference gets no patch
      for (const p of patches) {
        const it = items.find((i) => i.id === p.itemId)!;
        expect(effectiveSlotId(it, prev) !== undefined || it.slotId !== undefined, p.itemId).toBe(true);
      }
      expect(apply(after, invertPatches(patches))).toEqual(items);
    }
  });
});

describe('keysBelow (r12fs/fs4: keys right below a ceiling, unique in the cell)', () => {
  it('n ascending keys between the next smaller key of the cell and the ceiling; none taken', () => {
    const cell = [{ sortKey: 'a0' }, { sortKey: 'a2' }, { sortKey: 'a5' }];
    const keys = keysBelow(cell, 'a2', 3);
    expect(keys).toHaveLength(3);
    expect(keys.every((k) => k > 'a0' && k < 'a2')).toBe(true);
    expect([...keys].sort()).toEqual(keys);
    expect(keysBelow(cell, null, 2).every((k) => k > 'a5')).toBe(true);
    expect(keysBelow([], 'a0', 2).every((k) => k < 'a0')).toBe(true);
    expect(keysBelow(cell, 'a0', 0)).toEqual([]);
  });

  it('an invalid key falls back to the end of the cell', () => {
    expect(keysBelow([{ sortKey: 'a0' }], 'not-a-key', 2).every((k) => k > 'a0')).toBe(true);
  });
});

describe('slotListErrors (import and sync check)', () => {
  it('valid lists and the absent field pass', () => {
    expect(slotListErrors(undefined)).toEqual([]);
    expect(slotListErrors([])).toEqual([]);
    expect(slotListErrors([MO, NOTES])).toEqual([]);
  });

  it('reports the shape, ids, labels, weekdays and the limit', () => {
    expect(slotListErrors('x')).toEqual(['Fächer sind keine Liste']);
    expect(slotListErrors([null, { label: 'a' }])).toEqual(['Fach ohne Id', 'Fach ohne Id']);
    expect(slotListErrors([MO, { ...MO }])).toEqual(['Fach-Id „s-mo“ doppelt']);
    expect(slotListErrors([{ id: 'a', label: ' ' }])).toEqual([`Fach „ “: Name muss 1–${SLOT_LABEL_MAX} Zeichen haben`]);
    expect(slotListErrors([{ id: 'a' }])).toEqual([`Fach „a“: Name muss 1–${SLOT_LABEL_MAX} Zeichen haben`]);
    expect(slotListErrors([{ id: 'a', label: 'x'.repeat(SLOT_LABEL_MAX + 1) }])).toHaveLength(1);
    expect(slotListErrors([{ id: 'a', label: 'Mo', weekday: 8 }])).toEqual(['Fach „Mo“: Wochentag ungültig']);
    expect(slotListErrors([{ id: 'a', label: 'Mo', weekday: 1.5 }])).toEqual(['Fach „Mo“: Wochentag ungültig']);
    const many = Array.from({ length: MAX_SLOTS + 1 }, (_, i) => makeSlot(`s${i}`, `F${i}`));
    expect(slotListErrors(many)).toEqual([`Höchstens ${MAX_SLOTS} Fächer je Spalte`]);
  });

  it('addDays keeps the weekday arithmetic the tests rely on', () => {
    expect(isoWeekday(addDays(DAYS[0], 1))).toBe(2);
  });
});

describe('compartments in import, export and sync (requirement 1)', () => {
  const T0 = 1_760_000_000_000;
  const bundle = (columns: unknown[], items: unknown[] = []) => JSON.stringify({ version: 1, exportedAt: 1, columns, timeRanges: [], items, documents: [], itemDocuments: [] });
  const col = (extra: Record<string, unknown> = {}) => ({ id: 'c1', name: 'Woche', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0, ...extra });

  it('an older export without compartments imports as „none“; a valid list and item references pass; an invalid list is refused', () => {
    expect(parseExportBundle(bundle([col()])).columns[0].slots).toBeUndefined();
    const ok = parseExportBundle(bundle([col({ slots: [MO, NOTES] })], [item('i1', { slotId: 's-notes' })]));
    expect(ok.columns[0].slots).toEqual([MO, NOTES]);
    expect(ok.items[0].slotId).toBe('s-notes');
    expect(() => parseExportBundle(bundle([col({ slots: [MO, { ...MO }] })]))).toThrow('Spalte „Woche“: Fach-Id „s-mo“ doppelt');
    expect(() => parseExportBundle(bundle([col()], [item('i1', { slotId: '' })]))).toThrow('Fach-Verweis ist ungültig');
  });

  it('export → import through the Dexie repository keeps compartments and references', async () => {
    const repo = createRepository(createDb(`slots-export-${Date.now()}`));
    await repo.putColumns([col({ slots: [MO, NOTES] }) as Column]);
    await repo.putItems([item('i1', { slotId: 's-notes' }), item('i2', { date: DAYS[0] })]);
    const json = await repo.exportJson();
    const target = createRepository(createDb(`slots-import-${Date.now()}`));
    await target.importJson(json);
    expect((await target.loadMeta()).columns[0].slots).toEqual([MO, NOTES]);
    expect((await target.allItems()).find((i) => i.id === 'i1')?.slotId).toBe('s-notes');
  });

  it('sync: a column carries its compartments, an item its reference; malformed values are refused', () => {
    const [put] = putOps('column', [col({ slots: [MO, NOTES] }) as Column], H, DEV);
    expect(checkOp(put)).toBeUndefined();
    expect(put.fields!.slots).toEqual([MO, NOTES]);
    const bad = (slots: unknown) => checkOp({ ...put, fields: { ...put.fields, slots } })?.reason;
    expect(bad(null)).toBeUndefined(); // optional: null = none
    expect(bad([{ id: 'a|b', label: 'x' }])).toBe('FIELD_INVALID'); // the id must be a record id
    expect(bad([{ id: 'a', label: '' }])).toBe('FIELD_INVALID');
    expect(bad('Mo')).toBe('FIELD_INVALID');
    const [it1] = putOps('item', [item('i1', { slotId: 's-notes' })], H, DEV);
    expect(checkOp(it1)).toBeUndefined();
    expect(checkOp({ ...it1, fields: { ...it1.fields, slotId: 42 } })?.reason).toBe('FIELD_INVALID');
  });
});
