// Eigenschaftsbasierte Tests der Verschiebe-Regeln mit fast-check (Plan §11 „moveRules eigenschaftsbasiert (fast-check)“,
// §5.2; Entscheidungen 4, 7, 8). Die Generatoren sind die früheren mulberry32-Generatoren als fc.Arbitrary nachgebaut (gleiche
// Bereiche und Anteile); fast-check schrumpft ein Gegenbeispiel und meldet Seed und Pfad zum Nachspielen. Fester Seed je
// Eigenschaft, je 500 Fälle — auch der Board-Test über das Repository (je Fall eine eigene IndexedDB, danach gelöscht).

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { dateToDays, daysToDate, hhmmOf, isoWeekday, isoWeekOf, minutesOf, weeksBetween } from '../../src/core/domain/isoWeek';
import {
  applyPatch,
  beforeOf,
  moveToCell,
  placeAllDay,
  placeAtTime,
  placeInTimeRange,
  placeOnDay,
  resizeEnd,
  resizeStart,
  shiftWeeks,
  toggleDone,
  unplace,
} from '../../src/core/domain/moveRules';
import { precisionOf } from '../../src/core/domain/placement';
import type { Id, IsoDate, IsoWeek, Item, Patch, Precision } from '../../src/core/domain/types';
import { MIN_DURATION_MIN, validateItem } from '../../src/core/domain/validate';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { invertPatches } from '../../src/core/store/undo';

const RUNS = 500;
/**
 * Zeitlimit des Board-Tests über das Repository: 500 Fälle brauchen allein ~2 s, die volle Suite läuft parallel in
 * mehreren Workern — die Vitest-Vorgabe von 5 s wäre dort knapp; schrumpft fast-check ein Gegenbeispiel, dauert es länger.
 */
const STORE_TIMEOUT_MS = 60_000;
const SEED = 20261009;
const DAY_END = 23 * 60 + 59;
const DONE_AT = 1_790_000_000_000;

const COLUMNS = ['c1', 'c2', 'c3'];
const RANGES = ['tr-v', 'tr-n', 'tr-a'];
const ctx = { columns: COLUMNS.map((id) => ({ id })), timeRanges: RANGES.map((id) => ({ id })) };

/** Fester Seed je Eigenschaft (SEED + Versatz) — dieselben Fälle in jedem Lauf. */
function params(offset: number): { seed: number; numRuns: number } {
  return { seed: SEED + offset, numRuns: RUNS };
}

// ---------------------------------------------------------------------------------------------
// Generatoren
// ---------------------------------------------------------------------------------------------

/** true mit `percent` % (wie `rnd() < p` im früheren Generator); schrumpft zu false. */
function chance(percent: number): fc.Arbitrary<boolean> {
  return fc.oneof({ arbitrary: fc.constant(false), weight: 100 - percent }, { arbitrary: fc.constant(true), weight: percent });
}

/** Minutenwert in [lo, hi], in 20 % der Fälle mit halber Minute (die Regeln runden selbst). */
function arbMinute(lo: number, hi: number): fc.Arbitrary<number> {
  return fc.tuple(fc.integer({ min: lo, max: hi }), chance(20)).map(([m, half]) => m + (half ? 0.5 : 0));
}

const FIRST_DAY = dateToDays('2025-01-01');
const LAST_DAY = dateToDays('2028-12-31');

const arbDate: fc.Arbitrary<IsoDate> = fc.integer({ min: FIRST_DAY, max: LAST_DAY }).map(daysToDate);
const arbWeek: fc.Arbitrary<IsoWeek> = arbDate.map(isoWeekOf);
const arbColumn: fc.Arbitrary<Id> = fc.constantFrom(...COLUMNS);
const arbRange: fc.Arbitrary<Id> = fc.constantFrom(...RANGES);

/** Von/Bis in Minuten: zu 80 % auf dem 15-min-Raster, sonst minutengenau; Dauer ≥ 15, Ende ≤ 23:59. */
const arbTimes: fc.Arbitrary<[number, number]> = fc.oneof(
  {
    weight: 80,
    arbitrary: fc
      .tuple(fc.integer({ min: 0, max: 94 }), fc.integer({ min: 1, max: 16 })) // Start 00:00 … 23:30
      .map(([slot, len]): [number, number] => [15 * slot, Math.min(DAY_END, 15 * slot + 15 * len)]),
  },
  {
    weight: 20,
    arbitrary: fc
      .integer({ min: 0, max: DAY_END - MIN_DURATION_MIN })
      .chain((s) => fc.integer({ min: s + MIN_DURATION_MIN, max: DAY_END }).map((e): [number, number] => [s, e])),
  },
);

