// r13-u6 (Auftrag runde13-oberflaeche U6, U-E10): task or appointment – the switch's patch clears the check in the same patch (one
// undo entry), the labels and the toast, checking never applies to an appointment, an appointment of a past day; the done filter
// leaves appointments standing; the calendar export writes appointments as busy; a compact calendar block of an appointment gives
// its title the checkbox's room; the sign's glyph.

import { describe, expect, it } from 'vitest';

import { buildIcs } from '../../src/core/calendar/ics';
import { doneInWeeks, hiddenAsDone } from '../../src/core/domain/doneFilter';
import { canCheck, EVENT_NOT_DONE_TOAST, freshTitle, freshTitleUntouched, isEvent, isPastEvent, kindChangeLabel, kindOf, kindPatch, kindToggleLabel, otherKind, storedKind } from '../../src/core/domain/itemKind';
import { applyPatch, beforeOf } from '../../src/core/domain/moveRules';
import type { Column, Item, TimeRange } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';
import { CARD_CHECKBOX_SIZE, EVENT_MARK_STROKE, eventGlyphSize, SMALL_CHECKBOX_SIZE } from '../../src/core/layout/cardCheckbox';
import { type CompactBlockMetrics, compactTextWidth } from '../../src/core/layout/compactBlock';

const base: Item = { id: 'a', title: 'Zahnarzt', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: 1, updatedAt: 1 };
const item = (over: Partial<Item> = {}): Item => ({ ...base, ...over });

// r13-g11 (G11-E5): the title says what was created
describe('freshTitle', () => {
  it('„Neue Aufgabe“ for a task, „Neuer Termin“ for an appointment', () => {
    expect(freshTitle('task')).toBe('Neue Aufgabe');
    expect(freshTitle('event')).toBe('Neuer Termin');
  });
});

describe('kindPatch – one patch for kind and check (U-E10: „Umschalten löscht doneAt im selben Rückgängig-Eintrag“)', () => {
  it('a done task becomes an appointment without its check; undo (the before of the same patch) brings both back', () => {
    const done = item({ doneAt: 1_760_000_000_000 });
    const patch = kindPatch(done, 'event');
    expect(patch).toEqual({ kind: 'event', doneAt: undefined });
    const after = applyPatch(done, patch);
    expect(after.kind).toBe('event');
    expect('doneAt' in after).toBe(false);
    expect(validateItem(after, { columns: [{ id: 'c1' }], timeRanges: [] })).toEqual([]);
    const before = beforeOf(done, patch);
    expect(before).toEqual({ kind: undefined, doneAt: 1_760_000_000_000 });
    expect(applyPatch(after, before)).toEqual(done);
  });

  it('an open task becomes an appointment by the kind alone; an appointment a task by removing the kind (absent = task)', () => {
    expect(kindPatch(item(), 'event')).toEqual({ kind: 'event' });
    const event = item({ kind: 'event' });
    expect(kindPatch(event, 'task')).toEqual({ kind: undefined });
    expect('kind' in applyPatch(event, kindPatch(event, 'task'))).toBe(false);
  });

  it('R13-KD4-B3: an untouched fresh title takes the other kind’s in the same patch, a typed one stays; undo brings the old one back', () => {
    const fresh = item({ title: freshTitle('task') });
    const patch = kindPatch(fresh, 'event');
    expect(patch).toEqual({ kind: 'event', title: 'Neuer Termin' });
    expect(applyPatch(fresh, beforeOf(fresh, patch))).toEqual(fresh);
    expect(kindPatch(item({ kind: 'event', title: 'Neuer Termin' }), 'task')).toEqual({ kind: undefined, title: 'Neue Aufgabe' });
    expect(kindPatch(item({ title: 'Neue Aufgabe', doneAt: 5 }), 'event')).toEqual({ kind: 'event', doneAt: undefined, title: 'Neuer Termin' });
    // typed, or the other kind's fresh title (a task called „Neuer Termin“ by hand): the title stays
    expect(kindPatch(item({ title: 'Zahnarzt' }), 'event')).toEqual({ kind: 'event' });
    expect(kindPatch(item({ title: 'Neuer Termin' }), 'event')).toEqual({ kind: 'event' });
    expect(freshTitleUntouched(item({ title: 'Neue Aufgabe' }))).toBe(true);
    expect(freshTitleUntouched(item({ kind: 'event', title: 'Neue Aufgabe' }))).toBe(false);
  });

  it('nothing to do when the item already is that kind', () => {
    expect(kindPatch(item(), 'task')).toEqual({});
    expect(kindPatch(item({ kind: 'event' }), 'event')).toEqual({});
  });

  it('kind helpers: the choice, the stored value, the other kind', () => {
    expect(kindOf(item())).toBe('task');
    expect(kindOf(item({ kind: 'event' }))).toBe('event');
    expect(isEvent(item({ kind: 'event' }))).toBe(true);
    expect(isEvent(item())).toBe(false);
    expect(storedKind('event')).toBe('event');
    expect(storedKind('task')).toBeUndefined();
    expect(otherKind(item())).toBe('event');
    expect(otherKind(item({ kind: 'event' }))).toBe('task');
  });
});

