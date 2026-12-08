// Start des Kalenders nach der Tagesbreite (r14-ka1, E14; Robin N235 Frage 1 „Woche. Du brauchst nicht überlegen, mach einfach“):
// the week where each day keeps 88 px – (grid without safe sides − strip − 1 px) / 7, without an open panel – else three days.
import { describe, expect, it } from 'vitest';

import { calendarStartView, WEEK_DAY_MIN, weekDayWidth } from '@/core/layout/calendarStart';

describe('calendarStartView (E14)', () => {
  it('starts with the week at the iPhone across and in the iPad formats', () => {
    // 844 × 390 with the notch's 47 px on either side: (750 − 44 − 1) / 7 = 100.7
    expect(weekDayWidth({ width: 844, insetLeft: 47, insetRight: 47, touch: true })).toBeCloseTo(100.71, 2);
    expect(calendarStartView({ width: 844, insetLeft: 47, insetRight: 47, touch: true })).toBe('week');
    expect(calendarStartView({ width: 780, touch: true })).toBe('week');
    expect(calendarStartView({ width: 820, touch: true })).toBe('week');
    expect(calendarStartView({ width: 744, touch: true })).toBe('week');
  });
  it('starts with three days at the Split View half and the phone upright', () => {
    expect(weekDayWidth({ width: 590, touch: true })).toBeCloseTo(77.86, 2);
    expect(calendarStartView({ width: 590, touch: true })).toBe('3day');
    expect(calendarStartView({ width: 390, touch: true })).toBe('3day');
    expect(calendarStartView({ width: 360, touch: true })).toBe('3day');
  });
  it('starts with the week on the desktop and the tablet with a mouse (strip 36 px)', () => {
    expect(weekDayWidth({ width: 1440, touch: false })).toBeCloseTo((1440 - 36 - 1) / 7, 6);
    expect(calendarStartView({ width: 1440, touch: false })).toBe('week');
    expect(calendarStartView({ width: 1024, touch: false })).toBe('week');
  });
  it('turns at exactly 88 px a day', () => {
    expect(WEEK_DAY_MIN).toBe(88);
    const edge = 7 * 88 + 44 + 1;
    expect(calendarStartView({ width: edge, touch: true })).toBe('week');
    expect(calendarStartView({ width: edge - 1, touch: true })).toBe('3day');
    // the safe sides count: the same window with a notch starts with three days
    expect(calendarStartView({ width: edge, insetLeft: 1, touch: true })).toBe('3day');
  });
});
