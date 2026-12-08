// Kalender-Tastatur (KAL-07, Plan §3.1 Tastatur-Zeile, §6.4): Belegung calendarKeyboardCommand (← / → blättern, T = heute,
// 1 / 3 / 7 = Tag / 3 Tage / Woche nur, wo die Ansicht wählbar ist) und der Modul-Store, über den der Kalender die Befehle
// bekommt (anmelden, abmelden, der zuletzt angemeldete gewinnt, nicht wählbare Ansicht bleibt unbehandelt).

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  acceptStepKey,
  CALENDAR_REPEAT_MS,
  type CalendarCommand,
  type CalendarCommandTarget,
  calendarCommandMode,
  calendarCommandSubscribers,
  calendarKeyboardCommand,
  type CalendarRouteMode,
  type CalendarView,
  calendarViewsFor,
  emitCalendarCommand,
  subscribeCalendarCommands,
} from '../../src/ui/calendar/calendarCommands';
import { keyboardCommand, type KeyLike } from '../../src/ui/state/appStore';

// vi.mock wird von Vitest vor die Importe gehoben (der Store zieht sonst expo-crypto samt React Native)
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

function key(k: string, mods: Partial<KeyLike> = {}): KeyLike {
  return { key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}

describe('calendarKeyboardCommand: Belegung', () => {
  it('← / → blättern (auch gehalten), T springt zu heute (auch mit Feststelltaste)', () => {
    for (const mode of ['week', 'day'] as const) {
      expect(calendarKeyboardCommand(key('ArrowLeft'), mode)).toEqual({ kind: 'step', dir: -1 });
      expect(calendarKeyboardCommand(key('ArrowRight'), mode)).toEqual({ kind: 'step', dir: 1 });
      expect(calendarKeyboardCommand(key('ArrowRight', { repeat: true }), mode)).toEqual({ kind: 'step', dir: 1 });
      expect(calendarKeyboardCommand(key('t'), mode)).toEqual({ kind: 'today' });
      expect(calendarKeyboardCommand(key('T'), mode)).toEqual({ kind: 'today' });
    }
  });

  // r14-ka1 (E14, Robin N235 Frage 1 „Woche“; L-78): the week in every format – until then 7 did nothing on the phone
  it('1 / 3 / 7 choose the view in every format, the phone included (E14)', () => {
    expect(calendarKeyboardCommand(key('1'), 'week')).toEqual({ kind: 'view', view: 'day' });
    expect(calendarKeyboardCommand(key('3'), 'week')).toEqual({ kind: 'view', view: '3day' });
    expect(calendarKeyboardCommand(key('7'), 'week')).toEqual({ kind: 'view', view: 'week' });
    expect(calendarKeyboardCommand(key('1'), 'day')).toEqual({ kind: 'view', view: 'day' });
    expect(calendarKeyboardCommand(key('3'), 'day')).toEqual({ kind: 'view', view: '3day' });
    expect(calendarKeyboardCommand(key('7'), 'day')).toEqual({ kind: 'view', view: 'week' });
    expect(calendarViewsFor('week')).toEqual(['day', '3day', 'week']);
    expect(calendarViewsFor('day')).toEqual(['day', '3day', 'week']);
  });

  it('mit Strg, Cmd, Alt oder Umschalt nichts: Verschieben, Browser-Zurück, Markieren und Systemkürzel bleiben frei', () => {
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { ctrlKey: true, shiftKey: true }]) {
      for (const k of ['ArrowLeft', 'ArrowRight', 't', 'T', '1', '3', '7']) expect(calendarKeyboardCommand(key(k, mods), 'week'), `${k} ${JSON.stringify(mods)}`).toBeUndefined();
    }
  });

  it('gehaltene Buchstaben und Ziffern wiederholen nichts; andere Tasten sind frei', () => {
    for (const k of ['t', '1', '3', '7']) expect(calendarKeyboardCommand(key(k, { repeat: true }), 'week')).toBeUndefined();
    for (const k of ['ArrowUp', 'ArrowDown', '2', '4', '5', '0', 'w', 'd', 'h', 'Enter', ' ', 'Escape', 'Delete', 'Backspace', 'Home', 'PageDown']) {
      expect(calendarKeyboardCommand(key(k), 'week'), k).toBeUndefined();
    }
  });

  it('keine Überschneidung mit keyboardCommand: jede Kalender-Taste ist dort ohne Heben frei', () => {
    const keys = ['ArrowLeft', 'ArrowRight', 't', 'T', '1', '3', '7'];
    for (const k of keys) {
      expect(calendarKeyboardCommand(key(k), 'week'), k).toBeDefined();
      expect(keyboardCommand(key(k), false), k).toBeUndefined();
    }
    // Enter, Entf, Esc und Strg/Cmd+Z bleiben bei keyboardCommand
    expect(keyboardCommand(key('Enter'), false)).toEqual({ kind: 'open' });
    expect(keyboardCommand(key('Delete'), false)).toEqual({ kind: 'delete' });
    expect(keyboardCommand(key('Escape'), false)).toEqual({ kind: 'escape' });
    expect(keyboardCommand(key('z', { ctrlKey: true }), false)).toEqual({ kind: 'undo' });
  });
});