/** Gültiges Item: Woche 2025–2028, Platzierungsstufe 0–3 (gleich verteilt), zu 20 % erledigt. */
function arbItem(id = 'i1'): fc.Arbitrary<Item> {
  return fc
    .record({
      date: arbDate,
      columnId: arbColumn,
      sortDigit: fc.integer({ min: 0, max: 9 }),
      done: chance(20),
      stage: fc.integer({ min: 0, max: 3 }),
      range: arbRange,
      times: arbTimes,
    })
    .map(({ date, columnId, sortDigit, done, stage, range, times }) => {
      const it: Item = {
        id,
        title: `Element ${id}`,
        columnId,
        week: isoWeekOf(date),
        sortKey: `a${sortDigit}`,
        createdAt: 1,
        updatedAt: 1,
      };
      if (done) it.doneAt = DONE_AT;
      if (stage >= 1) it.date = date;
      if (stage === 2) it.timeRangeId = range;
      if (stage === 3) {
        it.start = hhmmOf(times[0]);
        it.end = hhmmOf(times[1]);
      }
      return it;
    });
}

/** Ein Regelaufruf mit fertig erzeugten Argumenten; fast-check zeigt ihn im Gegenbeispiel als „regel(arg, …)“. */
interface Move {
  rule: string;
  apply: (it: Item) => Partial<Item>;
}

function move<A extends unknown[]>(rule: string, args: fc.Arbitrary<A>, run: (it: Item, ...a: A) => Partial<Item>): fc.Arbitrary<Move> {
  return args.map((a) => ({
    rule,
    apply: (it: Item) => run(it, ...a),
    [fc.toStringMethod]: () => `${rule}(${a.map((x) => JSON.stringify(x)).join(', ')})`,
  }));
}

interface Rule {
  name: string;
  arb: fc.Arbitrary<Move>;
}

const RULES: Rule[] = [
  { name: 'moveToCell', arb: move('moveToCell', fc.tuple(arbWeek, arbColumn), (it, week, col) => moveToCell(it, week, col, 'b0')) },
  { name: 'shiftWeeks', arb: move('shiftWeeks', fc.tuple(fc.integer({ min: -60, max: 60 })), shiftWeeks) },
  { name: 'placeOnDay', arb: move('placeOnDay', fc.tuple(arbDate), placeOnDay) },
  { name: 'placeAllDay', arb: move('placeAllDay', fc.tuple(arbDate), placeAllDay) },
  { name: 'placeInTimeRange', arb: move('placeInTimeRange', fc.tuple(arbDate, arbRange), placeInTimeRange) },
  { name: 'placeAtTime', arb: move('placeAtTime', fc.tuple(arbDate, arbMinute(-120, 1600), arbMinute(-30, 1500)), placeAtTime) },
  { name: 'resizeEnd', arb: move('resizeEnd', fc.tuple(arbMinute(-120, 1600)), resizeEnd) },
  { name: 'resizeStart', arb: move('resizeStart', fc.tuple(arbMinute(-120, 1600)), resizeStart) },
  { name: 'unplace', arb: move('unplace', fc.tuple(), unplace) },
  { name: 'toggleDone', arb: move('toggleDone', fc.tuple(fc.integer({ min: 0, max: 1_000_000 }).map((n) => DONE_AT + n)), toggleDone) },
];

const ruleArb = (name: string): fc.Arbitrary<Move> => RULES.find((r) => r.name === name)!.arb;
const anyMove: fc.Arbitrary<Move> = fc.oneof(...RULES.map((r) => r.arb));

const tag = (it: Item, p?: Partial<Item>) => `${JSON.stringify(it)}${p ? ` → ${JSON.stringify(p)}` : ''}`;

// ---------------------------------------------------------------------------------------------
// Eigenschaften
// ---------------------------------------------------------------------------------------------

