// r13-kd7 (Auftrag runde13-los-m Paket KD7 requirements 1, 2, 5 and 7; KV-09, KV-10 rows 3 to 5, KD-E8 A, KD7-E2): the duration
// of an item (core/domain/duration) – a clock time says it, else the estimate `durationMin`; the words „~1 h“; what a typed
// duration means; setting it (one patch per choice) – and that it survives every change of stage (the table of KV-10 as moves
// between Ablage, Ganztägig, Bereich and Uhrzeit, all 12 of them), the board's slot drops (core/domain/slots), the meta line of a
// card (core/layout/metaLine) and the room of „~1 h“ in a compact calendar block (core/layout/compactBlock). The ICS export stays
// as it was (tests/unit/ics.test.ts; a duration without a clock time is never written).

import { describe, expect, it } from 'vitest';

import {
  DURATION_CHOICES,
  durationAmount,
  durationFits,
  durationOf,
  durationPlan,
  durationProblem,
  durationSpoken,
  dragDuration,
  estimateLabel,
  estimateShown,
  estimateSpoken,
  estimateText,
  keptDuration,
  parseDuration,
} from '../../src/core/domain/duration';
import { allDayPlan, moveItemTo } from '../../src/core/domain/itemActions';
import { applyPatch, placeAllDay, placeAtTime, placeInTimeRange, placeOnAllDayRow, unplace } from '../../src/core/domain/moveRules';
import { precisionOf } from '../../src/core/domain/placement';
import { slotDropPatch } from '../../src/core/domain/slots';
import type { Column, Item } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';
import { buildIcs } from '../../src/core/calendar/ics';
import { type CompactBlockMetrics, compactTextWidth, durationSignFits } from '../../src/core/layout/compactBlock';
import { hasMetaLine, keepsMetaLine } from '../../src/core/layout/metaLine';

const T = 1_000;
const DAY = '2026-11-11';
const OTHER = '2026-11-12';
const DEFAULT = 60;

function item(extra: Partial<Item> = {}): Item {
  return { id: 'i1', title: 'Lernen', columnId: 'uni', week: '2026-W46', sortKey: 'a0', createdAt: T, updatedAt: T, ...extra };
}

describe('durationSpoken – the duration for assistive technology (r14-dz requirement 3 „Dauer, 45 Minuten“)', () => {
  it('says minutes, hours and both in words', () => {
    expect(durationSpoken(45)).toBe('45 Minuten');
    expect(durationSpoken(1)).toBe('1 Minute');
    expect(durationSpoken(60)).toBe('1 Stunde');
    expect(durationSpoken(120)).toBe('2 Stunden');
    expect(durationSpoken(90)).toBe('1 Stunde 30 Minuten');
    expect(durationSpoken(61)).toBe('1 Stunde 1 Minute');
  });
});

describe('durationOf – a clock time says it, else the estimate (requirement 1)', () => {
  it('reads end minus start of a clock time', () => {
    expect(durationOf(item({ date: DAY, start: '14:00', end: '15:30' }))).toBe(90);
  });
  it('reads the estimate without a clock time', () => {
    expect(durationOf(item({ date: DAY, timeRangeId: 'tr-n', durationMin: 45 }))).toBe(45);
    expect(durationOf(item({ durationMin: 120 }))).toBe(120);
  });
  it('passes over an estimate beside a clock time (the clock time wins)', () => {
    expect(durationOf(item({ date: DAY, start: '09:00', end: '09:45', durationMin: 120 }))).toBe(45);
    expect(estimateShown(item({ date: DAY, start: '09:00', end: '09:45', durationMin: 120 }))).toBeUndefined();
    expect(estimateText(item({ date: DAY, start: '09:00', end: '09:45', durationMin: 120 }))).toBe('');
  });
  it('knows none without either, and ignores a stored value out of range', () => {
    expect(durationOf(item())).toBeUndefined();
    expect(durationOf(item({ durationMin: 2 }))).toBeUndefined();
    expect(durationOf(item({ durationMin: 30.5 }))).toBeUndefined();
  });
  it('drags an item into the grid with its duration, else the default, at least 15 min', () => {
    expect(dragDuration(item({ durationMin: 90 }), DEFAULT)).toBe(90);
    expect(dragDuration(item({ date: DAY, start: '10:00', end: '10:45', durationMin: 90 }), DEFAULT)).toBe(45);
    expect(dragDuration(item(), DEFAULT)).toBe(60);
    expect(dragDuration(item({ durationMin: 5 }), DEFAULT)).toBe(15);
  });
});

