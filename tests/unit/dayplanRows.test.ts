// r14-tp3 (Auftrag runde14-1.1-tagesplan Paket TP3, Abnahme (a); TP-E13): what the day plan's timeline keeps of its rows – the capsule's
// height, the rows that keep their objects (a check renders its row, a tick only the now line and the running block), and which parts
// of the meta line the day plan's card shows („Kein Text doppelt“: no day, no time, no range; „seit Di“ stays; the spoken name keeps all).

import { describe, expect, it } from 'vitest';

import {
  CAPSULE_INSET_PX,
  CAPSULE_MAX_PX,
  CAPSULE_MIN_PX,
  CAPSULE_MIN_PX_PHONE,
  capsuleHeight,
  END_LINE_PX,
  gapHeight,
  GAP_MAX_PX,
  GAP_MIN_PX,
  keysOf,
  NOW_LINE_PX,
  PAST_GAP_PX,
  runLabels,
  sameRow,
  shareEntries,
  shareRows,
  START_LINE_PX,
  timelineWidth,
  TIMELINE_MAX_PX,
  timeTop,
} from '../../src/core/dayplan/dayRows';
import { type DayRow, timelineRows } from '../../src/core/dayplan/timeline';
import { dayPlanMetaParts, metaLabel, metaParts, metaPartsText } from '../../src/core/domain/placement';
import type { Item } from '../../src/core/domain/types';
import { clockAt, item, min, partsOf, RANGES, TUE, WED } from './dayplanFixture';

describe('capsuleHeight (TP-E13: 1 px a minute, at least 60, the phone 58, at most 140)', () => {
  it('follows the minutes between the limits', () => {
    expect(capsuleHeight(min('09:00'), min('10:30'), false)).toBe(90);
    expect(capsuleHeight(min('09:00'), min('10:30'), true)).toBe(90);
  });
  it('a short element keeps the least height, the phone’s a little lower', () => {
    expect(capsuleHeight(min('09:00'), min('09:15'), false)).toBe(CAPSULE_MIN_PX);
    expect(capsuleHeight(min('09:00'), min('09:15'), true)).toBe(CAPSULE_MIN_PX_PHONE);
    expect(CAPSULE_MIN_PX).toBe(60);
    expect(CAPSULE_MIN_PX_PHONE).toBe(58);
  });
  it('a long element stops at 140 px; an end before the start counts as none', () => {
    expect(capsuleHeight(min('08:00'), min('12:00'), false)).toBe(CAPSULE_MAX_PX);
    expect(CAPSULE_MAX_PX).toBe(140);
    expect(capsuleHeight(min('10:00'), min('09:00'), false)).toBe(CAPSULE_MIN_PX);
  });
});

// Nachbesserung r14-tp3 (R14-TP3-G2, B4): a past free span has no text (TP1 gapText) – only the rail's step, no empty band
describe('gapHeight: free time 0.3 px a minute between 34 and 64, a past span only the rail’s step', () => {
  it('follows the minutes between the limits; a past span is 20 px however long', () => {
    expect(gapHeight(0, 60, false)).toBe(GAP_MIN_PX);
    expect(gapHeight(0, 150, false)).toBe(45);
    expect(gapHeight(0, 240, false)).toBe(GAP_MAX_PX);
    expect(gapHeight(0, 240, true)).toBe(PAST_GAP_PX);
    expect(gapHeight(0, 15, true)).toBe(PAST_GAP_PX);
    expect(PAST_GAP_PX).toBeLessThanOrEqual(20);
  });
});

