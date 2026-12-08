// „Kalender exportieren (.ics)“ (r13-w6, W6 requirement 1): the toast names the routines written as real series – a series is
// one entry with its rule, not one per day; the rest of the text as before (download, share sheet, nothing to export).

import { describe, expect, it, jest } from '@jest/globals';

import { icsToastText } from '@/ui/settings/IcsExportRow';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/state/appStore', () => {
  const state = { columns: [], showToast: () => {} };
  const useAppStore = (sel: (s: unknown) => unknown) => sel(state);
  useAppStore.getState = () => state;
  return { useAppStore };
});
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

const result = (over: Partial<Parameters<typeof icsToastText>[0]>): Parameters<typeof icsToastText>[0] => ({
  outcome: 'downloaded',
  fileName: 'shoji-2026-10-30.ics',
  exported: 0,
  series: 0,
  moved: 0,
  skippedWeekOnly: 0,
  skippedDone: 0,
  skippedInvalid: 0,
  ...over,
});

describe('icsToastText (r13-w6)', () => {
  it('names the series among the exported entries', () => {
    expect(icsToastText(result({ exported: 12, series: 2, moved: 1 }))).toBe('12 Termine exportiert · davon 2 als Serie');
    expect(icsToastText(result({ exported: 1, series: 1 }))).toBe('1 Termin exportiert · davon 1 als Serie');
    expect(icsToastText(result({ outcome: 'shared', exported: 3, series: 1, skippedWeekOnly: 4 }))).toBe('Kalenderdatei mit 3 Terminen zum Teilen übergeben · davon 1 als Serie · 4 nur mit Woche');
  });

  it('without series as before', () => {
    expect(icsToastText(result({ exported: 5, skippedInvalid: 1 }))).toBe('5 Termine exportiert · 1 ohne gültige Zeit');
    expect(icsToastText(result({ outcome: 'empty' }), 'Sport')).toBe('Keine Termine mit Tag oder Uhrzeit in „Sport“');
  });
});