describe('the words of a duration (requirements 1 and 5)', () => {
  it('shows the estimate with a tilde: „~45 min“, „~1 h“, „~1 h 30“', () => {
    expect(estimateLabel(45)).toBe('~45 min');
    expect(estimateLabel(60)).toBe('~1 h');
    expect(estimateLabel(90)).toBe('~1 h 30');
    expect(estimateLabel(125)).toBe('~2 h 05');
    expect(estimateText(item({ durationMin: 60 }))).toBe('~1 h');
  });
  it('says the estimate in words for assistive technology', () => {
    expect(estimateSpoken(item({ durationMin: 90 }))).toBe(', Dauer etwa 1 h 30');
    expect(estimateSpoken(item())).toBe('');
  });
  it('writes amounts as the axis of the time ranges does', () => {
    expect([durationAmount(0), durationAmount(45), durationAmount(240), durationAmount(150)]).toEqual(['0 min', '45 min', '4 h', '2 h 30']);
  });
  it('offers the choices of KD7-E2', () => {
    expect(DURATION_CHOICES).toEqual([15, 30, 45, 60, 90, 120]);
  });
});

describe('parseDuration – what a typed duration means (KD7-E2, at least 10 inputs)', () => {
  const cases: [string, number][] = [
    ['90', 90],
    ['90 min', 90],
    ['45min', 45],
    ['1:30', 90],
    ['0:45', 45],
    ['1 h 30', 90],
    ['1h30', 90],
    ['2 h', 120],
    ['2h', 120],
    ['1,5 h', 90],
    ['1.5h', 90],
    ['1,25 Std', 75],
    ['3 Stunden', 180],
    ['  1 H 15 MIN ', 75],
  ];
  for (const [text, minutes] of cases) {
    it(`reads „${text}“ as ${minutes} min`, () => {
      expect(parseDuration(text)).toEqual({ minutes });
    });
  }
  it('reads an empty field as „no duration“', () => {
    expect(parseDuration('  ')).toEqual({ empty: true });
  });
  it('names what it cannot read and what lies outside 5 min to 23 h 59 – nothing is bent', () => {
    for (const text of ['abc', '1:75', '1 h 75', '1,5', '-30', '1:30:00']) expect(parseDuration(text)).toHaveProperty('error');
    for (const text of ['3', '24 h', '1440']) expect(parseDuration(text)).toHaveProperty('error');
  });
});

describe('durationPlan – one change per choice (requirement 4)', () => {
  it('sets, changes and clears the estimate of an item without a clock time', () => {
    expect(durationPlan(item(), 45)).toEqual({ label: 'Dauer gesetzt', patch: { durationMin: 45 } });
    expect(durationPlan(item({ durationMin: 45 }), 90)).toEqual({ label: 'Dauer gesetzt', patch: { durationMin: 90 } });
    expect(durationPlan(item({ durationMin: 45 }), undefined)).toEqual({ label: 'Dauer entfernt', patch: { durationMin: undefined } });
  });
  it('changes nothing where nothing changes', () => {
    expect(durationPlan(item({ durationMin: 45 }), 45)).toBeUndefined();
    expect(durationPlan(item(), undefined)).toBeUndefined();
    expect(durationPlan(item(), 2)).toBeUndefined();
  });
  it('moves the end of a clock time, never past 23:59, and never clears it', () => {
    const timed = item({ date: DAY, start: '14:00', end: '15:00' });
    expect(durationPlan(timed, 90)).toEqual({ label: 'Dauer geändert', patch: { end: '15:30' } });
    expect(durationPlan(timed, 60)).toBeUndefined();
    expect(durationPlan(timed, undefined)).toBeUndefined();
    expect(durationPlan(item({ date: DAY, start: '23:00', end: '23:30' }), 120)).toBeUndefined();
    expect(durationFits(item({ date: DAY, start: '23:00', end: '23:30' }), 45)).toBe(true);
    expect(durationFits(item({ date: DAY, start: '23:00', end: '23:30' }), 60)).toBe(false);
  });
  it('R13-KD7-B2: below 15 min a clock time changes nothing and the field names why – never lifted to 15 (Plan §5.2)', () => {
    const timed = item({ date: DAY, start: '14:00', end: '15:00' });
    for (const m of [5, 10, 14]) {
      expect(durationPlan(timed, m), `${m} min`).toBeUndefined();
      expect(durationFits(timed, m)).toBe(false);
      expect(durationProblem(timed, m)).toBe('Ein Termin dauert mindestens 15 Minuten.');
    }
    expect(durationPlan(timed, 15)).toEqual({ label: 'Dauer geändert', patch: { end: '14:15' } });
    expect(durationProblem(timed, 15)).toBeUndefined();
    expect(durationProblem(item({ date: DAY, start: '23:00', end: '23:30' }), 60)).toBe('Ein Termin endet spätestens um 23:59.');
    // without a clock time an estimate of 5 to 14 min is fine (ITEM_DURATION)
    expect(durationProblem(item(), 10)).toBeUndefined();
    expect(durationPlan(item(), 10)).toEqual({ label: 'Dauer gesetzt', patch: { durationMin: 10 } });
  });
  it('writes only values the item may carry', () => {
    const after = applyPatch(item(), durationPlan(item(), 75)!.patch);
    expect(validateItem(after, { columns: [{ id: 'uni' }], timeRanges: [] })).toEqual([]);
  });
});

