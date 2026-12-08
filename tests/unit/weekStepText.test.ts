// The week stepper's line in a given number of characters (r14-gf8 Nachbesserung, R14-GF8-G4): the longest form that fits, never
// a date cut in two – one line at the stepper's fixed height. r14-gf15 (requirement 3): the stages of weekRangeForms, with NBSP
// inside each date; across the turn of a year one stage more before only the week is left („KW 53 · 28.12.–3.1.“).
import { describe, expect, it } from 'vitest';

import { dateRangeLabel, NBSP, weekLabel, weekStepText } from '@/core/domain/isoWeek';

const plain = (s: string) => s.replaceAll(NBSP, ' ');

describe('weekStepText', () => {
  it('keeps the full line where it fits', () => {
    expect(weekStepText('2026-W41', 40)).toBe(`${weekLabel('2026-W41')} · ${dateRangeLabel('2026-W41')}`);
    expect(plain(weekStepText('2026-W53', 34))).toBe('KW 53 · 28. Dez 2026 – 3. Jän 2027');
  });

  it('names the year once, at the end, when a week across two years does not fit', () => {
    expect(plain(weekStepText('2026-W53', 33))).toBe('KW 53 · 28. Dez – 3. Jän 2027');
    expect(plain(weekStepText('2026-W53', 29))).toBe('KW 53 · 28. Dez – 3. Jän 2027');
  });

  it('falls back to numbers: across years, across months, inside one month', () => {
    expect(weekStepText('2026-W53', 28)).toBe('KW 53 · 28.12.–3.1.27');
    expect(weekStepText('2026-W53', 21)).toBe('KW 53 · 28.12.–3.1.27');
    expect(weekStepText('2026-W49', 23)).toBe('KW 49 · 30.11.–6.12.');
    expect(weekStepText('2026-W41', 17)).toBe('KW 41 · 5.–11.10.');
  });

  it('r14-gf15: across the turn of a year the numbers without the year before only the week is left', () => {
    expect(weekStepText('2026-W53', 20)).toBe('KW 53 · 28.12.–3.1.');
    expect(weekStepText('2026-W53', 19)).toBe('KW 53 · 28.12.–3.1.');
  });

  it('keeps the week alone when not even the numbers fit', () => {
    expect(weekStepText('2026-W53', 18)).toBe('KW 53');
    expect(weekStepText('2026-W53', 0)).toBe('KW 53');
  });

  it('never returns more characters than allowed unless only the week is left (umlauts count once)', () => {
    for (const week of ['2026-W01', '2026-W05', '2026-W40', '2026-W49', '2026-W53', '2027-W01'] as const) {
      for (let n = 6; n <= 40; n++) {
        const text = weekStepText(week, n);
        expect(Array.from(text).length <= n || text === weekLabel(week), `${week} ${n}: ${text}`).toBe(true);
        expect(text.startsWith(weekLabel(week))).toBe(true);
      }
    }
  });
});
