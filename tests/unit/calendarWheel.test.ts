// The calendar's sideways wheel (r14-kr1, E55; SPEZ-N195 §9.4 and §9.6 Nr. 10): from 60 px one step, one step per swipe until the
// wheel was quiet for 120 ms, to the right = forward.

import { describe, expect, it } from 'vitest';

import {
  CALENDAR_WHEEL_FORGET_MS,
  CALENDAR_WHEEL_PAUSE_MS,
  CALENDAR_WHEEL_REST,
  CALENDAR_WHEEL_STEP_PX,
  calendarWheelStep,
  sidewaysWheelWay,
} from '@/core/layout/calendarWheel';

/** Runs events [way, time] one after the other; the steps they make, in order (0 left out). */
function steps(events: readonly (readonly [way: number, at: number])[]): number[] {
  let run = CALENDAR_WHEEL_REST;
  const out: number[] = [];
  for (const [way, at] of events) {
    const r = calendarWheelStep(run, way, at);
    run = r.run;
    if (r.dir !== 0) out.push(r.dir);
  }
  return out;
}

/** `n` events of `way` px, `every` ms apart from `from` on. */
const row = (n: number, way: number, from: number, every: number) => Array.from({ length: n }, (_, i) => [way, from + i * every] as const);

describe('calendarWheelStep – how far, which way', () => {
  it('the numbers of the rule', () => {
    expect([CALENDAR_WHEEL_STEP_PX, CALENDAR_WHEEL_PAUSE_MS]).toEqual([60, 120]);
  });

  it('60 px are a step, 59 are none; to the right = forward, to the left = back', () => {
    expect(steps([[60, 0]])).toEqual([1]);
    expect(steps([[59, 0]])).toEqual([]);
    expect(steps([[-60, 0]])).toEqual([-1]);
    expect(steps([[-59, 0]])).toEqual([]);
    expect(steps([[120, 0]])).toEqual([1]);
  });

  it('small events add up to a step', () => {
    expect(steps(row(5, 10, 0, 16))).toEqual([]);
    expect(steps(row(6, 10, 0, 16))).toEqual([1]);
    expect(steps(row(6, -10, 0, 16))).toEqual([-1]);
  });

  it('a hand that turns back begins anew', () => {
    expect(steps([[50, 0], [-20, 16], [40, 32]])).toEqual([]);
    expect(steps([[50, 0], [-20, 16], [-40, 32]])).toEqual([-1]);
  });
});

describe('calendarWheelStep – one swipe is one step', () => {
  it('ten events in 100 ms: exactly one step; after 200 ms of rest the next one', () => {
    expect(steps(row(10, 120, 0, 10))).toEqual([1]);
    expect(steps([...row(10, 120, 0, 10), [120, 290]])).toEqual([1, 1]);
  });

  it('a long swing (1.5 s, an event every 16 ms) belongs to its swipe, however far it goes', () => {
    expect(steps(row(94, 40, 0, 16))).toEqual([1]);
  });

  it('the pause counts from the last event: 119 ms are swing, 120 ms a new swipe', () => {
    expect(steps([[120, 0], [120, 119]])).toEqual([1]);
    expect(steps([[120, 0], [120, 120]])).toEqual([1, 1]);
    expect(steps([[120, 0], [120, 100], [120, 219]])).toEqual([1]);
    expect(steps([[120, 0], [120, 100], [-120, 220]])).toEqual([1, -1]);
  });

  it('the swing of a swipe to the right pages nothing to the left either', () => {
    expect(steps([[120, 0], [-200, 60]])).toEqual([1]);
  });
});

describe('calendarWheelStep – what led to no step is forgotten', () => {
  it('scrolling up or down in between, also as part of the swing', () => {
    expect(steps([[50, 0], [0, 16], [50, 32]])).toEqual([]);
    expect(steps([[120, 0], [0, 100], [120, 210]])).toEqual([1]);
  });

  it('two slow notches of 48 px page, a nudge from long ago does not', () => {
    expect(steps([[48, 0], [48, 400]])).toEqual([1]);
    expect(steps([[48, 0], [48, CALENDAR_WHEEL_FORGET_MS]])).toEqual([1]);
    expect(steps([[48, 0], [48, CALENDAR_WHEEL_FORGET_MS + 1]])).toEqual([]);
  });
});

describe('sidewaysWheelWay', () => {
  it('only a mostly sideways event has a way; up and down has none', () => {
    expect(sidewaysWheelWay(120, 0, false)).toBe(120);
    expect(sidewaysWheelWay(-30, 29, false)).toBe(-30);
    expect(sidewaysWheelWay(30, 30, false)).toBe(0);
    expect(sidewaysWheelWay(0, 120, false)).toBe(0);
  });

  it('with Umschalt the wheel`s own way counts, whichever axis the browser reports (down = forward)', () => {
    expect(sidewaysWheelWay(0, 120, true)).toBe(120);
    expect(sidewaysWheelWay(0, -120, true)).toBe(-120);
    expect(sidewaysWheelWay(120, 0, true)).toBe(120);
  });
});