// ── KV-10 rows 3 to 5: the duration survives every change of stage ──

type Stage = 'tray' | 'allDay' | 'range' | 'time';
const STAGES: Stage[] = ['tray', 'allDay', 'range', 'time'];
const PRECISION: Record<Stage, number> = { tray: 0, allDay: 1, range: 2, time: 3 };

/** The item at a stage with a duration of 45 min (as the calendar's drop leaves it there). */
function at(stage: Stage): Item {
  if (stage === 'tray') return item({ durationMin: 45 });
  if (stage === 'allDay') return item({ date: DAY, durationMin: 45 });
  if (stage === 'range') return item({ date: DAY, timeRangeId: 'tr-n', durationMin: 45 });
  return item({ date: DAY, start: '14:00', end: '14:45' });
}

/** The calendar's drop onto a stage (Calendar.onDrop: unplace, placeOnAllDayRow, placeInTimeRange, placeAtTime with dragDuration). */
function drop(it: Item, stage: Stage): Item {
  if (stage === 'tray') return applyPatch(it, unplace(it));
  if (stage === 'allDay') return applyPatch(it, placeOnAllDayRow(it, OTHER, false));
  if (stage === 'range') return applyPatch(it, placeInTimeRange(it, OTHER, 'tr-a'));
  return applyPatch(it, placeAtTime(it, OTHER, 9 * 60, dragDuration(it, DEFAULT)));
}

describe('KV-10: all 12 changes between Ablage, Ganztägig, Bereich and Uhrzeit keep the duration (requirement 2)', () => {
  for (const from of STAGES) {
    for (const to of STAGES) {
      if (from === to) continue;
      it(`${from} → ${to}: 45 min before and after`, () => {
        const before = at(from);
        const after = drop(before, to);
        expect(precisionOf(after)).toBe(PRECISION[to]);
        expect(durationOf(before)).toBe(45);
        expect(durationOf(after)).toBe(45);
        expect(validateItem(after, { columns: [{ id: 'uni' }], timeRanges: [{ id: 'tr-n' }, { id: 'tr-a' }] })).toEqual([]);
      });
    }
  }
  it('a timed item of 90 min into the grid and back: Ganztägig and back to the grid → 90 min', () => {
    const timed = item({ date: DAY, start: '10:00', end: '11:30' });
    const allDay = drop(timed, 'allDay');
    expect(allDay.durationMin).toBe(90);
    const back = drop(allDay, 'time');
    expect([back.start, back.end]).toEqual(['09:00', '10:30']);
  });
  it('row 4: an item with a duration takes it into the grid instead of the default', () => {
    const it90 = drop(item({ date: DAY, timeRangeId: 'tr-n', durationMin: 90 }), 'time');
    expect([it90.start, it90.end]).toEqual(['09:00', '10:30']);
    const plain = drop(item({ date: DAY, timeRangeId: 'tr-n' }), 'time');
    expect([plain.start, plain.end]).toEqual(['09:00', '10:00']);
  });
  it('row 5: Umschalt on a range (the range only) keeps the clock time’s duration', () => {
    const timed = item({ date: DAY, start: '14:00', end: '16:00' });
    expect(applyPatch(timed, placeInTimeRange(timed, DAY, 'tr-n'))).toMatchObject({ timeRangeId: 'tr-n', durationMin: 120 });
    expect(applyPatch(timed, placeInTimeRange(timed, DAY, 'tr-n')).start).toBeUndefined();
  });
  it('the menu’s, the card’s and the details’ moves keep it too (day removed, „Ganztägig“, a range)', () => {
    const timed = item({ date: DAY, start: '14:00', end: '14:30' });
    expect(moveItemTo(timed, { kind: 'day', weekday: null })!.patch).toMatchObject({ durationMin: 30 });
    expect(allDayPlan(timed)!.patch).toMatchObject({ durationMin: 30 });
    expect(moveItemTo(timed, { kind: 'timeRange', timeRangeId: 'tr-n' })!.patch).toMatchObject({ durationMin: 30 });
  });
  it('a move without a clock time leaves the estimate alone (no field in the patch)', () => {
    const est = item({ date: DAY, timeRangeId: 'tr-n', durationMin: 45 });
    expect('durationMin' in placeAllDay(est, DAY)).toBe(false);
    expect('durationMin' in unplace(est)).toBe(false);
    expect('durationMin' in placeInTimeRange(est, OTHER, 'tr-a')).toBe(false);
    expect(keptDuration(est)).toEqual({});
  });
  it('the board: a timed card dropped below a column’s day compartments keeps its duration (slotDropPatch)', () => {
    const col = { id: 'uni', name: 'Uni', colorKey: 'blue', order: 0, slotMode: 'weekdays', slots: [{ id: 's-mi', label: 'Mi', weekday: 3 }] } as Column;
    const timed = item({ date: DAY, start: '14:00', end: '15:00', slotId: 's-mi' });
    const patch = slotDropPatch(timed, col, null);
    expect(patch).toMatchObject({ date: undefined, start: undefined, durationMin: 60 });
  });
});