describe('acceptStepKey: Takt gehaltener Pfeile', () => {
  it('einzelne Drücke gelten immer, auch dicht hintereinander; eine Wiederholung ohne vorigen Schritt auch', () => {
    expect(acceptStepKey(false, undefined, 0)).toBe(true);
    expect(acceptStepKey(false, 1000, 1001)).toBe(true);
    expect(acceptStepKey(true, undefined, 500)).toBe(true);
  });

  it('Wiederholung: erst CALENDAR_REPEAT_MS nach dem letzten Schritt wieder einer', () => {
    // gemessen (Befund Runde 11): unter 100 ms Abstand gingen Schritte verloren
    expect(CALENDAR_REPEAT_MS).toBe(150);
    expect(acceptStepKey(true, 1000, 1000 + CALENDAR_REPEAT_MS - 1)).toBe(false);
    expect(acceptStepKey(true, 1000, 1000 + CALENDAR_REPEAT_MS)).toBe(true);
  });

  it('gehalten wie am System (erster Druck, 500 ms Pause, dann alle 33 ms): 5 Schritte statt 17', () => {
    const stamps = [0, ...Array.from({ length: 16 }, (_, i) => 500 + 33 * i)];
    let last: number | undefined;
    const taken: number[] = [];
    stamps.forEach((t, i) => {
      if (!acceptStepKey(i > 0, last, t)) return;
      taken.push(t);
      last = t;
    });
    expect(taken).toEqual([0, 500, 665, 830, 995]);
  });
});

describe('Befehlsweg zum Kalender (Modul-Store)', () => {
  const offs: (() => void)[] = [];
  afterEach(() => {
    while (offs.length) offs.pop()!();
  });

  function calendar(mode: CalendarRouteMode): { target: CalendarCommandTarget; log: string[] } {
    const log: string[] = [];
    const target: CalendarCommandTarget = {
      mode,
      step: (dir) => log.push(`step ${dir}`),
      today: () => log.push('today'),
      setView: (view: CalendarView) => log.push(`view ${view}`),
    };
    return { target, log };
  }

  it('ohne angemeldeten Kalender: nichts ausgeführt, keine Grundansicht', () => {
    expect(calendarCommandSubscribers()).toBe(0);
    expect(calendarCommandMode()).toBeUndefined();
    expect(emitCalendarCommand({ kind: 'today' })).toBe(false);
  });

  it('Befehle erreichen den angemeldeten Kalender; die Abmeldung beendet das', () => {
    const { target, log } = calendar('week');
    const off = subscribeCalendarCommands(target);
    expect(calendarCommandMode()).toBe('week');
    const cmds: CalendarCommand[] = [{ kind: 'step', dir: 1 }, { kind: 'step', dir: -1 }, { kind: 'today' }, { kind: 'view', view: 'week' }, { kind: 'view', view: 'day' }];
    for (const c of cmds) expect(emitCalendarCommand(c)).toBe(true);
    expect(log).toEqual(['step 1', 'step -1', 'today', 'view week', 'view day']);
    off();
    expect(calendarCommandSubscribers()).toBe(0);
    expect(emitCalendarCommand({ kind: 'step', dir: 1 })).toBe(false);
    expect(log).toHaveLength(5);
    off(); // doppelt abmelden schadet nicht
    expect(calendarCommandSubscribers()).toBe(0);
  });

  // r14-ka1 (E14, L-78): until then the week was not selectable on the phone and the command stayed undone
  it('phone (route mode day): the week is selectable too (E14)', () => {
    const { target, log } = calendar('day');
    offs.push(subscribeCalendarCommands(target));
    expect(emitCalendarCommand({ kind: 'view', view: 'week' })).toBe(true);
    expect(emitCalendarCommand({ kind: 'view', view: '3day' })).toBe(true);
    expect(log).toEqual(['view week', 'view 3day']);
  });

  it('zwei Anmeldungen: der zuletzt angemeldete Kalender bekommt die Befehle, nach seiner Abmeldung wieder der erste', () => {
    const first = calendar('week');
    const second = calendar('day');
    offs.push(subscribeCalendarCommands(first.target));
    const offSecond = subscribeCalendarCommands(second.target);
    expect(calendarCommandSubscribers()).toBe(2);
    expect(calendarCommandMode()).toBe('day');
    emitCalendarCommand({ kind: 'today' });
    expect(second.log).toEqual(['today']);
    expect(first.log).toEqual([]);
    offSecond();
    expect(calendarCommandMode()).toBe('week');
    emitCalendarCommand({ kind: 'step', dir: -1 });
    expect(first.log).toEqual(['step -1']);
  });

  it('dasselbe Ziel zweimal angemeldet: jede Abmeldung nimmt genau ihre Anmeldung zurück (Effekt im Strict Mode)', () => {
    const { target, log } = calendar('week');
    const offA = subscribeCalendarCommands(target);
    const offB = subscribeCalendarCommands(target);
    offA();
    expect(calendarCommandSubscribers()).toBe(1);
    expect(emitCalendarCommand({ kind: 'today' })).toBe(true);
    offB();
    expect(calendarCommandSubscribers()).toBe(0);
    expect(log).toEqual(['today']);
  });
});
