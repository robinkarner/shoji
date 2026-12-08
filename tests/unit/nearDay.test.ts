// r14-gf9 (Auftrag runde14-1.0.1 Paket GF9; Robin N220: „in so einer Ansicht wie Wochenboard will ich nicht Montag, sondern heute,
// wenn das heute ist“; Systemanalyse K17, M7): one core function names today and tomorrow on the board – the card's meta line
// (metaLabel), the compartment „Heute · Mi 4.“ (todayFrameLabel) and a routine's rows (routineFace). The date matrix of M7: today,
// tomorrow, yesterday, midnight, Monday, Sunday, the turn of the year and the change of the clock (summer time), with the anchors
// Monday, Sunday 23:59 and 28 December; and the store's day clock turning the word over midnight without a reload (H-88).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { boardDayLabel, dayTimeJoin, nearDay, nearDayWord, TODAY_NAME, TODAY_WORD, TOMORROW_WORD } from '../../src/core/domain/nearDay';
import { metaLabel, metaParts, metaPartsText } from '../../src/core/domain/placement';
import { TODAY_SLOT_LABEL, todayFrameLabel, todaySlot } from '../../src/core/domain/slots';
import type { Recurrence } from '../../src/core/domain/types';
import { eventDaysLabel, routineFace } from '../../src/core/recurrence/face';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { setRepositoryForTests, startDayClock, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

// Wednesday 4 November 2026 (KW 45: Mo 2 … So 8)
const WED = '2026-11-04';
const MON = '2026-11-02';
const SUN = '2026-11-08';

/** The board's word or weekday of `date` with `today`. */
const day = (date: string, today: string | undefined) => boardDayLabel(date, today);

describe('nearDay: today, tomorrow, every other day (the date matrix, M7)', () => {
  it('today „heute“, tomorrow „morgen“, yesterday and the day after tomorrow keep their weekday', () => {
    expect(nearDay(WED, WED)).toBe('today');
    expect(nearDay('2026-11-05', WED)).toBe('tomorrow');
    expect(nearDay('2026-11-03', WED)).toBeUndefined();
    expect(nearDay('2026-11-06', WED)).toBeUndefined();
    expect([day('2026-11-03', WED), day(WED, WED), day('2026-11-05', WED), day('2026-11-06', WED)]).toEqual(['Di', 'heute', 'morgen', 'Fr']);
    expect(nearDayWord(WED, WED)).toBe(TODAY_WORD);
    expect(nearDayWord('2026-11-05', WED)).toBe(TOMORROW_WORD);
    expect(nearDayWord('2026-11-03', WED)).toBeUndefined();
  });

  it('without today (no clock yet) every day keeps its weekday', () => {
    expect(nearDay(WED, undefined)).toBeUndefined();
    expect(day(WED, undefined)).toBe('Mi');
  });

  it('Monday: yesterday is Sunday of the week before (its weekday), tomorrow Tuesday', () => {
    expect([day('2026-11-01', MON), day(MON, MON), day('2026-11-03', MON)]).toEqual(['So', 'heute', 'morgen']);
    expect(isoWeekOf('2026-11-01')).not.toBe(isoWeekOf(MON));
  });

  it('Sunday: tomorrow is Monday of the next ISO week – still „morgen“', () => {
    expect([day('2026-11-07', SUN), day(SUN, SUN), day('2026-11-09', SUN)]).toEqual(['Sa', 'heute', 'morgen']);
    expect(isoWeekOf('2026-11-09')).toBe('2026-W46');
  });

  it('the turn of the year and 28 December (the last ISO week, KW 53 of 2026)', () => {
    expect([day('2026-12-30', '2026-12-31'), day('2026-12-31', '2026-12-31'), day('2027-01-01', '2026-12-31')]).toEqual(['Mi', 'heute', 'morgen']);
    expect(day('2026-12-31', '2027-01-01')).toBe('Do');
    expect(isoWeekOf('2026-12-28')).toBe('2026-W53');
    expect([day('2026-12-27', '2026-12-28'), day('2026-12-28', '2026-12-28'), day('2026-12-29', '2026-12-28')]).toEqual(['So', 'heute', 'morgen']);
    // a leap day
    expect(day('2028-03-01', '2028-02-29')).toBe('morgen');
  });

  it('the change of the clock: the day after a 23- or 25-hour day is the next date (string arithmetic, no hours)', () => {
    // Europe: 29 March 2026 (02:00 → 03:00) and 25 October 2026 (03:00 → 02:00)
    for (const dst of ['2026-03-29', '2026-10-25']) {
      expect(nearDay(addDays(dst, 1), dst)).toBe('tomorrow');
      expect(nearDay(dst, addDays(dst, -1))).toBe('tomorrow');
      // the local clock just before and just after midnight of that day, whatever the machine's zone
      const [y, m, d] = dst.split('-').map(Number);
      expect(todayLocal(new Date(y, m - 1, d, 23, 59, 59))).toBe(dst);
      expect(todayLocal(new Date(y, m - 1, d + 1, 0, 0, 0))).toBe(addDays(dst, 1));
    }
  });

  it('midnight: one second turns the words – „morgen“ becomes „heute“, „heute“ becomes the weekday', () => {
    const before = todayLocal(new Date(2026, 10, 4, 23, 59, 59));
    const after = todayLocal(new Date(2026, 10, 5, 0, 0, 0));
    expect([before, after]).toEqual([WED, '2026-11-05']);
    expect([day(WED, before), day('2026-11-05', before), day('2026-11-06', before)]).toEqual(['heute', 'morgen', 'Fr']);
    expect([day(WED, after), day('2026-11-05', after), day('2026-11-06', after)]).toEqual(['Mi', 'heute', 'morgen']);
  });

  it('one spelling (K17): the compartment „Heute“ is the same word at the start of a name; its stored label never changes', () => {
    expect(TODAY_NAME).toBe('Heute');
    expect(TODAY_NAME.toLowerCase()).toBe(TODAY_WORD);
    expect(TODAY_SLOT_LABEL).toBe('Heute');
    expect(todaySlot('f')).toEqual({ id: 'f', label: 'Heute' });
    expect(todayFrameLabel(WED)).toBe('Heute · Mi 4.');
    expect(todayFrameLabel(MON)).toBe('Heute · Mo 2.');
  });
});

describe('the meta line with „heute“ and „morgen“ (metaLabel, metaParts)', () => {
  const ranges = [{ id: 'abend', name: 'Abend', start: '18:00', end: '22:00', order: 0, createdAt: 0, updatedAt: 0 }] as never;
  const timed = { date: WED, start: '09:00', end: '10:00' };

  it('a clock time follows the word after „ · “ (requirement 1), a weekday directly', () => {
    expect(metaLabel(timed, [], false, undefined, false, WED)).toBe('heute · 09:00–10:00');
    expect(metaLabel({ ...timed, date: '2026-11-05' }, [], false, undefined, false, WED)).toBe('morgen · 09:00–10:00');
    expect(metaLabel({ ...timed, date: '2026-11-03' }, [], false, undefined, false, WED)).toBe('Di 09:00–10:00');
    expect(metaLabel(timed, [], true, undefined, false, WED)).toBe('heute · 09:00');
    expect(dayTimeJoin(true)).toBe(' · ');
    expect(dayTimeJoin(false)).toBe(' ');
  });

  it('a time range, a day alone and no date', () => {
    expect(metaLabel({ date: WED, timeRangeId: 'abend' }, ranges, false, undefined, false, WED)).toBe('heute · Abend');
    expect(metaLabel({ date: '2026-11-05', timeRangeId: 'abend' }, ranges, false, undefined, false, WED)).toBe('morgen · Abend');
    expect(metaLabel({ date: WED }, [], false, undefined, false, WED)).toBe('heute');
    expect(metaLabel({ date: '2026-11-05' }, [], false, undefined, false, WED)).toBe('morgen');
    expect(metaLabel({}, [], false, undefined, false, WED)).toBe('');
  });

  it('without today (details, calendar, exports never hand it) the weekday stays – the same text as before', () => {
    expect(metaLabel(timed, [])).toBe('Mi 09:00–10:00');
    expect(metaLabel({ date: WED, timeRangeId: 'abend' }, ranges)).toBe('Mi · Abend');
  });

  it('„seit Mo“ in „Heute“ keeps its words (an earlier day is never near)', () => {
    expect(metaLabel({ date: MON, start: '09:00', end: '10:00' }, [], false, 1, false, WED)).toBe('seit Mo 09:00');
    expect(metaLabel({ date: MON }, [], false, 1, true, WED)).toBe('seit Montag');
  });

  it('the spoken name says the word and the whole time', () => {
    expect(metaLabel(timed, [], false, undefined, true, WED)).toBe('heute · 09:00–10:00');
  });

  it('the parts the card draws apart (MetaTime: the end goes first, then the day) join to the same text', () => {
    // R14-GF9-B1: a word with a clock time brings its weekday for a line too narrow for the word („Mi 09:00“); r14-zz (KE15, L-78):
    // a word with a range and „seit Mo“ as well – the day is never cut
    expect(metaParts(timed, [], false, undefined, false, WED)).toEqual({ day: 'heute', join: ' · ', start: '09:00', end: '10:00', weekday: 'Mi' });
    expect(metaParts({ ...timed, date: '2026-11-05' }, [], true, undefined, false, WED)).toEqual({ day: 'morgen', join: ' · ', start: '09:00', weekday: 'Do' });
    expect(metaParts({ ...timed, date: '2026-11-06' }, [], false, undefined, false, WED)).toEqual({ day: 'Fr', join: ' ', start: '09:00', end: '10:00' });
    expect(metaParts({ date: MON, start: '09:00', end: '10:00' }, [], false, 1, false, WED)).toEqual({ day: 'seit Mo', join: ' ', start: '09:00', weekday: 'Mo' });
    expect(metaParts({ date: WED, timeRangeId: 'abend' }, ranges, false, undefined, false, WED)).toEqual({ day: 'heute', join: ' · ', range: 'Abend', weekday: 'Mi' });
    expect(metaParts({}, [])).toBeUndefined();
    // the weekday is only the narrow line's fallback: the text (and the spoken name) keep the word
    const word = metaParts(timed, [], false, undefined, false, WED);
    expect(word && metaPartsText(word)).toBe('heute · 09:00–10:00');
    for (const item of [timed, { date: WED, timeRangeId: 'abend' }, { date: '2026-11-05' }, { date: '2026-11-06', start: '12:15', end: '13:00' }]) {
      const p = metaParts(item, ranges, false, undefined, false, WED);
      expect(p && metaPartsText(p)).toBe(metaLabel(item, ranges, false, undefined, false, WED));
    }
  });
});

describe('a routine on the board says the same words (routineFace, K17)', () => {
  const T = Date.UTC(2026, 10, 1);
  const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-19', createdAt: T, updatedAt: T, ...over });

  it('the today row reads „heute“, the next day tomorrow „nächster: morgen“, a later one its weekday', () => {
    expect(routineFace([sec()], [], '2026-W45', WED).today).toMatchObject({ kind: 'check', head: 'heute', label: 'heute · täglich' });
    expect(routineFace([sec({ unit: 'week', weekdays: [1, 4] })], [], '2026-W45', WED).today).toMatchObject({ kind: 'note', label: 'nächster: morgen' });
    expect(routineFace([sec({ unit: 'week', weekdays: [1, 5] })], [], '2026-W45', WED).today).toMatchObject({ kind: 'note', label: 'nächster: Fr' });
    // Monday anchor: due today
    expect(routineFace([sec({ unit: 'week', weekdays: [1, 5] })], [], '2026-W45', MON).today).toMatchObject({ kind: 'check', head: 'heute' });
  });

  it('an appointment series names today and tomorrow in its line of days', () => {
    expect(eventDaysLabel(['2026-11-03', WED, '2026-11-05', '2026-11-06'], '18:00', WED)).toBe('Di 18:00 · heute 18:00 · morgen 18:00 · Fr 18:00');
    expect(eventDaysLabel([WED, '2026-11-05'], undefined, WED)).toBe('heute · morgen');
    expect(eventDaysLabel([WED, '2026-11-05'], '18:00')).toBe('Mi 18:00 · Do 18:00');
  });
});

describe('the store’s day clock turns the words over midnight without a reload (H-88, requirement 2)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  const word = (date: string) => boardDayLabel(date, state().today);
  beforeEach(async () => {
    const repo = createRepository(createDb(`near-day-${n++}`));
    setRepositoryForTests(repo);
    await state().init();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  for (const anchor of [
    { name: 'Sunday 23:59 (into the next week)', at: new Date(2026, 10, 8, 23, 59, 30), today: SUN, next: '2026-11-09' },
    { name: 'Monday', at: new Date(2026, 10, 2, 23, 59, 30), today: MON, next: '2026-11-03' },
    { name: '28 December (KW 53)', at: new Date(2026, 11, 28, 23, 59, 30), today: '2026-12-28', next: '2026-12-29' },
    { name: '31 December (into the next year)', at: new Date(2026, 11, 31, 23, 59, 30), today: '2026-12-31', next: '2027-01-01' },
  ]) {
    it(`${anchor.name}: „morgen“ becomes „heute“ at the clock's next tick`, () => {
      vi.setSystemTime(anchor.at);
      useAppStore.setState({ today: anchor.today, currentWeek: isoWeekOf(anchor.today) });
      const stop = startDayClock();
      expect([word(anchor.today), word(anchor.next)]).toEqual(['heute', 'morgen']);
      vi.advanceTimersByTime(30_000); // 00:00:00
      expect(state().today).toBe(anchor.next);
      expect(state().currentWeek).toBe(isoWeekOf(anchor.next));
      expect([word(anchor.next), word(addDays(anchor.next, 1))]).toEqual(['heute', 'morgen']);
      expect(word(anchor.today)).not.toMatch(/^(heute|morgen)$/);
      stop();
    });
  }
});