describe('requirement 7: the ICS export stays as it was – an estimate is never written', () => {
  it('the same file with and without estimates (tray, all-day, range, beside a clock time)', () => {
    const columns = [{ id: 'uni', name: 'Uni', colorKey: 'blue', order: 0 }] as Column[];
    const ranges = [{ id: 'tr-n', name: 'Nachmittag', from: '13:00', to: '17:00', order: 0 }];
    const plain = [item({ id: 'a' }), item({ id: 'b', date: DAY }), item({ id: 'c', date: DAY, timeRangeId: 'tr-n' }), item({ id: 'd', date: DAY, start: '09:00', end: '10:00' })];
    const withEstimates = plain.map((it, i) => ({ ...it, durationMin: 30 + 15 * i }));
    const a = buildIcs(plain, columns, ranges, { now: T }).ics;
    const b = buildIcs(withEstimates, columns, ranges, { now: T }).ics;
    expect(b).toBe(a);
    expect(b).not.toMatch(/DURATION/);
  });
});

describe('the meta line counts the estimate (requirement 5: one height source)', () => {
  it('an undated card with an estimate has the line, and keeps it wherever it lands', () => {
    const facts = { dated: false, docs: false, routine: false, label: false, note: false };
    expect(hasMetaLine(facts)).toBe(false);
    expect(hasMetaLine({ ...facts, duration: true })).toBe(true);
    expect(keepsMetaLine({ docs: false, routine: false, note: false, duration: true })).toBe(true);
  });
});

describe('„~1 h“ in a compact calendar block costs no line (KD7-E1)', () => {
  const C: CompactBlockMetrics = {
    borderLeft: 3,
    borderRight: 1,
    padX: 8,
    padXNarrow: 5,
    narrowBelow: 84,
    checkboxReserve: 18,
    checkboxMinWidth: 51,
    clipReserve: 16,
    oneLineH: 26,
    titleLine: 16,
    timeLine: 16,
    maxLines: 6,
    minWrapWidth: 60,
  };
  it('takes its room from the title’s width', () => {
    const plain = compactTextWidth({ width: 200, clip: false }, C);
    expect(compactTextWidth({ width: 200, clip: false, duration: 33 }, C)).toBe(plain - 33);
  });
  it('stands only in a wide block whose title keeps its lines and is never cut', () => {
    expect(durationSignFits({ width: 200, textWidth: 110, lines: 1, linesWithout: 1 }, C)).toBe(true);
    expect(durationSignFits({ width: 200, textWidth: 110, lines: 3, linesWithout: 3 }, C)).toBe(true);
    expect(durationSignFits({ width: 200, textWidth: 110, lines: 2, linesWithout: 1 }, C)).toBe(false);
    // a narrow block (beside another): the title needs the room
    expect(durationSignFits({ width: 80, textWidth: 70, lines: 1, linesWithout: 1 }, C)).toBe(false);
    // below 60 px a title does not wrap: the sign only where the title stands whole in its one line
    expect(durationSignFits({ width: 120, textWidth: 50, lines: 1, linesWithout: 1 }, C)).toBe(true);
    expect(durationSignFits({ width: 120, textWidth: 50, lines: 2, linesWithout: 2 }, C)).toBe(false);
    expect(durationSignFits({ width: 120, textWidth: 0, lines: 1, linesWithout: 1 }, C)).toBe(false);
  });
});
