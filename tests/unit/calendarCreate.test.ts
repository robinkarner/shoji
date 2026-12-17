// r13-kd4 (Auftrag runde13-los-m Paket KD4, requirements 1 and 3): what a new calendar item starts as – kind by place (KD-E5 A),
// column (the last chosen where one sees it, else the first visible; KD4-E2 – r14-al2: the tray's filter no longer counts, N214-16),
// compartment by the column's own rule (KD4-E4),
// title by kind (KD4-E1) – and the time of „+ Termin“ (the next full hour; from 23:00 23:00–23:59, the duration cut).

import { describe, expect, it } from 'vitest';

import { CREATE_KINDS, createColumnId, createDay, createDefaults, type CreateDefaultsInput, createKindAt, createPlaceText, createRingSpeech, createRingText, createRingWords, NEW_ENTRY_TEXT, plusEventSpan } from '../../src/core/domain/calendarCreate';
import { hhmmOf, minutesOf } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import { daySlot, effectiveSlotId, plainSlot, todaySlot } from '../../src/core/domain/slots';
import type { Column, Item, TimeRange } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';
import { sectionMembers } from '../../src/core/layout/rangeSections';
import { layoutTimeRanges } from '../../src/core/layout/timeRangeLayout';

const col = (id: string, over: Partial<Column> = {}): Column => ({ id, name: id, colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1, ...over });
const work = col('arbeit');
const health = col('gesundheit', { order: 1 });
// „Wochentage“ Mo–Fr
const weekdays = col('woche', { order: 2, slotMode: 'weekdays', slots: [daySlot('mo', 1), daySlot('di', 2), daySlot('mi', 3), daySlot('do', 4), daySlot('fr', 5)] });
// a project (stages)
const project = col('projekt', { order: 3, slotMode: 'stages', slots: [plainSlot('plan', 'Plan'), plainSlot('tun', 'Tun'), plainSlot('fertig', 'Fertig')] });
// „Eigene“ compartments
const own = col('eigen', { order: 4, slots: [plainSlot('x', 'X')] });
const columns = [work, health, weekdays, project, own];
const ids = columns.map((c) => c.id);

// Tue 13 Oct 2026 (KW 42)
const DATE = '2026-10-13';
const base = (over: Partial<CreateDefaultsInput>): CreateDefaultsInput => ({
  spot: { kind: 'time', date: DATE, minute: 14 * 60 + 40 },
  columns,
  columnIds: ids,
  firstId: 'arbeit',
  snapMinutes: 15,
  defaultDurationMin: 60,
  ...over,
});

const asItem = (fields: ReturnType<typeof createDefaults>): Item => ({ id: 'n', sortKey: 'a0', createdAt: 1, updatedAt: 1, ...fields! });

describe('createKindAt – kind by place (KD-E5 A, KV-15)', () => {
  it('a clock time (grid, span) is an appointment; range, all-day and tray a task', () => {
    expect(createKindAt({ kind: 'time', date: DATE, minute: 600 })).toBe('event');
    expect(createKindAt({ kind: 'span', date: DATE, startMin: 600, endMin: 660 })).toBe('event');
    expect(createKindAt({ kind: 'range', date: DATE, timeRangeId: 'r' })).toBe('task');
    expect(createKindAt({ kind: 'allDay', date: DATE })).toBe('task');
    expect(createKindAt({ kind: 'tray', week: '2026-W42' })).toBe('task');
  });
  // R14-AL2-L1 (N313, V1059; L-78: before, the kind that fits the place came first)
  it('r14-al2 (E51): a chosen place offers both kinds, „Aufgabe“ left at every place', () => {
    expect(CREATE_KINDS).toEqual(['task', 'event']);
    // the kind without a choice is still the place's
    expect(createKindAt({ kind: 'time', date: DATE, minute: 600 })).toBe('event');
  });
  it('r14-al2 (E51): the kind a press names wins over the place’s – „Aufgabe“ at 14:00, „Termin“ in a range', () => {
    const task = createDefaults(base({ spot: { kind: 'time', date: DATE, minute: 14 * 60 }, kind: 'task' }))!;
    expect(task).toMatchObject({ title: 'Neue Aufgabe', start: '14:00', end: '15:00', date: DATE });
    expect(task.kind).toBeUndefined();
    const event = createDefaults(base({ spot: { kind: 'range', date: DATE, timeRangeId: 'nm' }, kind: 'event' }))!;
    expect(event).toMatchObject({ title: 'Neuer Termin', kind: 'event', timeRangeId: 'nm', date: DATE });
  });
});