// R14-TP3-G4: the timeline beside the week's pool (TP5) only where it keeps 700 px, else as wide as the head (as at 820)
describe('timelineWidth: beside the pool where both fit, else the whole width', () => {
  it('1440 and 1180 (content 1124): beside, at most 800', () => {
    expect(timelineWidth(1124)).toBe(796);
    expect(timelineWidth(1400)).toBe(TIMELINE_MAX_PX);
  });
  it('1024 (content 968), the details open at 1440, the iPad upright: the whole width', () => {
    expect(timelineWidth(968)).toBe(968);
    expect(timelineWidth(1000)).toBe(1000);
    expect(timelineWidth(764)).toBe(764);
    expect(timelineWidth(358)).toBe(358);
  });
});

// R14-TP3-G1, G3: the start time on the card's title line; a running row's now time at the line, start and end giving way
describe('timeTop and runLabels: the times of a row with a clock time', () => {
  it('the start time on the title’s line: the card’s inset and its padding', () => {
    expect(timeTop(6)).toBe(CAPSULE_INSET_PX + 6);
    expect(timeTop(12)).toBe(CAPSULE_INSET_PX + 12);
  });
  it('the now time’s middle on the capsule’s share; in the middle of a long block start and end stand beside it', () => {
    const r = runLabels(0.5, 120, timeTop(6));
    expect(r.nowTop + NOW_LINE_PX / 2).toBe(60);
    expect(r).toMatchObject({ start: true, end: true });
  });
  it('at the start the now time takes the start’s place, at the end the end’s; a short block keeps one of them', () => {
    expect(runLabels(0, 120, timeTop(6))).toMatchObject({ start: false, end: true });
    expect(runLabels(1, 120, timeTop(6))).toMatchObject({ start: true, end: false });
    const short = runLabels(0.5, 60, timeTop(6));
    expect(short.start && short.end).toBe(false);
    // what stands never touches the now time
    for (const share of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      for (const h of [58, 60, 90, 140]) {
        const top = timeTop(6);
        const l = runLabels(share, h, top);
        if (l.start) expect(l.nowTop).toBeGreaterThanOrEqual(top + START_LINE_PX);
        if (l.end) expect(l.nowTop + NOW_LINE_PX).toBeLessThanOrEqual(h - CAPSULE_INSET_PX - END_LINE_PX);
      }
    }
  });
});

