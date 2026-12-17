// The clock time a dated item takes when it changes to „Uhrzeit“ (r14-gl3 part F, G-E12; N372): the start of its range,
// its own duration, the end at 23:59 at the latest; without a range or with a deleted one 09:00.

import { describe, expect, it } from 'vitest';

import { clockTimeInRange, DEFAULT_CLOCK_START_MIN } from '../../src/core/domain/clockInRange';
import { SEED_TIME_RANGES } from '../../src/core/store/seed';

const at = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe('clockTimeInRange (r14-gl3, G-E12)', () => {
  it('a range „Abend“ 18:00–22:00 gives 18:00 with the default duration', () => {
    expect(clockTimeInRange({ timeRangeId: 'tr-abend' }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('18:00'), durationMin: 60 });
  });

  it('„Vormittag“ 08:00–12:00 gives 08:00 (before r14-gl3 always 09:00)', () => {
    expect(clockTimeInRange({ timeRangeId: 'tr-vormittag' }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('08:00'), durationMin: 60 });
  });

  it('without a range 09:00 as before', () => {
    expect(DEFAULT_CLOCK_START_MIN).toBe(at('09:00'));
    expect(clockTimeInRange({}, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('09:00'), durationMin: 60 });
  });

  it('a deleted range (its id no longer among the ranges) gives 09:00', () => {
    expect(clockTimeInRange({ timeRangeId: 'tr-weg' }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('09:00'), durationMin: 60 });
    expect(clockTimeInRange({ timeRangeId: 'tr-abend' }, [], 45)).toEqual({ startMin: at('09:00'), durationMin: 45 });
  });

  it('a late range: the end at 23:59 at the latest, the start stays where 15 min still fit', () => {
    const late = [{ id: 'tr-spaet', from: '23:30' as const }];
    expect(clockTimeInRange({ timeRangeId: 'tr-spaet' }, late, 60)).toEqual({ startMin: at('23:30'), durationMin: 29 });
    const last = [{ id: 'tr-letzt', from: '23:55' as const }];
    expect(clockTimeInRange({ timeRangeId: 'tr-letzt' }, last, 60)).toEqual({ startMin: at('23:44'), durationMin: 15 });
  });

  it('its own duration: an estimate wins over the default, never below 15 min', () => {
    expect(clockTimeInRange({ timeRangeId: 'tr-abend', durationMin: 90 }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('18:00'), durationMin: 90 });
    expect(clockTimeInRange({ timeRangeId: 'tr-nachmittag', durationMin: 5 }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('13:00'), durationMin: 15 });
    expect(clockTimeInRange({}, SEED_TIME_RANGES, 30)).toEqual({ startMin: at('09:00'), durationMin: 30 });
  });

  it('without a range and a long estimate the end is cut at 23:59, the start stays 09:00', () => {
    expect(clockTimeInRange({ durationMin: 20 * 60 }, SEED_TIME_RANGES, 60)).toEqual({ startMin: at('09:00'), durationMin: at('23:59') - at('09:00') });
  });
});