describe('moveRules eigenschaftsbasiert (fast-check, Seed fest, je 500 Fälle)', () => {
  it('der Generator liefert gültige Items aller vier Stufen', () => {
    fc.assert(
      fc.property(arbItem(), (it) => {
        expect(validateItem(it, ctx), tag(it)).toEqual([]);
      }),
      params(0),
    );
    const counts = [0, 0, 0, 0];
    for (const it of fc.sample(arbItem(), params(0))) counts[precisionOf(it)]++;
    expect(counts.every((n) => n > 50), `Stufen 0–3: ${counts.join(' / ')}`).toBe(true);
  });

  it.each<[string, Rule, number]>(RULES.map((r, k) => [r.name, r, k]))('%s: Ergebnis hält alle Invarianten I1–I6', (_name, rule, k) => {
    fc.assert(
      fc.property(arbItem(), rule.arb, (it, m) => {
        const p = m.apply(it);
        const next = applyPatch(it, p);
        expect(validateItem(next, ctx), tag(it, p)).toEqual([]);
        // Entscheidung 8: Zeitbereich und Uhrzeit schließen sich aus
        expect(next.timeRangeId !== undefined && (next.start !== undefined || next.end !== undefined), tag(it, p)).toBe(false);
        // Identität und Zeitstempel fasst keine Regel an
        expect(Object.keys(p).some((key) => key === 'id' || key === 'createdAt'), tag(it, p)).toBe(false);
      }),
      params(100 + k),
    );
  });

  it.each<[string, Rule, number]>(RULES.map((r, k) => [r.name, r, k]))('%s: Undo-Inverse — beforeOf stellt das Item exakt wieder her', (_name, rule, k) => {
    fc.assert(
      fc.property(arbItem(), rule.arb, (it, m) => {
        const p = m.apply(it);
        expect(applyPatch(applyPatch(it, p), beforeOf(it, p)), tag(it, p)).toStrictEqual(it);
      }),
      params(200 + k),
    );
  });

  it('Entscheidung 7: Uhrzeit-Regeln halten Dauer ≥ 15 min und Ende ≤ 23:59', () => {
    const timeMoves = fc.tuple(ruleArb('placeAtTime'), ruleArb('resizeEnd'), ruleArb('resizeStart'));
    fc.assert(
      fc.property(arbItem(), timeMoves, (it, moves) => {
        for (const m of moves) {
          const p = m.apply(it);
          const next = applyPatch(it, p);
          if (next.start === undefined || next.end === undefined) continue;
          const s = minutesOf(next.start);
          const e = minutesOf(next.end);
          expect(s, `${m.rule} · ${tag(it, p)}`).toBeGreaterThanOrEqual(0);
          expect(e, `${m.rule} · ${tag(it, p)}`).toBeLessThanOrEqual(DAY_END);
          expect(e - s, `${m.rule} · ${tag(it, p)}`).toBeGreaterThanOrEqual(MIN_DURATION_MIN);
        }
      }),
      params(300),
    );
  });

  it('Entscheidung 4: shiftWeeks(n) verschiebt das Datum um 7·n Tage, Wochentag, Zeitbereich und Uhrzeit bleiben', () => {
    fc.assert(
      fc.property(arbItem(), fc.integer({ min: -60, max: 60 }), (it, n) => {
        const p = shiftWeeks(it, n);
        const next = applyPatch(it, p);
        expect(weeksBetween(it.week, next.week), tag(it, p)).toBe(n);
        expect(Object.keys(p).every((key) => key === 'date' || key === 'week'), tag(it, p)).toBe(true);
        if (it.date) {
          expect(dateToDays(next.date!) - dateToDays(it.date), tag(it, p)).toBe(7 * n);
          expect(isoWeekday(next.date!), tag(it, p)).toBe(isoWeekday(it.date));
          expect(next.week, tag(it, p)).toBe(isoWeekOf(next.date!));
        }
        expect([next.timeRangeId, next.start, next.end, next.columnId], tag(it, p)).toEqual([it.timeRangeId, it.start, it.end, it.columnId]);
      }),
      params(400),
    );
  });

  it('shiftWeeks(n) gefolgt von shiftWeeks(−n) ergibt das Ausgangs-Item', () => {
    fc.assert(
      fc.property(arbItem(), fc.integer({ min: -60, max: 60 }), (it, n) => {
        const there = applyPatch(it, shiftWeeks(it, n));
        expect(applyPatch(there, shiftWeeks(there, -n)), tag(it)).toStrictEqual(it);
      }),
      params(500),
    );
  });

  it('Entscheidung 4: moveToCell über n Wochen behält Wochentag und Zeit, setzt Spalte und sortKey', () => {
    fc.assert(
      fc.property(arbItem(), arbWeek, arbColumn, (it, week, columnId) => {
        const p = moveToCell(it, week, columnId, 'b0');
        const next = applyPatch(it, p);
        const n = weeksBetween(it.week, week);
        expect(next.week, tag(it, p)).toBe(week);
        expect([next.columnId, next.sortKey], tag(it, p)).toEqual([columnId, 'b0']);
        if (it.date) {
          expect(dateToDays(next.date!) - dateToDays(it.date), tag(it, p)).toBe(7 * n);
          expect(isoWeekday(next.date!), tag(it, p)).toBe(isoWeekday(it.date));
        }
        expect([next.timeRangeId, next.start, next.end], tag(it, p)).toEqual([it.timeRangeId, it.start, it.end]);
      }),
      params(600),
    );
  });

  it('Stufen nach der Regel: unplace 0 · placeAllDay 1 · placeInTimeRange 2 · placeAtTime 3 · placeOnDay ≥ 1 · Rest unverändert', () => {
    const expected: Record<string, (before: Precision) => Precision> = {
      unplace: () => 0,
      placeAllDay: () => 1,
      placeInTimeRange: () => 2,
      placeAtTime: () => 3,
      placeOnDay: (before) => (before === 0 ? 1 : before),
      moveToCell: (before) => before,
      shiftWeeks: (before) => before,
      resizeEnd: (before) => before,
      resizeStart: (before) => before,
      toggleDone: (before) => before,
    };
    expect(Object.keys(expected).sort()).toEqual(RULES.map((r) => r.name).sort());
    fc.assert(
      fc.property(arbItem(), fc.tuple(...RULES.map((r) => r.arb)), (it, moves) => {
        for (const m of moves) {
          const p = m.apply(it);
          expect(precisionOf(applyPatch(it, p)), `${m.rule} · ${tag(it, p)}`).toBe(expected[m.rule](precisionOf(it)));
        }
      }),
      params(700),
    );
  });

  // Über den echten Schreibpfad (Dexie-Repository auf fake-indexeddb): Auf Domain-Ebene ist die Erhaltung von Anzahl
  // und Ids schon durch die Bauweise gegeben (eine Regel liefert nur einen Patch ohne `id`, siehe oben); verdoppeln
  // oder verlieren kann ein Element erst beim Anwenden. Dazu Sammel-Patches (eine Transaktion, auch zweimal dasselbe
  // Element) und Patches auf unbekannte Ids, die nichts anlegen dürfen.
  it(`Board über das Repository (${RUNS} Fälle): Verschieben erhält Anzahl und Ids; Undo über das persistierte Log stellt den Bestand exakt her`, { timeout: STORE_TIMEOUT_MS }, async () => {
    const BOARD_SIZE = 12;
    const STEPS = 8;
    /** Eine Regel auf das Element an Position `target` (Index in die Liste, wie `pick` früher). */
    const arbOp = fc.record({ target: fc.integer({ min: 0, max: BOARD_SIZE - 1 }), move: anyMove });
    const arbStep = fc.record({
      // zu 30 % zwei Patches in einer Transaktion, sonst einer
      ops: fc.oneof({ arbitrary: fc.tuple(arbOp), weight: 70 }, { arbitrary: fc.tuple(arbOp, arbOp), weight: 30 }),
      // zu 25 % zusätzlich ein Patch auf eine unbekannte Id
      foreign: chance(25),
    });
    const arbBoard = fc.record({
      original: fc.tuple(...Array.from({ length: BOARD_SIZE }, (_, k) => arbItem(`i${k}`))),
      steps: fc.array(arbStep, { minLength: STEPS, maxLength: STEPS }),
    });
    const byId = (xs: readonly Item[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let run = 0; // je Fall (auch beim Schrumpfen) eine frische Datenbank

    await fc.assert(
      fc.asyncProperty(arbBoard, async ({ original, steps }) => {
        const label = `Fall ${run}`;
        const db = createDb(`moverules-board-${run++}`);
        try {
          const repo = createRepository(db);
          await repo.putItems(original);
          let expected = original.map((x) => ({ ...x })); // Erwartung rein über die Domäne
          for (const [step, { ops, foreign }] of steps.entries()) {
            const patches: Patch[] = [];
            for (const { target: k, move: m } of ops) {
              const target = expected[k];
              const after = m.apply(target);
              patches.push({ itemId: target.id, before: beforeOf(target, after), after });
              expected = expected.map((x) => (x.id === target.id ? applyPatch(x, after) : x));
            }
            if (foreign) patches.push({ itemId: `fremd-${step}`, before: {}, after: { title: 'Geist', week: original[0].week } });
            await repo.applyPatches(patches);
            await repo.undo.push({ id: `u${step}`, at: step, label: 'Schritt', patches }); // Spalte `patches` als JSON (undefined → null)
          }
          const moved = await repo.allItems();
          expect(moved.length, label).toBe(original.length);
          expect(byId(moved).map((x) => x.id), label).toEqual(byId(original).map((x) => x.id));
          expect(byId(moved), label).toStrictEqual(byId(expected));
          for (const x of moved) expect(validateItem(x, ctx), `${label}: ${JSON.stringify(x)}`).toEqual([]);
          for (let entry = await repo.undo.pop(); entry; entry = await repo.undo.pop()) {
            await repo.applyPatches(invertPatches(entry.patches));
          }
          expect(byId(await repo.allItems()), label).toStrictEqual(byId(original));
        } finally {
          await db.delete(); // 500 Fälle (und jeder Schrumpfschritt) sollen keine offenen Datenbanken im Speicher stapeln
        }
      }),
      params(800),
    );
  });
});
