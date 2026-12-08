// r13-kl1 (Auftrag runde13-los-m Paket KL1 requirements 1 and 2; Robin N125 V481 „standard positionierung detailansicht
// wochenboard bitte schon noch links. bzw finde ich die einstellung garnicht.“): the side of the element panel per view – the rule
// with the device's choice (sideEdge, defaults board left, calendar and pinboard right, the library always left), the flag store's
// values (absent and invalid = the default), the start value from flag and test switch (a stored choice wins over the switch),
// the switch's object, and the store (src/ui/state/panelSidePref.ts) against a repository double.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VIEW_KEYS } from '../../src/core/domain/types';
import { isPanelSideView, PANEL_SIDE_DEFAULTS, PANEL_SIDE_VIEWS, sideEdge } from '../../src/core/layout/breakpoints';
import { panelSideFlag, panelSideFlagValue, panelSideFromFlag, panelSidesFrom, panelSideStart, sideOf } from '../../src/core/layout/panelSide';
import { PANEL_SIDE_SWITCH, panelSideSwitch } from '../../src/dev/panelSideSwitch';
import { loadPanelSidePref, resetPanelSidePrefForTests, selectionEdgeNow, setPanelSide, usePanelSidePref } from '../../src/ui/state/panelSidePref';

// vi.hoisted and vi.mock run before the imports (Vitest hoists them): the double is in place when panelSidePref loads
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

const sides = () => usePanelSidePref.getState().sides;

describe('sideEdge with the device’s choice (requirement 1)', () => {
  // r14-tp2 (TP-E10): the day plan's side as a fourth view, on the right by default
  it('without a choice: the board on the left (N125), the calendar, the pinboard and the day plan on the right (N083, N095, TP-E10)', () => {
    expect(sideEdge('selection', 'board')).toBe('left');
    expect(sideEdge('selection', 'calendar')).toBe('right');
    expect(sideEdge('selection', 'canvas')).toBe('right');
    expect(sideEdge('selection', 'dayplan')).toBe('right');
    expect(PANEL_SIDE_DEFAULTS).toEqual({ board: 'left', calendar: 'right', canvas: 'right', dayplan: 'right' });
  });

  it('3 views × 2 sides: each view stands where its choice says, the others keep their default', () => {
    for (const view of PANEL_SIDE_VIEWS) {
      for (const edge of ['left', 'right'] as const) {
        expect(sideEdge('selection', view, { [view]: edge })).toBe(edge);
        for (const other of PANEL_SIDE_VIEWS.filter((v) => v !== view)) expect(sideEdge('selection', other, { [view]: edge })).toBe(PANEL_SIDE_DEFAULTS[other]);
      }
    }
  });

  it('the library („Editor & Dateien“, persistent) stays on the left whatever is chosen', () => {
    const all = { board: 'right', calendar: 'right', canvas: 'right' } as const;
    for (const view of VIEW_KEYS) expect(sideEdge('persistent', view, all)).toBe('left');
    expect(sideEdge('selection', 'library', all)).toBe('left');
    expect(isPanelSideView('library')).toBe(false);
  });
});

describe('the flag values (requirement 1)', () => {
  it('one key per view (r14-tp2: the day plan’s appended)', () => {
    expect(PANEL_SIDE_VIEWS.map(panelSideFlag)).toEqual(['view.panelSide.board', 'view.panelSide.calendar', 'view.panelSide.canvas', 'view.panelSide.dayplan']);
  });

  it('absent → the default of the view', () => {
    for (const view of PANEL_SIDE_VIEWS) expect(panelSideFromFlag(undefined, view)).toBe(PANEL_SIDE_DEFAULTS[view]);
  });

  it('invalid (empty, another word, a German name, a number) → the default', () => {
    for (const raw of ['', 'oben', 'links', 'rechts', '1', 'LEFT']) {
      expect(panelSideFromFlag(raw, 'board')).toBe('left');
      expect(panelSideFromFlag(raw, 'calendar')).toBe('right');
    }
  });

  it('„left“ → left, „right“ → right, in every view; the value written is the side itself', () => {
    for (const view of PANEL_SIDE_VIEWS) {
      expect(panelSideFromFlag('left', view)).toBe('left');
      expect(panelSideFromFlag('right', view)).toBe('right');
    }
    expect(panelSideFlagValue('left')).toBe('left');
    expect(panelSideFlagValue('right')).toBe('right');
  });

  it('start value: a valid flag is the device’s own and wins over the switch; without one the switch, else the default', () => {
    expect(panelSideStart('left', { calendar: 'right' }, 'calendar')).toEqual({ edge: 'left', own: true });
    expect(panelSideStart(undefined, { board: 'right' }, 'board')).toEqual({ edge: 'right', own: false });
    expect(panelSideStart('quer', { board: 'right' }, 'board')).toEqual({ edge: 'right', own: false });
    expect(panelSideStart(undefined, { board: 'right' }, 'canvas')).toEqual({ edge: 'right', own: false });
    expect(panelSideStart(undefined, null, 'board')).toEqual({ edge: 'left', own: false });
  });
});