describe('createDefaults – the six places of the acceptance', () => {
  it('grid, span and „+ Termin“ give „Neuer Termin“ with kind event; range, all-day, tray „Neue Aufgabe“ without kind', () => {
    const event = (spot: CreateDefaultsInput['spot']) => createDefaults(base({ spot }))!;
    const grid = event({ kind: 'time', date: DATE, minute: 14 * 60 + 40 });
    expect(grid).toMatchObject({ title: 'Neuer Termin', kind: 'event', date: DATE, week: '2026-W42', start: '14:30', end: '15:30' });
    const span = event({ kind: 'span', date: DATE, startMin: 14 * 60 + 30, endMin: 15 * 60 + 15 });
    expect(span).toMatchObject({ title: 'Neuer Termin', kind: 'event', start: '14:30', end: '15:15' });
    const { startMin, endMin } = plusEventSpan(10 * 60 + 20, 60);
    expect(event({ kind: 'span', date: DATE, startMin, endMin })).toMatchObject({ kind: 'event', start: '11:00', end: '12:00' });
    const range = event({ kind: 'range', date: DATE, timeRangeId: 'nachmittag' });
    expect(range).toMatchObject({ title: 'Neue Aufgabe', timeRangeId: 'nachmittag', date: DATE });
    expect(range.kind).toBeUndefined();
    const allDay = event({ kind: 'allDay', date: DATE });
    expect(allDay).toMatchObject({ title: 'Neue Aufgabe', date: DATE });
    expect(allDay.kind).toBeUndefined();
    expect(allDay.start).toBeUndefined();
    const tray = event({ kind: 'tray', week: '2026-W42' });
    expect(tray).toEqual({ title: 'Neue Aufgabe', columnId: 'arbeit', week: '2026-W42' });
  });

  it('category empty; every result is a valid item (I1–I8)', () => {
    const ranges: TimeRange[] = [{ id: 'nachmittag', name: 'Nachmittag', from: '13:00', to: '17:00', order: 0, createdAt: 1, updatedAt: 1 } as TimeRange];
    for (const spot of [
      { kind: 'time', date: DATE, minute: 23 * 60 + 50 },
      { kind: 'span', date: DATE, startMin: 23 * 60, endMin: 23 * 60 + 59 },
      { kind: 'range', date: DATE, timeRangeId: 'nachmittag' },
      { kind: 'allDay', date: DATE },
      { kind: 'tray', week: '2026-W42' },
    ] as const) {
      const it = asItem(createDefaults(base({ spot })));
      expect(it.labelId).toBeUndefined();
      expect(validateItem(it, { columns, timeRanges: ranges, cellItems: [] })).toEqual([]);
    }
  });
});

// r14-al2 (E51; L-78 with N214-16): until then
// and – the tray's filter is no input any more
describe('createColumnId – the column (KD4-E2 without the tray’s filter, E51)', () => {
  it('the column chosen last where one sees it', () => {
    expect(createColumnId({ lastColumnId: 'woche', columnIds: ids, firstId: 'arbeit' })).toBe('woche');
  });
  it('without one the first visible column', () => {
    expect(createColumnId({ columnIds: ids, firstId: 'arbeit' })).toBe('arbeit');
    expect(createColumnId({ columnIds: ids, firstId: undefined })).toBe('arbeit');
  });
  it('a fixed column (a tray group, the place’s chip) wins; a column the calendar does not show never comes', () => {
    expect(createColumnId({ lastColumnId: 'woche', columnIds: ids, firstId: 'arbeit', fixedColumnId: 'projekt' })).toBe('projekt');
    expect(createColumnId({ lastColumnId: 'auch-weg', columnIds: ids, firstId: 'arbeit', fixedColumnId: 'weg' })).toBe('arbeit');
    expect(createColumnId({ columnIds: [], firstId: undefined })).toBeUndefined();
    expect(createDefaults(base({ columnIds: [], firstId: undefined }))).toBeUndefined();
  });
});

