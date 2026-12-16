// Vorbereitung Lauf r27, Nachbesserung (Prüfung der Vorbereitung, Punkte 4 und 5): the picture sheet's state Zv (the board past
// its load edge, GP-04, and the calendar from there, GP-11; tests/web/gestaltungZustaende.ts). Node reads that table without the
// app's modules, so it keeps copies of the board's window (src/core/layout/weekWindow.ts) – this test holds them equal and the
// scrolled weeks past the load edge; and each Zv row runs in a fresh browser context of its own (scripts/bildblatt.mjs).

import { describe, expect, it } from 'vitest';

import { PAST_WEEKS_MIN, WINDOW_EDGE_WEEKS } from '../../src/core/layout/weekWindow';
import { contextGroups } from '../../scripts/bildblatt.mjs';
import { PAST_EDGE_WEEKS, PAST_WEEKS_LOADED, PAST_WEEKS_SCROLLED, pastTarget, STATES, weeksBack } from '../web/gestaltungZustaende';

describe('picture sheet: Zv past the load edge', () => {
  it('keeps the copies of the board window equal to the app and the scrolled weeks inside the edge, short of the window’s start', () => {
    expect(PAST_WEEKS_LOADED).toBe(PAST_WEEKS_MIN);
    expect(PAST_EDGE_WEEKS).toBe(WINDOW_EDGE_WEEKS);
    // the top row PAST_WEEKS_SCROLLED weeks back lies within WINDOW_EDGE_WEEKS of the window's first week: the window grows
    expect(PAST_WEEKS_SCROLLED).toBeGreaterThan(PAST_WEEKS_MIN - WINDOW_EDGE_WEEKS);
    expect(PAST_WEEKS_SCROLLED).toBeLessThan(PAST_WEEKS_MIN);
  });

  it('takes each Zv row in a fresh context of its own with the profile „Robin“, after the demo data’s rows and before the rows R', () => {
    const zv = STATES.filter((r) => r.state === 'Zv');
    expect(zv.map((r) => r.view)).toEqual(['wochenboard', 'kalender']);
    for (const r of zv) expect([r.view, r.ownContext, r.profile]).toEqual([r.view, true, 'robin']);
    const z5 = STATES.find((r) => r.view === 'kalender' && r.state === 'Z5');
    const robin = STATES.filter((r) => r.profile === 'robin' && r.state === 'R');
    const groups = contextGroups({}, [z5, ...zv, ...robin]);
    expect(groups.map((g: { view: string; state: string }[]) => g.map((r) => `${r.view}-${r.state}`))).toEqual([
      ['kalender-Z5'],
      ['wochenboard-Zv'],
      ['kalender-Zv'],
      robin.map((r) => `${r.view}-R`),
    ]);
    // --voll keeps one context for all its rows
    expect(contextGroups({ voll: true }, [z5, ...zv])).toHaveLength(1);
  });

  it('R14-GL5-G3, R14-VB-1: Zv’s target week lies past the ISO year’s turn and past the load edge – for every current week of 2026 to 2028', () => {
    // the fixture clock (KW 41 2026) and Robin's December (KW 50 2026: 48 weeks back was 2026-W02, still the current year)
    expect(pastTarget('2026-W41')).toBe('2025-W40');
    expect(pastTarget('2026-W50')).toBe('2025-W40');
    // early in a year KW 40 of the year before is within the load edge: 48 weeks back instead
    expect(pastTarget('2026-W02')).toBe('2025-W06');
    for (const year of [2026, 2027, 2028]) {
      for (let w = 1; w <= 52; w++) {
        const current = `${year}-W${String(w).padStart(2, '0')}`;
        const target = pastTarget(current);
        expect([current, Number(target.slice(0, 4)) < year]).toEqual([current, true]);
        expect([current, weeksBack(current, target) >= PAST_WEEKS_SCROLLED]).toEqual([current, true]);
      }
    }
  });
});
