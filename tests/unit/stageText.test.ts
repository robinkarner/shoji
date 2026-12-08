// r14-gf8 (Überläufe Fund 5, Robin N222 „brutale Schlitzer“): the stage chip of the calendar's detail card in two texts – the
// range's name (cut first) and its bounds or load (never cut); the clock time and „Ganztägig“ in one.

import { describe, expect, it } from 'vitest';

import { shortHour, stageLabel, stageParts } from '../../src/core/calendar/stageText';
import type { TimeRange } from '../../src/core/domain/types';

const RANGES: TimeRange[] = [
  { id: 'tr-a', name: 'Früher Morgen vor der Arbeit und Sport', from: '05:00', to: '06:45', order: 0 },
  { id: 'tr-b', name: 'Nachmittagsschicht', from: '13:00', to: '17:00', order: 1 },
];

describe('stageParts', () => {
  it('a clock time is one text', () => {
    expect(stageParts({ start: '09:00', end: '10:30' }, RANGES)).toEqual({ name: '09:00–10:30' });
  });
  it('a range: its name and its short bounds apart', () => {
    expect(stageParts({ timeRangeId: 'tr-a' }, RANGES)).toEqual({ name: 'Früher Morgen vor der Arbeit und Sport', trail: '(5–6:45)' });
    expect(stageParts({ timeRangeId: 'tr-b' }, RANGES)).toEqual({ name: 'Nachmittagsschicht', trail: '(13–17)' });
  });
  it('with its load sentence: the name and the load apart', () => {
    expect(stageParts({ timeRangeId: 'tr-b' }, RANGES, 'Nachmittagsschicht · 2 h 30 von 4 h geplant')).toEqual({ name: 'Nachmittagsschicht', trail: '· 2 h 30 von 4 h geplant' });
  });
  it('no range (or an unknown one): „Ganztägig“; a load of another name is not split', () => {
    expect(stageParts({}, RANGES)).toEqual({ name: 'Ganztägig' });
    expect(stageParts({ timeRangeId: 'weg' }, RANGES)).toEqual({ name: 'Ganztägig' });
    expect(stageParts({ timeRangeId: 'tr-b' }, RANGES, 'Abend · 1 h')).toEqual({ name: 'Nachmittagsschicht', trail: '(13–17)' });
  });
});

describe('stageLabel and shortHour', () => {
  it('one text as before', () => {
    expect(stageLabel({ timeRangeId: 'tr-b' }, RANGES)).toBe('Nachmittagsschicht (13–17)');
    expect(stageLabel({ start: '09:00', end: '10:30' }, RANGES)).toBe('09:00–10:30');
    expect(stageLabel({}, RANGES)).toBe('Ganztägig');
  });
  it('full hours without minutes', () => {
    expect(shortHour('08:00')).toBe('8');
    expect(shortHour('13:30')).toBe('13:30');
  });
});