describe('createDefaults – compartment by the column’s rule (KD4-E4)', () => {
  it('„Wochentage“: the compartment is the date’s weekday (Tue → Di), nothing extra stored', () => {
    const fields = createDefaults(base({ fixedColumnId: 'woche' }))!;
    expect(fields.slotId).toBeUndefined();
    expect(effectiveSlotId(asItem(fields), weekdays)).toBe('di');
    // the tray (no day): „Allgemein“ as the board's „+ Aufgabe“
    expect(effectiveSlotId(asItem(createDefaults(base({ fixedColumnId: 'woche', spot: { kind: 'tray', week: '2026-W42' } }))), weekdays)).toBeUndefined();
  });
  it('a project starts in its first stage, „Eigene“ in „Allgemein“', () => {
    expect(effectiveSlotId(asItem(createDefaults(base({ fixedColumnId: 'projekt' }))), project)).toBe('plan');
    expect(effectiveSlotId(asItem(createDefaults(base({ fixedColumnId: 'eigen' }))), own)).toBeUndefined();
  });
  it('moved on to another day the compartment follows the date (it was never stored)', () => {
    const it = asItem(createDefaults(base({ fixedColumnId: 'woche' })));
    expect(effectiveSlotId(applyPatch(it, { date: '2026-10-15' }), weekdays)).toBe('do');
  });
  it('„Heute“ (r13-g18, R13-G18-B2): with today a Wednesday and without today, all-day on Monday and Wednesday – never a slotId, the date is the spot’s', () => {
    // KW 45: Mo 2026-11-02, Mi 2026-11-04
    const MO = '2026-11-02';
    const MI = '2026-11-04';
    const heute = (today?: string): Column => ({ ...col('heute', { order: 5, slotMode: 'today', slots: [todaySlot('s-heute')] }), ...(today === undefined ? {} : { today }) });
    for (const column of [heute(MI), heute()]) {
      for (const date of [MO, MI]) {
        const fields = createDefaults(base({ columns: [...columns, column], columnIds: [...ids, 'heute'], fixedColumnId: 'heute', spot: { kind: 'allDay', date } }))!;
        expect(Object.keys(fields), `${date}${'today' in column ? ' today Mi' : ''}`).not.toContain('slotId');
        expect(fields).toMatchObject({ columnId: 'heute', date, week: '2026-W45' });
      }
    }
    // the date alone says where it stands: Wednesday in „Heute“, the open Monday task „seit Mo“ as well (G18-E1)
    const at = (date: string) => asItem(createDefaults(base({ columns: [...columns, heute(MI)], columnIds: [...ids, 'heute'], fixedColumnId: 'heute', spot: { kind: 'allDay', date } })));
    expect(effectiveSlotId(at(MI), heute(MI))).toBe('s-heute');
    expect(effectiveSlotId(at(MO), heute(MI))).toBe('s-heute');
  });
});