describe('the test switch __APP_PANEL_SIDE__ (requirement 2)', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[PANEL_SIDE_SWITCH];
  });

  it('an object per view; German names of views and sides; unknown ones are left out; nothing named → null', () => {
    expect(panelSidesFrom({ board: 'right' })).toEqual({ board: 'right' });
    expect(panelSidesFrom({ kalender: 'links', Pinnwand: 'LINKS', board: 'rechts' })).toEqual({ calendar: 'left', canvas: 'left', board: 'right' });
    expect(panelSidesFrom({ board: 'oben', bibliothek: 'right' })).toBeNull();
    expect(panelSidesFrom('board=right')).toBeNull();
    expect(panelSidesFrom(undefined)).toBeNull();
    expect(sideOf('rechts')).toBe('right');
    expect(sideOf(1)).toBeUndefined();
  });

  it('read from the global: absent → null', () => {
    expect(panelSideSwitch({})).toBeNull();
    expect(panelSideSwitch({ [PANEL_SIDE_SWITCH]: { calendar: 'left' } })).toEqual({ calendar: 'left' });
  });
});

describe('panelSidePref: the device’s choice in the flag store (requirement 2)', () => {
  beforeEach(() => {
    repo.flags.clear();
    repo.fail = false;
    repo.readFlag.mockClear();
    repo.writeFlag.mockClear();
    resetPanelSidePrefForTests();
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[PANEL_SIDE_SWITCH];
  });

  // r14-tp2 (TP-E10): four views since the day plan's details (L-78; before „all three views“)
  it('not read yet: the defaults, not loaded (StoreBoot waits); read once for all four views', async () => {
    expect(usePanelSidePref.getState()).toEqual({ sides: PANEL_SIDE_DEFAULTS, loaded: false });
    await Promise.all([loadPanelSidePref(), loadPanelSidePref()]);
    expect(usePanelSidePref.getState()).toEqual({ sides: PANEL_SIDE_DEFAULTS, loaded: true });
    expect(repo.readFlag).toHaveBeenCalledTimes(4);
    expect(repo.writeFlag).not.toHaveBeenCalled();
  });

  it('stored choices stand from the start; the switch gives only views without one', async () => {
    repo.flags.set('view.panelSide.board', 'right');
    repo.flags.set('view.panelSide.canvas', 'left');
    repo.flags.set('view.panelSide.dayplan', 'left');
    (globalThis as Record<string, unknown>)[PANEL_SIDE_SWITCH] = { board: 'left', calendar: 'left' };
    await loadPanelSidePref();
    expect(sides()).toEqual({ board: 'right', calendar: 'left', canvas: 'left', dayplan: 'left' });
    expect(selectionEdgeNow('dayplan')).toBe('left');
    expect(selectionEdgeNow('board')).toBe('right');
    expect(selectionEdgeNow('library')).toBe('left');
    expect(repo.writeFlag).not.toHaveBeenCalled();
  });

  it('a choice in the app acts at once, is written and wins over a read still running', async () => {
    repo.flags.set('view.panelSide.board', 'left');
    const reading = loadPanelSidePref();
    setPanelSide('board', 'right');
    expect(sides().board).toBe('right');
    await reading;
    expect(sides().board).toBe('right');
    expect(repo.flags.get('view.panelSide.board')).toBe('right');
  });

  it('a rebuild of the data set writes the device’s own choices again – not the switch’s values', async () => {
    repo.flags.set('view.panelSide.calendar', 'left');
    (globalThis as Record<string, unknown>)[PANEL_SIDE_SWITCH] = { board: 'right' };
    await loadPanelSidePref();
    setPanelSide('canvas', 'left');
    repo.flags.clear();
    for (const fn of repo.rebuilt) fn();
    await Promise.resolve();
    expect(Object.fromEntries(repo.flags)).toEqual({ 'view.panelSide.calendar': 'left', 'view.panelSide.canvas': 'left' });
  });

  it('a failed read: the defaults, loaded (the start never fails for it)', async () => {
    repo.fail = true;
    await loadPanelSidePref();
    expect(usePanelSidePref.getState()).toEqual({ sides: PANEL_SIDE_DEFAULTS, loaded: true });
  });
});
