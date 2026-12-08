// Compartment rules of the main build of r12s/p13 (requirements 6, 7 and 9): what a removal takes out (cardsInSlot), the rename
// question (planSlotRename: „n Elemente auf <Tag> verschieben?“ with „Mitverschieben“ / „Fach vom Wochentag lösen“), templates
// on a column that has compartments already, the fields of a card created in a compartment, the toast of a drop that takes a
// date away (requirement 9a), and the store's one rule for every other change (withCanonicalSlots: a calendar drop to another
// day, a date in the details, a move to another column – requirement 7), and since r13-g2 the property of every change of the kind
// (planSlotKind: cards, dates and times stay). r13-g18 (G18 requirements 2 and 4): both properties with „Heute“ columns and a
// random `today` – never a stored compartment for „Heute“, no date changes without a user action, every change of the kind to and
// from „Heute“ keeps every date and time. Deterministic: fixed items and a seeded generator.

import { describe, expect, it } from 'vitest';

import { isoWeekOf, weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch, beforeOf, moveToCell, placeAllDay } from '../../src/core/domain/moveRules';
import {
  ALL_WEEKDAYS,
  applySlotTemplate,
  cardsInSlot,
  cellSlotSource,
  columnSlotErrors,
  effectiveSlotId,
  makeSlot,
  NEW_SLOT_LABEL,
  normalizeSlotPatch,
  planSlotKind,
  planSlotRename,
  plainSlot,
  renamedSlots,
  slotChangePatches,
  slotCreateFields,
  slotDropLabel,
  slotDropPatch,
  slotListOf,
  slotModeOf,
  type SlotSource,
  TODAY_SLOT_LABEL,
  todaySlot,
  weekdayName,
  weekdaySlotsFor,
  withCanonicalSlots,
} from '../../src/core/domain/slots';
import { DEFAULT_STAGE_LABELS, defaultStages } from '../../src/core/domain/stages';
import type { Column, ColumnSlot, Id, IsoDate, Item, Patch } from '../../src/core/domain/types';
import { mulberry32 } from '../../src/core/store/seed';
import { invertPatches } from '../../src/core/store/undo';

const WEEK = '2026-W41'; // Mo 2026-10-05 … So 2026-10-11
const W42 = '2026-W42';
const DAYS = weekDays(WEEK);
const DAYS42 = weekDays(W42);
const T = 1_760_000_000_000;

const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: WEEK, sortKey: 'a0', createdAt: T, updatedAt: T, ...extra });
const MO = makeSlot('s-mo', 'Mo');
const DI = makeSlot('s-di', 'Di');
const NOTES = makeSlot('s-notes', 'Notizen');
const column = (slots: ColumnSlot[]): Pick<Column, 'id' | 'slots'> => ({ id: 'c1', slots });
const applyAll = (items: Item[], patches: Patch[]): Item[] => items.map((i) => patches.filter((p) => p.itemId === i.id).reduce((it, p) => applyPatch(it, p.after), i));

describe('weekdayName', () => {
  it('names the days in full', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => weekdayName(d as 1))).toEqual(['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']);
  });
});