describe('shareRows: a row keeps its object while it shows the same', () => {
  const block = item({ date: WED, start: '09:00', end: '10:00' });
  const later = item({ date: WED, start: '14:00', end: '15:00', sortKey: 'a1' });
  const task = item({ date: WED, timeRangeId: 'pm', durationMin: 30, sortKey: 'a2' });
  const all = [block, later, task];

  it('the same day computed again: every row is the old object, the keys the same string', () => {
    const a = timelineRows(partsOf(all, WED, TUE), RANGES, clockAt(WED, TUE));
    const b = shareRows(a, timelineRows(partsOf(all, WED, TUE), RANGES, clockAt(WED, TUE)));
    expect(b.every((r, i) => r === a[i])).toBe(true);
    expect(keysOf(b)).toBe(keysOf(a));
  });

  it('a check (the item a new object): only its row is new – the range’s load and the free time stay', () => {
    const a = timelineRows(partsOf(all, WED, TUE), RANGES, clockAt(WED, TUE));
    const checked: Item = { ...later, doneAt: 5 };
    const b = shareRows(a, timelineRows(partsOf([block, checked, task], WED, TUE), RANGES, clockAt(WED, TUE)));
    const changed = b.filter((r, i) => r !== a[i]).map((r) => r.key);
    expect(changed).toEqual([`i-${later.id}`]);
  });

  it('a tick of the clock: only the now line moves – a running block alone renders while it runs', () => {
    // 11:00: no block runs, the now line lies in the free time 10:00–12:00
    const at11 = timelineRows(partsOf(all, WED, WED), RANGES, clockAt(WED, WED, '11:00'));
    const at1101 = shareRows(at11, timelineRows(partsOf(all, WED, WED), RANGES, clockAt(WED, WED, '11:01')));
    expect(at1101.filter((r, i) => r !== at11[i]).map((r) => r.kind)).toEqual(['gap']);
    // 09:30: the block runs and carries the now line
    const at930 = timelineRows(partsOf(all, WED, WED), RANGES, clockAt(WED, WED, '09:30'));
    const at931 = shareRows(at930, timelineRows(partsOf(all, WED, WED), RANGES, clockAt(WED, WED, '09:31')));
    expect(at931.filter((r, i) => r !== at930[i]).map((r) => r.key)).toEqual([`i-${block.id}`]);
    // … and its card does not: the moved row keeps the old entry (the card's memo compares it)
    const entryOf = (rows: readonly DayRow[]) => (rows.find((r) => r.key === `i-${block.id}`) as Extract<DayRow, { kind: 'item' }>).entry;
    expect(entryOf(at931)).toBe(entryOf(at930));
    // its end passes: past, still the old entry; a check makes a new one
    const at1001 = shareRows(at931, timelineRows(partsOf(all, WED, WED), RANGES, clockAt(WED, WED, '10:01')));
    expect(entryOf(at1001)).toBe(entryOf(at930));
    const done = shareRows(at1001, timelineRows(partsOf([{ ...block, doneAt: 5 }, later, task], WED, WED), RANGES, clockAt(WED, WED, '10:01')));
    expect(entryOf(done)).not.toBe(entryOf(at930));
  });

  it('sameRow tells a changed now apart; shareEntries keeps the list’s entries', () => {
    const [g] = timelineRows(partsOf([], WED, WED), RANGES, clockAt(WED, WED, '09:00')).filter((r) => r.kind === 'gap');
    expect(sameRow(g, { ...g })).toBe(true);
    expect(sameRow(g, { ...g, now: (g as { now?: number }).now === undefined ? 1 : undefined } as typeof g)).toBe(false);
    const loose = item({ date: WED });
    const a = partsOf([loose], WED, TUE).loose;
    const b = shareEntries(a, partsOf([loose], WED, TUE).loose);
    expect(b[0]).toBe(a[0]);
    expect(shareEntries(a, partsOf([{ ...loose, title: 'neu' }], WED, TUE).loose)[0]).not.toBe(a[0]);
  });
});

describe('dayPlanMetaParts: which parts of the meta line the day plan’s card shows (TP-E13 „Kein Text doppelt“)', () => {
  const ranged = item({ date: WED, timeRangeId: 'am' });
  const timed = item({ date: WED, start: '09:00', end: '10:30' });
  const plain = item({ date: WED });

  it('no day, no clock time, no range: the timeline and the head show them', () => {
    for (const it of [ranged, timed, plain]) expect(dayPlanMetaParts(it, RANGES, undefined, WED)).toBeUndefined();
    // the board's card shows them as before
    expect(metaPartsText(metaParts(timed, RANGES, false, undefined, false, WED)!)).toBe('heute · 09:00–10:30');
    expect(metaPartsText(metaParts(ranged, RANGES, false, undefined, false, TUE)!)).toBe('morgen · Vormittag');
  });

  it('„seit Di“ stays (an open task of an earlier day in „Heute ohne Uhrzeit“), with its start where it has one', () => {
    const since = item({ date: TUE });
    expect(metaPartsText(dayPlanMetaParts(since, RANGES, 2, WED)!)).toBe('seit Di');
    const sinceTimed = item({ date: TUE, start: '08:00', end: '09:00' });
    expect(metaPartsText(dayPlanMetaParts(sinceTimed, RANGES, 2, WED)!)).toBe('seit Di 08:00');
  });

  it('the spoken name keeps day and time (cardA11yLabel reads metaLabel)', () => {
    expect(metaLabel(timed, RANGES, false, undefined, true, WED)).toContain('09:00');
    expect(metaLabel(timed, RANGES, false, undefined, true, WED)).toMatch(/heute/i);
    expect(metaLabel(ranged, RANGES, false, undefined, true, WED)).toContain('Vormittag');
  });
});