describe('plusEventSpan – „+ Termin“ (KV-02)', () => {
  it('the next full hour with the default duration (10:20 → 11:00–12:00; 10:00 → 11:00)', () => {
    const t = (now: string, dur = 60) => {
      const s = plusEventSpan(minutesOf(now), dur);
      return `${hhmmOf(s.startMin)}–${hhmmOf(s.endMin)}`;
    };
    expect(t('10:20')).toBe('11:00–12:00');
    expect(t('10:00')).toBe('11:00–12:00');
    expect(t('00:00', 90)).toBe('01:00–02:30');
  });
  it('from 23:00 on 23:00–23:59: the duration is cut, the start never moves earlier, never past midnight', () => {
    const t = (now: string, dur = 60) => {
      const s = plusEventSpan(minutesOf(now), dur);
      return `${hhmmOf(s.startMin)}–${hhmmOf(s.endMin)}`;
    };
    expect(t('23:30')).toBe('23:00–23:59');
    expect(t('23:00')).toBe('23:00–23:59');
    expect(t('22:10')).toBe('23:00–23:59');
    expect(t('22:10', 15)).toBe('23:00–23:15');
    expect(t('23:59', 120)).toBe('23:00–23:59');
    // at least 15 min
    expect(t('09:10', 5)).toBe('10:00–10:15');
  });
  it('with ranges the appointment keeps its time and stands in the section of that hour, in a gap or outside in the nearest', () => {
    const ranges = [
      { id: 'vm', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
      { id: 'nm', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 },
    ] as TimeRange[];
    const sections = layoutTimeRanges(ranges, 600).sections;
    const at = (now: string) => {
      const { startMin, endMin } = plusEventSpan(minutesOf(now), 60);
      const it = asItem(createDefaults(base({ spot: { kind: 'span', date: DATE, startMin, endMin } })));
      expect(it.timeRangeId).toBeUndefined();
      return sectionMembers([it], sections).findIndex((list) => list.length > 0);
    };
    expect(at('09:10')).toBe(0); // 10:00 in Vormittag
    expect(at('14:20')).toBe(1); // 15:00 in Nachmittag
    expect(at('11:30')).toBe(0); // 12:00 in the gap: nearer to Vormittag's end
    expect(at('21:30')).toBe(1); // 22:00 after every range: the last
  });
});

describe('createDay – the day of „+ Termin“ and N', () => {
  it('the chosen item’s day, else today when shown, else the page’s first day', () => {
    const page = ['2026-10-12', '2026-10-13', '2026-10-14'];
    expect(createDay('2026-10-14', page, '2026-10-13')).toBe('2026-10-14');
    expect(createDay(undefined, page, '2026-10-13')).toBe('2026-10-13');
    expect(createDay(undefined, page, '2026-10-20')).toBe('2026-10-12');
  });
});

// r14-al2 (E51 „Ort als Text: „Nachmittag“ bzw. „14:00““; L-78): until then the touch preview's „+ Termin 14:00“, „+ Aufgabe ·
// Nachmittag“ (createPreviewText, KV-19) – the ghost names the place alone and offers both kinds
describe('createPlaceText – the chosen place in words (E51)', () => {
  it('„14:00“ at the snapped start, „Nachmittag“ in a range, „Ganztägig“', () => {
    expect(createPlaceText({ kind: 'time', date: DATE, minute: 14 * 60 + 10 }, 15, 60)).toBe('14:00');
    expect(createPlaceText({ kind: 'range', date: DATE, timeRangeId: 'nm' }, 15, 60, 'Nachmittag')).toBe('Nachmittag');
    expect(createPlaceText({ kind: 'allDay', date: DATE }, 15, 60)).toBe('Ganztägig');
  });
});

// r14-gl3 part A (G-E3; N369, an exception of E31): the ring says „Neuer Eintrag“, in the hour grid with the snapped start
// small behind it; the place is no longer written in it (the bar's name keeps it, „Neu: Abend“), the assistive name says all three
describe('createRingText – the words in the ring (r14-gl3, G-E3)', () => {
  it('„Neuer Eintrag“ in a range and in the all-day row, without the place', () => {
    expect(NEW_ENTRY_TEXT).toBe('Neuer Eintrag');
    expect(createRingText({ kind: 'range', date: DATE, timeRangeId: 'nm' }, 'Nachmittag')).toEqual({ text: 'Neuer Eintrag', time: undefined });
    expect(createRingText({ kind: 'allDay', date: DATE }, 'Ganztägig')).toEqual({ text: 'Neuer Eintrag', time: undefined });
  });

  it('in the hour grid the snapped start behind it („Neuer Eintrag · 13:45“)', () => {
    const spot = { kind: 'time' as const, date: DATE, minute: 13 * 60 + 50 };
    const place = createPlaceText(spot, 15, 60);
    expect(place).toBe('13:45');
    expect(createRingText(spot, place)).toEqual({ text: 'Neuer Eintrag', time: '13:45' });
    expect(createRingWords(createRingText(spot, place))).toBe('Neuer Eintrag · 13:45');
    expect(createRingWords(createRingText({ kind: 'allDay', date: DATE }, 'Ganztägig'))).toBe('Neuer Eintrag');
  });

  it('the assistive name: „Neuer Eintrag“, the place, the weekday', () => {
    expect(createRingSpeech('Abend', DATE)).toBe('Neuer Eintrag, Abend, Dienstag');
    expect(createRingSpeech('13:45', '2026-10-18')).toBe('Neuer Eintrag, 13:45, Sonntag');
    expect(createRingSpeech('Ganztägig', '2026-10-12')).toBe('Neuer Eintrag, Ganztägig, Montag');
  });
});
