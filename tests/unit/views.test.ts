// View register (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 1 and 5): the table and its derivations, the history grace
// period of selectionFromUrlAllowed and the view switch the store waits for (showView). Runs in node without any mock of
// expo-router or lucide-react-native – the register imports neither.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIEW_KEYS } from '../../src/core/domain/types';
import {
  currentView,
  HISTORY_SELECTION_GRACE_MS,
  noteActiveView,
  noteHistorySwitch,
  selectionFromUrlAllowed,
  setViewNavigator,
  showView,
  VIEW_LABEL,
  VIEW_OF_PATH,
  VIEW_OF_ROUTE,
  VIEW_PATH,
  VIEW_SWITCH_TIMEOUT_MS,
  viewOfPath,
  VIEWS,
} from '../../src/ui/app/views';

afterEach(() => {
  setViewNavigator(undefined);
  vi.useRealTimers();
});

describe('view register', () => {
  // r13-gk3 (Robin N187, SPEZ N187 §5): five views – the day plan first, „Markdown-Editor“ instead of „Editor & Dateien“; the four
  // keys of C-E1 keep their values (stored undo entries), `/` stays the week board and /dateien its address.
  // r14-gf7 (Robin N214-9 „Wochenboard und Kalender tauschen bitte im Menü oben“): the week board before the calendar.
  // r14-ro (Robin N262 „Tagesplan und Kalender tauschen, das ist logischer … Kalender will man dennoch eher links haben … Das
  // Wochenboard ist halt so in der Mitte“; überholt: N214-9's order): Kalender · Wochenboard · Tagesplan; keys, routes and the start
  // (`/`, the week board, R5-E2) stay.
  // r14-ph (ME20, ADR 0025; Robin N314 „eine Comes Later“): a sixth view at the end – key `photos`, address /fotos, „Fotos“
  it('lists the six views in topbar order with the fixed keys of C-E1, the day plan and the photos page', () => {
    expect(VIEW_KEYS).toEqual(['calendar', 'board', 'dayplan', 'canvas', 'library', 'photos']);
    expect(VIEWS.map((v) => [v.key, v.routeName, v.path, v.label])).toEqual([
      ['calendar', 'calendar', '/calendar', 'Kalender'],
      ['board', 'index', '/', 'Wochenboard'],
      ['dayplan', 'tagesplan', '/tagesplan', 'Tagesplan'],
      ['canvas', 'pinnwand', '/pinnwand', 'Pinnwand'],
      // r14-ze (N315): „Markdown“ – the address /dateien and the key stay
      ['library', 'dateien', '/dateien', 'Markdown'],
      ['photos', 'fotos', '/fotos', 'Fotos'],
    ]);
    // the start stays the week board, whatever stands first in the bar
    expect(VIEW_OF_PATH['/']).toBe('board');
    expect(VIEW_OF_ROUTE.index).toBe('board');
  });

  it('derives path, label and the two reverse lookups from the one table', () => {
    for (const v of VIEWS) {
      expect(VIEW_PATH[v.key]).toBe(v.path);
      expect(VIEW_LABEL[v.key]).toBe(v.label);
      expect(VIEW_OF_PATH[v.path]).toBe(v.key);
      expect(VIEW_OF_ROUTE[v.routeName]).toBe(v.key);
      expect(viewOfPath(v.path)).toBe(v.key);
    }
    expect(new Set(VIEWS.map((v) => v.path)).size).toBe(VIEWS.length);
    expect(new Set(VIEWS.map((v) => v.routeName)).size).toBe(VIEWS.length);
  });

  it('knows no view for routes on top, unknown addresses and prototype keys', () => {
    for (const path of ['/settings', '/item/x', '/gibts-nicht', '', 'constructor', 'toString', '__proto__']) expect(viewOfPath(path)).toBeUndefined();
    expect(VIEW_OF_ROUTE['settings']).toBeUndefined();
    expect(VIEW_OF_ROUTE['hasOwnProperty']).toBeUndefined();
  });
});

describe('selection from the address after browser back/forward', () => {
  it('is allowed without a history switch and again once the grace period has passed', () => {
    expect(selectionFromUrlAllowed(0)).toBe(true);
    noteHistorySwitch(10_000);
    expect(selectionFromUrlAllowed(10_000)).toBe(false);
    expect(selectionFromUrlAllowed(10_000 + HISTORY_SELECTION_GRACE_MS)).toBe(false);
    expect(selectionFromUrlAllowed(10_000 + HISTORY_SELECTION_GRACE_MS + 1)).toBe(true);
  });
});

describe('showView (undo and redo across views, C-E2)', () => {
  it('switches nothing before a scene showed or without a navigator', async () => {
    const nav = vi.fn();
    expect(currentView()).toBeNull();
    setViewNavigator(nav);
    await expect(showView('canvas')).resolves.toBe(false); // no scene yet
    setViewNavigator(undefined);
    noteActiveView('board');
    await expect(showView('canvas')).resolves.toBe(false); // no navigator (Vitest store tests)
    expect(nav).not.toHaveBeenCalled();
  });

  it('does not navigate when the view is visible already', async () => {
    const nav = vi.fn();
    setViewNavigator(nav);
    noteActiveView('calendar');
    await expect(showView('calendar')).resolves.toBe(false);
    expect(nav).not.toHaveBeenCalled();
  });

  it('navigates and resolves once the target scene has noted itself – not before', async () => {
    const order: string[] = [];
    setViewNavigator((view) => {
      order.push(`navigate ${view}`);
      setTimeout(() => {
        order.push('scene');
        noteActiveView(view);
      }, 5);
    });
    noteActiveView('canvas');
    const done = showView('board').then((switched) => order.push(`resolved ${switched}`));
    noteActiveView('calendar'); // another scene noting itself does not end the wait
    await done;
    expect(order).toEqual(['navigate board', 'scene', 'resolved true']);
    expect(currentView()).toBe('board');
  });

  it('goes on after VIEW_SWITCH_TIMEOUT_MS when the scene never notes itself', async () => {
    vi.useFakeTimers();
    setViewNavigator(() => undefined);
    noteActiveView('library');
    let switched: boolean | undefined;
    void showView('board').then((s) => (switched = s));
    await vi.advanceTimersByTimeAsync(VIEW_SWITCH_TIMEOUT_MS - 1);
    expect(switched).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(switched).toBe(true);
  });
});