describe('cardsInSlot (the removal question: „Elemente bleiben in der Zelle“)', () => {
  it('counts the cards of the column standing in the compartment now – by date and by reference, in every week', () => {
    const col = column([MO, DI, NOTES]);
    const items = [
      item('a', { date: DAYS[1] }), // Di by date
      item('b', { week: W42, date: DAYS42[1] }), // Di by date, another week
      item('c', { slotId: DI.id, date: DAYS[1] }),
      item('d', { slotId: DI.id }), // a bound reference without date: not in it
      item('e', { slotId: NOTES.id }),
      item('f', { columnId: 'c2', date: DAYS[1] }), // another column
    ];
    expect(cardsInSlot(items, col, DI.id).map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(cardsInSlot(items, col, NOTES.id).map((i) => i.id)).toEqual(['e']);
    expect(cardsInSlot(items, col, MO.id)).toEqual([]);
    expect(cardsInSlot(items, col, 'unknown')).toEqual([]);
  });
});

describe('planSlotRename (requirement 9b: a rename never moves dates silently)', () => {
  it('to another weekday with dated cards inside: the question with the number of cards and the new day', () => {
    const col = column([MO, DI]);
    const items = [item('a', { date: DAYS[0] }), item('b', { week: W42, date: DAYS42[0] }), item('c', { date: DAYS[1] })];
    const plan = planSlotRename(items, col, MO.id, 'Mi')!;
    expect(plan.moving).toBe(2);
    expect(plan.weekday).toBe(3);
    expect(plan.next.find((s) => s.id === MO.id)).toEqual({ id: MO.id, label: 'Mi', weekday: 3 });
    expect(plan.unbound.find((s) => s.id === MO.id)).toEqual({ id: MO.id, label: 'Mi' });
    // „Mitverschieben“: the cards move to Wednesday of their own weeks, the others stay
    const moved = applyAll(items, slotChangePatches(items, col, plan.next));
    expect(moved.map((i) => i.date)).toEqual([DAYS[2], DAYS42[2], DAYS[1]]);
    // „Fach vom Wochentag lösen“: the name stays, the dates stay, the cards stay in it (explicit reference)
    const kept = applyAll(items, slotChangePatches(items, col, plan.unbound));
    expect(kept.map((i) => i.date)).toEqual([DAYS[0], DAYS42[0], DAYS[1]]);
    expect(kept.slice(0, 2).map((i) => effectiveSlotId(i, plan.unbound))).toEqual([MO.id, MO.id]);
    expect(effectiveSlotId(kept[2], plan.unbound)).toBe(DI.id);
    // and a Wednesday card of another column or compartment does not go into the unbound „Mi“
    expect(effectiveSlotId(item('w', { date: DAYS[2] }), plan.unbound)).toBeUndefined();
  });

  it('an undated card in a plain compartment renamed to a weekday would get that day: asked as well', () => {
    const col = column([NOTES]);
    const items = [item('a', { slotId: NOTES.id })];
    const plan = planSlotRename(items, col, NOTES.id, 'Fr')!;
    expect(plan).toMatchObject({ moving: 1, weekday: 5 });
    expect(applyAll(items, slotChangePatches(items, col, plan.next))[0].date).toBe(DAYS[4]);
  });

  it('without such cards: no question – an empty compartment, the same day in other words, a plain new name', () => {
    const col = column([MO, DI]);
    const items = [item('a', { date: DAYS[0] })];
    expect(planSlotRename(items, col, DI.id, 'Mi')).toMatchObject({ moving: 0 });
    expect(planSlotRename(items, col, MO.id, 'Montag')).toMatchObject({ moving: 0 });
    // a plain name: the cards keep their dates (explicit reference), nothing to ask
    const plain = planSlotRename(items, col, MO.id, 'Projekt')!;
    expect(plain.moving).toBe(0);
    expect(plain.weekday).toBeUndefined();
    const after = applyAll(items, slotChangePatches(items, col, plain.next));
    expect(after[0].date).toBe(DAYS[0]);
    expect(effectiveSlotId(after[0], plain.next)).toBe(MO.id);
    expect(planSlotRename(items, col, 'unknown', 'X')).toBeUndefined();
  });

  it('renamedSlots: trims, binds the weekday of the new name – or none when told so; the others are copies', () => {
    const list = renamedSlots([MO, NOTES], NOTES.id, '  Do ', true);
    expect(list).toEqual([MO, { id: NOTES.id, label: 'Do', weekday: 4 }]);
    expect(list[0]).not.toBe(MO);
    expect(renamedSlots([MO], MO.id, 'Di', false)).toEqual([{ id: MO.id, label: 'Di' }]);
  });
});

describe('applySlotTemplate (Vorlagen on a column with compartments)', () => {
  it('keeps the compartment of a weekday (id, cards, own name), adds the missing days, drops what the template does not name', () => {
    let k = 0;
    const id = () => `n${k++}`;
    const own = { id: 's-mon', label: 'Montag', weekday: 1 as const };
    const out = applySlotTemplate([NOTES, own, DI], 'workweek', id);
    expect(out.map((s) => s.label)).toEqual(['Montag', 'Di', 'Mi', 'Do', 'Fr']);
    expect(out[0].id).toBe('s-mon');
    expect(out[1].id).toBe(DI.id);
    expect(out.slice(2).map((s) => s.id)).toEqual(['n0', 'n1', 'n2']);
    expect(out.map((s) => s.weekday)).toEqual([1, 2, 3, 4, 5]);
    // a second compartment of a weekday is not reused twice
    const twice = applySlotTemplate([DI, { id: 's-di2', label: 'Dienstag', weekday: 2 }], 'week', id);
    expect(twice.filter((s) => s.weekday === 2).map((s) => s.id)).toEqual([DI.id]);
    expect(twice).toHaveLength(7);
    // on an empty column: the template with fresh ids
    expect(applySlotTemplate([], 'workweek', id).map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
  });
});

describe('slotCreateFields („+“ in an empty frame)', () => {
  it('a weekday compartment: the day of the week as date, no reference needed; a plain one: the reference', () => {
    const slots = [MO, DI, NOTES];
    expect(slotCreateFields(slots, WEEK, DI.id)).toEqual({ date: DAYS[1] });
    expect(slotCreateFields(slots, W42, MO.id)).toEqual({ date: DAYS42[0] });
    expect(slotCreateFields(slots, WEEK, NOTES.id)).toEqual({ slotId: NOTES.id });
    expect(slotCreateFields(slots, WEEK, 'unknown')).toEqual({});
    // a second compartment of the same weekday: date and reference (the date alone would put it in the first)
    const di2 = makeSlot('s-di2', 'Dienstag');
    expect(slotCreateFields([MO, DI, di2], WEEK, di2.id)).toEqual({ date: DAYS[1], slotId: di2.id });
    // the created card stands in the compartment
    for (const s of [MO, DI, NOTES]) {
      const created = item('n', slotCreateFields(slots, WEEK, s.id));
      expect(effectiveSlotId(created, slots)).toBe(s.id);
    }
  });
});

describe('slotDropLabel (requirement 9a: „Aus Fach „Di“ genommen · Datum entfernt“)', () => {
  it('only when the drop below the compartments took the date away', () => {
    const slots = [MO, DI];
    const dated = item('a', { date: DAYS[1], start: '14:00', end: '15:00' });
    const below = slotDropPatch(dated, slots, null);
    expect(below).toMatchObject({ date: undefined, start: undefined, end: undefined });
    expect(slotDropLabel(dated, slots, below)).toBe('Aus Fach „Di“ genommen · Datum entfernt');
    // into a compartment, or a card whose date binds nothing: no such toast
    expect(slotDropLabel(dated, slots, slotDropPatch(dated, slots, MO.id))).toBeUndefined();
    const sunday = item('b', { date: DAYS[6] });
    expect(slotDropLabel(sunday, slots, slotDropPatch(sunday, slots, null))).toBeUndefined();
    expect(slotDropLabel(item('c'), slots, slotDropPatch(item('c'), slots, null))).toBeUndefined();
  });
});

describe('withCanonicalSlots (one store rule for every other change – requirement 7)', () => {
  const slots = [MO, DI, NOTES];
  const slotsOf = (columnId: Id) => (columnId === 'c1' ? slots : []);

  it('a calendar drop to another day: out of the bound compartment, into that day’s by the date alone; undo restores it', () => {
    const a = item('a', { date: DAYS[0], slotId: undefined });
    const b = item('b', { date: DAYS[0], slotId: MO.id }); // a redundant reference (as a sync could leave)
    const items = { a, b };
    const patches: Patch[] = [a, b].map((it) => {
      const after = placeAllDay(it, DAYS[1]);
      return { itemId: it.id, before: beforeOf(it, after), after };
    });
    const out = withCanonicalSlots(items, patches, slotsOf);
    const next = [applyPatch(a, out[0].after), applyPatch(b, out[1].after)];
    expect(next.map((i) => effectiveSlotId(i, slots))).toEqual([DI.id, DI.id]);
    expect(next.map((i) => i.slotId)).toEqual([undefined, undefined]);
    // undo: the inverse gives back exactly what was there
    const back = invertPatches(out).reduce((acc, p) => ({ ...acc, [p.itemId]: applyPatch(acc[p.itemId], p.after) }), { a: next[0], b: next[1] } as Record<string, Item>);
    expect(back).toEqual(items);
  });

  it('a plain compartment keeps its card on another day; a move to a column without compartments drops the reference', () => {
    const n = item('n', { slotId: NOTES.id, date: DAYS[0] });
    const day = placeAllDay(n, DAYS[3]);
    expect(withCanonicalSlots({ n }, [{ itemId: 'n', before: beforeOf(n, day), after: day }], slotsOf)[0].after.slotId).toBeUndefined();
    expect('slotId' in withCanonicalSlots({ n }, [{ itemId: 'n', before: beforeOf(n, day), after: day }], slotsOf)[0].after).toBe(false);
    const toC2 = { columnId: 'c2' };
    const out = withCanonicalSlots({ n }, [{ itemId: 'n', before: beforeOf(n, toC2), after: toC2 }], slotsOf);
    expect(out[0].after).toEqual({ columnId: 'c2', slotId: undefined });
    expect(out[0].before).toEqual({ columnId: 'c1', slotId: NOTES.id });
  });

  it('several patches of one card: folded into its last one; existence patches and unknown cards stay as they are', () => {
    const a = item('a', { date: DAYS[0], slotId: MO.id });
    const p1: Patch = { itemId: 'a', before: { date: DAYS[0] }, after: { date: DAYS[2] } };
    const p2: Patch = { itemId: 'a', before: { title: 'a' }, after: { title: 'x' } };
    const create: Patch = { itemId: 'z', before: { id: undefined }, after: { ...item('z', { slotId: 'gone' }) } };
    const out = withCanonicalSlots({ a }, [p1, create, p2, { itemId: 'ghost', before: {}, after: { title: 'g' } }], slotsOf);
    expect(out[0]).toEqual(p1);
    expect(out[1]).toEqual(create);
    expect(out[2]).toEqual({ itemId: 'a', before: { title: 'a', slotId: MO.id }, after: { title: 'x', slotId: undefined } });
    expect(out[3].after).toEqual({ title: 'g' });
  });

  it('property: never moves a card, the result is canonical, and undo is exact – with „Heute“ columns: no stored compartment, no date without a user action (2000 random changes)', () => {
    const rnd = mulberry32(13);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const HEUTE = todaySlot('s-heute');
    const refs = [undefined, MO.id, DI.id, NOTES.id, HEUTE.id, 'gone'];
    const WEEKS = [WEEK, W42];
    const COLUMNS = ['c1', 'c2', 'c3'];
    const TIME: (keyof Item)[] = ['date', 'start', 'end', 'timeRangeId'];
    const timeOf = (i: Item) => TIME.map((k) => i[k]);
    // the counts of the acceptance (G18: 0 stored references for „Heute“, 0 dates changed without a user action) and the cases
    // that prove „Heute“ took part (each > 0)
    const count = { storedToday: 0, dateDrift: 0, inToday: 0, dropIn: 0, dropOut: 0, otherCell: 0 };
    for (let n = 0; n < 2000; n++) {
      // r13-g18: the column c3 of the kind „Heute“ with a random today of either week – or none (a caller without today)
      const today: IsoDate | undefined = pick([undefined, ...DAYS, ...DAYS42]);
      const sourceOf = (columnId: Id): SlotSource => (columnId === 'c1' ? slots : columnId === 'c3' ? { slots: [HEUTE], slotMode: 'today', today } : []);
      const week = pick(WEEKS);
      const date = pick([undefined, ...weekDays(week)]);
      const it = item(`i${n}`, {
        week,
        date,
        slotId: pick(refs),
        columnId: pick(COLUMNS),
        doneAt: rnd() < 0.3 ? T : undefined,
        kind: rnd() < 0.2 ? ('event' as const) : undefined,
        ...(date !== undefined && rnd() < 0.4 ? { start: '09:00', end: '10:00' } : {}),
      });
      const after: Partial<Item> = pick([
        { date: pick([undefined, ...weekDays(week)]) },
        { columnId: pick(COLUMNS) },
        { title: 'x' },
        { week: pick(WEEKS) },
        { doneAt: rnd() < 0.5 ? T : undefined },
      ]);
      const out = withCanonicalSlots({ [it.id]: it }, [{ itemId: it.id, before: beforeOf(it, after), after }], sourceOf);
      const plain = applyPatch(it, after);
      const fixed = applyPatch(it, out[0].after);
      const src = sourceOf(fixed.columnId);
      // where it stands is what the change alone says
      expect(effectiveSlotId(fixed, src)).toBe(effectiveSlotId(plain, sourceOf(plain.columnId)));
      // canonical: normalizing again changes nothing
      expect(normalizeSlotPatch(fixed, src)).toEqual({});
      expect(applyPatch(fixed, out[0].before)).toEqual(it);
      // r13-g18: the store's rule never touches a date or a time – only the change itself does
      if (JSON.stringify(timeOf(fixed)) !== JSON.stringify(timeOf(plain))) count.dateDrift++;
      if (fixed.columnId === 'c3' && fixed.slotId !== undefined) count.storedToday++;
      // one place: a compartment of the card's own cell, and the cell says the same as the column („Heute“ only in today's week)
      const cell = cellSlotSource(src, fixed.week);
      const at = effectiveSlotId(fixed, cell);
      expect(at === undefined || slotListOf(cell).some((s) => s.id === at)).toBe(true);
      expect(at).toBe(effectiveSlotId(fixed, src));
      if (fixed.columnId === 'c3' && at !== undefined) count.inToday++;

      // a drop (a user action) into a random cell and section: the card lands exactly there; in „Heute“ the date changes only as
      // G18-E2 says – into it today's, out of it into „Allgemein“ none (with time), in a cell without compartment not at all
      const toWeek = pick(WEEKS);
      const toColumn = pick(['c1', 'c3']);
      const toSrc = sourceOf(toColumn);
      const toCell = cellSlotSource(toSrc, toWeek);
      const target = pick([null, ...slotListOf(toCell).map((s) => s.id)]);
      const moved = applyPatch(it, moveToCell(it, toWeek, toColumn, it.sortKey));
      const patch = slotDropPatch(moved, toSrc, target, T);
      const dropped = applyPatch(moved, patch);
      expect(effectiveSlotId(dropped, toCell) ?? null).toBe(target);
      expect(applyPatch(dropped, beforeOf(moved, patch))).toEqual(moved);
      if (toColumn === 'c3') {
        if (dropped.slotId !== undefined) count.storedToday++;
        const wasIn = effectiveSlotId(moved, toCell) !== undefined;
        const taken = target === null && wasIn;
        expect(dropped.date).toBe(target !== null ? today : taken ? undefined : moved.date);
        expect([dropped.start, dropped.end, dropped.timeRangeId]).toEqual(taken ? [undefined, undefined, undefined] : [moved.start, moved.end, moved.timeRangeId]);
        // the toast says it exactly when the date went
        expect(slotDropLabel(moved, toSrc, patch)).toBe(taken ? `Aus Fach „${TODAY_SLOT_LABEL}“ genommen · Datum entfernt` : undefined);
        if (target !== null) count.dropIn++;
        else if (taken) count.dropOut++;
        if (slotListOf(toCell).length === 0) count.otherCell++;
        // „+“ and N in the cell: today's date in today's cell, nothing elsewhere – never a reference
        expect(slotCreateFields(toSrc, toWeek, HEUTE.id)).toEqual(today !== undefined && isoWeekOf(today) === toWeek ? { date: today } : {});
      }
    }
    expect({ storedToday: count.storedToday, dateDrift: count.dateDrift }).toEqual({ storedToday: 0, dateDrift: 0 });
    for (const k of ['inToday', 'dropIn', 'dropOut', 'otherCell'] as const) expect(count[k], k).toBeGreaterThan(0);
  });

  it('property (r13-g2, r13-g18 with „Heute“ both ways): every change of the kind keeps every card, date and time, ends with compartments, says where the cards go, and undo is exact (600 random columns)', () => {
    const rnd = mulberry32(29);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const KINDS = ['free', 'weekdays', 'stages', 'today'] as const;
    const NAMES = ['Uni', 'Arbeit', 'Mo', 'Montag', 'Mi', 'Fr.', 'Hoch', 'So'];
    const KEPT: (keyof Item)[] = ['id', 'columnId', 'week', 'date', 'start', 'end', 'timeRangeId', 'doneAt', 'kind', 'title'];
    const keep = (i: Item) => Object.fromEntries(KEPT.map((k) => [k, i[k]]));
    // r13-g18: the changes to and from „Heute“ (each > 0, so the property covers them)
    const ways = { toToday: 0, fromToday: 0 };
    for (let n = 0; n < 600; n++) {
      const from = pick(KINDS);
      const size = 1 + Math.floor(rnd() * 4);
      const slots: ColumnSlot[] =
        from === 'weekdays'
          ? weekdaySlotsFor([], ALL_WEEKDAYS.filter(() => rnd() < 0.5).concat(pick(ALL_WEEKDAYS)), (() => { let k = 0; return () => `w${n}-${++k}`; })())
          : from === 'stages'
            ? Array.from({ length: 1 + size }, (_, i) => plainSlot(`s${n}-${i}`, `Stufe ${i}`))
            : from === 'today'
              ? [todaySlot(`h${n}`)]
              : Array.from({ length: size }, (_, i) => (rnd() < 0.3 ? makeSlot(`f${n}-${i}`, pick(NAMES)) : plainSlot(`f${n}-${i}`, pick(NAMES))));
      // r13-g18: the view field today (a day of the cards' week, of the next one, or none) – read only by „Heute“
      const today: IsoDate | undefined = pick([undefined, ...DAYS, ...DAYS42]);
      const col = { id: 'c1', slots, ...(from === 'free' ? {} : { slotMode: from }), ...(today === undefined ? {} : { today }) };
      const cards = Array.from({ length: Math.floor(rnd() * 7) }, (_, i) =>
        item(`k${n}-${i}`, {
          columnId: pick(['c1', 'c1', 'c1', 'c2']),
          sortKey: `a${i}`,
          date: pick([undefined, undefined, ...DAYS]),
          slotId: pick([undefined, 'gone', ...slots.map((s) => s.id)]),
          doneAt: rnd() < 0.25 ? T : undefined,
          kind: rnd() < 0.15 ? ('event' as const) : undefined,
        }),
      );
      // a time only with a date (I3)
      for (const c of cards) if (c.date && rnd() < 0.5) Object.assign(c, { start: '09:00', end: '10:30' });
      for (const to of KINDS) {
        if (to === slotModeOf(col)) continue;
        let k = 0;
        const plan = planSlotKind(cards, col, to, () => defaultStages(() => `p${n}-${++k}`), () => `d${n}-${++k}`);
        // never an empty list after a change (G2-E2): „Wochentage“ without a day that comes along begin with Mo–Fr
        expect(plan.slots.length).toBeGreaterThan(0);
        expect(columnSlotErrors({ slots: plan.slots, slotMode: plan.slotMode })).toEqual([]);
        // G18-E3: to „Heute“ every compartment goes and its one comes; from „Heute“ the new kind begins with its start
        if (to === 'today') {
          ways.toToday++;
          expect(plan).toMatchObject({ slotMode: 'today', fresh: true, slots: [{ label: TODAY_SLOT_LABEL }] });
          expect(plan.dropped).toEqual(slots);
        }
        if (from === 'today') {
          ways.fromToday++;
          expect(plan.fresh).toBe(true);
          expect(plan.dropped).toEqual(slots);
          const start = { free: [NEW_SLOT_LABEL], weekdays: ['Mo', 'Di', 'Mi', 'Do', 'Fr'], stages: DEFAULT_STAGE_LABELS }[to as 'free' | 'weekdays' | 'stages'];
          expect(plan.slots.map((s) => s.label)).toEqual(start);
        }
        const next = { slots: plan.slots, slotMode: plan.slotMode, ...(today === undefined ? {} : { today }) };
        const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
        // every card stays – its column, week, date, time, done and kind; only its compartment and its order may change
        expect(after.map(keep)).toEqual(cards.map(keep));
        for (const p of plan.patches) expect(Object.keys(p.after).every((key) => key === 'slotId' || key === 'sortKey')).toBe(true);
        // canonical afterwards, and undo is exact
        for (const c of after) if (c.columnId === 'c1') expect(normalizeSlotPatch(c, next)).toEqual({});
        for (const p of plan.patches) {
          const card = cards.find((c) => c.id === p.itemId)!;
          expect(applyPatch(applyPatch(card, p.after), p.before)).toEqual(card);
        }
        // the question's counts are what happens
        const own = cards.filter((c) => c.columnId === 'c1');
        expect(plan.cards).toBe(own.length);
        if (to === 'stages') {
          expect((plan.toFirst ?? 0) + (plan.toLast ?? 0)).toBe(own.length);
        } else {
          let general = 0;
          let other = 0;
          for (const [i, c] of cards.entries()) {
            if (c.columnId !== 'c1') continue;
            const was = effectiveSlotId(c, col);
            const now = effectiveSlotId(after[i], next);
            if (was === now) continue;
            if (now === undefined) general++;
            else other++;
          }
          expect([plan.toGeneral, plan.toOther]).toEqual([general, other]);
        }
        // „Heute“ never keeps a reference
        if (to === 'today') for (const c of after) if (c.columnId === 'c1') expect(c.slotId).toBeUndefined();
      }
    }
    expect(ways.toToday).toBeGreaterThan(0);
    expect(ways.fromToday).toBeGreaterThan(0);
  });
});