describe('labels and toasts', () => {
  it('the menu row and the detail card button say where they lead', () => {
    expect(kindToggleLabel(item())).toBe('Als Termin');
    expect(kindToggleLabel(item({ kind: 'event' }))).toBe('Als Aufgabe');
  });

  it('the undo label says when a done task lost its check on the way (U6 requirement 3)', () => {
    expect(kindChangeLabel(item(), 'event')).toBe('Als Termin');
    expect(kindChangeLabel(item({ doneAt: 5 }), 'event')).toBe('Als Termin – nicht mehr erledigt');
    expect(kindChangeLabel(item({ kind: 'event' }), 'task')).toBe('Als Aufgabe');
    expect(EVENT_NOT_DONE_TOAST).toBe('Termine werden nicht abgehakt');
  });

  it('checking applies to tasks only – also to an appointment that came with a check all the same', () => {
    expect(canCheck(item())).toBe(true);
    expect(canCheck(item({ doneAt: 5 }))).toBe(true);
    expect(canCheck(item({ kind: 'event' }))).toBe(false);
    expect(canCheck(item({ kind: 'event', doneAt: 5 }))).toBe(false);
  });
});

describe('isPastEvent – appointments of past days read quieter (BM-10)', () => {
  const today = '2026-10-09'; // Friday of KW 41

  it('with a day: before today is past, today and later are not', () => {
    expect(isPastEvent(item({ kind: 'event', date: '2026-10-08' }), today)).toBe(true);
    expect(isPastEvent(item({ kind: 'event', date: '2026-10-09' }), today)).toBe(false);
    expect(isPastEvent(item({ kind: 'event', date: '2026-10-12', week: '2026-W42' }), today)).toBe(false);
  });

  it('without a day: a week before today’s week is past, today’s week is not', () => {
    expect(isPastEvent(item({ kind: 'event', week: '2026-W40' }), today)).toBe(true);
    expect(isPastEvent(item({ kind: 'event', week: '2026-W41' }), today)).toBe(false);
    expect(isPastEvent(item({ kind: 'event', week: '2025-W52' }), today)).toBe(true);
  });

  it('a task is never „past“ here (an open task of last week still waits)', () => {
    expect(isPastEvent(item({ date: '2026-10-01', week: '2026-W40' }), today)).toBe(false);
  });
});

describe('„Erledigte ausblenden“ leaves appointments standing (U6 requirement 3)', () => {
  it('hiddenAsDone: done tasks only', () => {
    expect(hiddenAsDone(item({ doneAt: 5 }))).toBe(true);
    expect(hiddenAsDone(item())).toBe(false);
    expect(hiddenAsDone(item({ kind: 'event' }))).toBe(false);
    // an appointment with a check all the same (an old copy) stays standing
    expect(hiddenAsDone(item({ kind: 'event', doneAt: 5 }))).toBe(false);
  });

  it('the toggle’s number counts no appointment', () => {
    const items: Record<string, Item> = {
      t: item({ id: 't', doneAt: 5 }),
      e: item({ id: 'e', kind: 'event', doneAt: 5 }),
      o: item({ id: 'o', kind: 'event' }),
    };
    expect(doneInWeeks(items, '2026-W40', '2026-W42', [])).toBe(1);
  });
});

describe('ICS: appointments are busy (U6 requirement 4)', () => {
  const columns: Column[] = [{ id: 'c1', name: 'Medizin', colorKey: 'red', order: 0, createdAt: 1, updatedAt: 1 }];
  const ranges: TimeRange[] = [{ id: 'tr', name: 'Abend', from: '18:00', to: '22:00', order: 0 }];
  const transpOf = (it: Item) => {
    const { ics } = buildIcs([it], columns, ranges, { now: 0 });
    return ics.split('\r\n').filter((l) => l.startsWith('TRANSP:'));
  };

  it('an appointment is TRANSP:OPAQUE in every precision (clock time, time range, whole day)', () => {
    expect(transpOf(item({ kind: 'event', date: '2026-10-08', start: '09:00', end: '10:00' }))).toEqual(['TRANSP:OPAQUE']);
    expect(transpOf(item({ kind: 'event', date: '2026-10-08', timeRangeId: 'tr' }))).toEqual(['TRANSP:OPAQUE']);
    expect(transpOf(item({ kind: 'event', date: '2026-10-08' }))).toEqual(['TRANSP:OPAQUE']);
  });

  it('tasks as before: a clock time without a line (busy by default), a time range and a whole day transparent', () => {
    expect(transpOf(item({ date: '2026-10-08', start: '09:00', end: '10:00' }))).toEqual([]);
    expect(transpOf(item({ date: '2026-10-08', timeRangeId: 'tr' }))).toEqual(['TRANSP:TRANSPARENT']);
    expect(transpOf(item({ date: '2026-10-08' }))).toEqual(['TRANSP:TRANSPARENT']);
  });

  it('an appointment with only a week stays out, like a task (Konzept §14)', () => {
    const r = buildIcs([item({ kind: 'event' })], columns, ranges, { now: 0 });
    expect(r.exported).toBe(0);
    expect(r.skippedWeekOnly).toBe(1);
  });
});

describe('the appointment in the calendar and on cards (U6 requirement 1)', () => {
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

  it('a compact block of an appointment gives its title the checkbox’s room; absent means a task', () => {
    expect(compactTextWidth({ width: 160, clip: false }, C)).toBe(160 - 4 - 16 - 18);
    expect(compactTextWidth({ width: 160, clip: false, checkbox: true }, C)).toBe(160 - 4 - 16 - 18);
    expect(compactTextWidth({ width: 160, clip: false, checkbox: false }, C)).toBe(160 - 4 - 16);
  });

  it('the sign’s glyph: 2 px inside the card’s circle, as large as the small box; its stroke as the ring', () => {
    expect(eventGlyphSize(CARD_CHECKBOX_SIZE)).toBe(18);
    expect(eventGlyphSize(18)).toBe(16);
    expect(eventGlyphSize(SMALL_CHECKBOX_SIZE)).toBe(14);
    expect(EVENT_MARK_STROKE).toBe(1.5);
  });
});
