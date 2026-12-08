// r14-sl1 (Auftrag runde14-1.0.2-teil-b Paket SL1 requirement 5, E20; Robin N235 Frage 6 „Gemerkte Breite, je Gerät,
// eindeutig.“): the store of the panels' and the tray's widths (src/ui/state/panelWidthPref.ts) against a repository double – read
// once at the start, per view and class, written at once, kept over a rebuild of the data set, never changed by a narrower window.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadPanelWidthPref, panelWidthValueNow, resetPanelWidthPrefForTests, setPanelWidth, usePanelWidthPref } from '../../src/ui/state/panelWidthPref';

// vi.hoisted and vi.mock run before the imports (Vitest hoists them): the double is in place when panelWidthPref loads
const repo = vi.hoisted(() => {
  const flags = new Map<string, string>();
  const rebuilt: (() => void)[] = [];
  return {
    flags,
    rebuilt,
    fail: false,
    readFlag: vi.fn(async (key: string) => {
      if (repo.fail) throw new Error('read failed');
      return flags.get(key);
    }),
    writeFlag: vi.fn(async (key: string, value: string) => {
      flags.set(key, value);
    }),
  };
});

vi.mock('@/ui/state/appStore', () => ({
  getRepository: () => ({ readFlag: repo.readFlag, writeFlag: repo.writeFlag }),
  onDatasetRebuilt: (fn: () => void) => {
    repo.rebuilt.push(fn);
  },
}));

describe('panelWidthPref: the device’s width per view and class in the flag store (E20)', () => {
  beforeEach(() => {
    repo.flags.clear();
    repo.fail = false;
    repo.readFlag.mockClear();
    repo.writeFlag.mockClear();
    resetPanelWidthPrefForTests();
  });

  // r14-tp2 (TP-E10, L-78; before „the twelve keys“): the day plan's three appended
  it('not read yet: nothing (narrow), not loaded (StoreBoot waits); read once for the fifteen keys', async () => {
    expect(usePanelWidthPref.getState()).toEqual({ values: {}, loaded: false });
    await Promise.all([loadPanelWidthPref(), loadPanelWidthPref()]);
    expect(usePanelWidthPref.getState()).toEqual({ values: {}, loaded: true });
    expect(repo.readFlag).toHaveBeenCalledTimes(15);
    expect(repo.writeFlag).not.toHaveBeenCalled();
  });

  it('stored values stand from the start, per class – a choice at 1180 (medium) leaves 820 (compact) untouched; invalid ones are none', async () => {
    repo.flags.set('view.panelWidth.board.medium', 'wide');
    repo.flags.set('view.panelWidth.calendar.large', '612');
    repo.flags.set('view.panelWidth.canvas.compact', 'breit');
    await loadPanelWidthPref();
    expect(panelWidthValueNow('board', 'medium')).toBe('wide');
    expect(panelWidthValueNow('board', 'compact')).toBeUndefined();
    expect(panelWidthValueNow('calendar', 'large')).toBe(612);
    expect(panelWidthValueNow('canvas', 'compact')).toBeUndefined();
    // the phone has no class: nothing
    expect(panelWidthValueNow('board', undefined)).toBeUndefined();
  });

  it('a choice acts at once, is written, wins over a read still running and stays in its class', async () => {
    repo.flags.set('view.panelWidth.board.medium', 'narrow');
    const reading = loadPanelWidthPref();
    setPanelWidth('board', 'medium', 'wide');
    expect(panelWidthValueNow('board', 'medium')).toBe('wide');
    await reading;
    expect(panelWidthValueNow('board', 'medium')).toBe('wide');
    expect(repo.flags.get('view.panelWidth.board.medium')).toBe('wide');
    expect(panelWidthValueNow('board', 'compact')).toBeUndefined();
    setPanelWidth('tray', 'large', 544);
    expect(repo.flags.get('view.panelWidth.tray.large')).toBe('544');
  });

  it('a rebuild of the data set writes the device’s own values again', async () => {
    repo.flags.set('view.panelWidth.calendar.medium', 'wide');
    await loadPanelWidthPref();
    setPanelWidth('canvas', 'compact', 'wide');
    repo.flags.clear();
    for (const fn of repo.rebuilt) fn();
    await Promise.resolve();
    expect(Object.fromEntries(repo.flags)).toEqual({ 'view.panelWidth.calendar.medium': 'wide', 'view.panelWidth.canvas.compact': 'wide' });
  });

  it('a failed read: nothing (narrow), loaded (the start never fails for it)', async () => {
    repo.fail = true;
    await loadPanelWidthPref();
    expect(usePanelWidthPref.getState()).toEqual({ values: {}, loaded: true });
  });
});
