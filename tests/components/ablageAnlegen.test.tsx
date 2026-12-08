// Tasks and categories from the calendar's tray in the iOS app (r14-kr2, Auftrag runde14-1.0.2-teil-d Paket KR2 Abnahme (b), E57;
// Robin N310 to N211; jest-expo renders as iOS, the real store over fake-indexeddb):
// - one tap on „+ Aufgabe“ makes exactly one task in this column and the tray's week – a column with elements and one without, beside
//   the grid (iPad across) and in the drawer (iPad upright, iPhone); the button stands there without a tap that only shows it
// - r14-kg2 (ME16, Robin N319): „+ Kategorie“ puts a field in place of the line (44 px at the touch); Enter makes the category in this
//   column with the toast „Kategorie „Reise“ in „<Spalte>“ angelegt“, the same name (case aside) makes none – „… gibt es schon“; no
//   window, nothing makes a column (überholt: „Kategorien …“ with the column's window beside the tray or as the sheet)
// What Jest cannot show – the finger, the keyboard over the new title – is in tests/HANDTESTS.md (H-185).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet, View, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ownLabels } from '@/core/domain/labels';
import { isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import { precisionOf } from '@/core/domain/placement';
import type { Column, Item } from '@/core/domain/types';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { useTopbarInline } from '@/ui/app/topbarInline';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('calendar'), switchView: () => undefined, goToItem: () => undefined };
});
jest.mock('@/ui/common/keyboardInset', () => ({ useKeyboardInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});

const WEEK = isoWeekOf(todayLocal(new Date()));
/** The tray beside the grid at the iPad held across; the drawer upright and on the phone. */
const BAR = { name: 'iPad quer (daneben)', width: 1366, height: 1024, view: 'week', drawer: false } as const;
const DRAWER = { name: 'iPad hoch (Schublade)', width: 820, height: 1180, view: 'week', drawer: true } as const;
const PHONE = { name: 'iPhone (Schublade)', width: 390, height: 844, view: '3day', drawer: true } as const;
type Format = typeof BAR | typeof DRAWER | typeof PHONE;

const original = Dimensions.get('window');
const state = () => useAppStore.getState();
const inTray = (i: Item) => i.week === WEEK && precisionOf(i) === 0;
const trayItems = (columnId: string) => Object.values(state().items).filter((i) => inTray(i) && i.columnId === columnId);
const name = (c: Column) => `Aufgabe in ${c.name} anlegen`;
const labelsName = (c: Column) => `Kategorie in ${c.name} anlegen`;

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** The phone's bar draws the view's lead – the tray's handle (as Topbar does). */
function Lead() {
  const lead = useTopbarInline((s) => s.leads.calendar);
  return <>{lead?.node ?? null}</>;
}

/** The calendar at a format with the tray open. */
async function show(f: Format): Promise<void> {
  Dimensions.set({ window: { width: f.width, height: f.height, scale: 2, fontScale: 1 }, screen: { width: f.width, height: f.height, scale: 2, fontScale: 1 } });
  calendarMemory.chosen = undefined;
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DragProvider>
        <ThemeProvider>
          <Lead />
          <Calendar onSelect={() => undefined} startView={f.view} areaWidth={f.width} areaTargetWidth={f.width} />
        </ThemeProvider>
      </DragProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  if (f.drawer) {
    await act(async () => fireEvent.press(screen.getAllByRole('button', { name: /^Ablage ausklappen/ })[0]));
    await settle();
  }
}

/** The seed's columns: the first keeps elements in the tray, the last has none. */
function columns(): { filled: Column; empty: Column } {
  const list = [...state().columns].sort((a, b) => a.order - b.order);
  return { filled: list[0], empty: list[list.length - 1] };
}

beforeAll(async () => {
  // Jest has no layout: every view answers with the bar's rectangle (the window beside the tray is placed with it)
  jest.spyOn(View.prototype as unknown as { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void }, 'measureInWindow').mockImplementation((cb) => cb(0, 120, 248, 800));
  setRepositoryForTests(createRepository(createDb('ablage-anlegen')));
  await act(async () => {
    await state().init();
    await state().loadSeed({ seed: 42, weeks: 2, cols: 4, perCell: 2 });
  });
});

beforeEach(async () => {
  await act(async () => {
    const { filled, empty } = columns();
    for (const i of trayItems(empty.id)) await state().deleteItem(i.id);
    if (trayItems(filled.id).length === 0) await state().createItem({ columnId: filled.id, title: 'Steuer machen', week: WEEK });
    await writesSettled();
    state().select(undefined);
  });
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('r14-kr2, r14-kg2: „+ Aufgabe“ and „+ Kategorie“ in the tray natively (E57, ME16)', () => {
  for (const f of [BAR, DRAWER, PHONE]) {
    it(`${f.name}: one tap on „+ Aufgabe“ makes exactly one task in this column and week – filled and empty column`, async () => {
      for (const kind of ['filled', 'empty'] as const) {
        await show(f);
        const column = columns()[kind];
        const before = new Set(Object.keys(state().items));
        const button = screen.getByLabelText(name(column), HIDDEN);
        // the button is 44 px high and no ancestor of its own hides it
        expect((StyleSheet.flatten(button.props.style as ViewStyle) as ViewStyle).minHeight).toBe(44);
        await act(async () => fireEvent.press(button));
        await act(async () => {
          await writesSettled();
        });
        const fresh = Object.values(state().items).filter((i) => !before.has(i.id));
        expect(fresh).toHaveLength(1);
        expect(fresh[0]).toMatchObject({ columnId: column.id, week: WEEK });
        expect(fresh[0].date).toBeUndefined();
        await act(async () => {
          await state().deleteItem(fresh[0].id);
          await writesSettled();
        });
        await cleanup();
      }
    });

    // r14-kg2 (ME16; Robin N319 „Anlegen. Das ist eh dasselbe.“): „+ Kategorie“ makes the category in a field of the group itself –
    // no window any more (überholt: „Kategorien …“ with the column's window, r14-kr2 E57 (2))
    it(`${f.name}: „+ Kategorie“ opens a field in place of the line; Enter makes the category in this column, the same name no second; no window, no new column`, async () => {
      await show(f);
      const { filled, empty } = columns();
      const known = state().columns.map((c) => c.id);
      for (const column of [filled, empty]) {
        const add = screen.getByLabelText(labelsName(column), HIDDEN);
        expect((StyleSheet.flatten(add.props.style as ViewStyle) as ViewStyle).minHeight).toBe(44);
        await act(async () => fireEvent.press(add));
        await settle();
        // the field stands where the line stood: no „+ Aufgabe“ of this group meanwhile, no window
        expect(screen.queryAllByLabelText(name(column), HIDDEN)).toHaveLength(0);
        expect(screen.queryAllByText(/^(Kategorien|Fächer) · /, HIDDEN)).toHaveLength(0);
        const field = screen.getByLabelText('Name der neuen Kategorie', HIDDEN);
        const labels = ownLabels(state().labels.values(), column.id).length;
        // a name of its own per format (the database stays between them)
        const word = `Reise ${f.width}`;
        await act(async () => fireEvent.changeText(field, word));
        await act(async () => fireEvent(field, 'submitEditing'));
        await act(async () => {
          await writesSettled();
        });
        expect(ownLabels(state().labels.values(), column.id)).toHaveLength(labels + 1);
        expect(state().toast?.text).toBe(`Kategorie „${word}“ in „${column.name}“ angelegt`);
        await settle();
        // the line is back; the same name again (case aside) makes none and says so
        await act(async () => fireEvent.press(screen.getByLabelText(labelsName(column), HIDDEN)));
        await settle();
        const again = screen.getByLabelText('Name der neuen Kategorie', HIDDEN);
        await act(async () => fireEvent.changeText(again, word.toLowerCase()));
        await act(async () => fireEvent(again, 'submitEditing'));
        await act(async () => {
          await writesSettled();
        });
        expect(ownLabels(state().labels.values(), column.id)).toHaveLength(labels + 1);
        expect(state().toast?.text).toBe(`Kategorie „${word}“ gibt es schon`);
        await settle();
      }
      expect(state().columns.map((c) => c.id)).toEqual(known);
      await cleanup();
    });
  }

  it('a column without elements stands after the filled ones; no button of the tray makes a column', async () => {
    await show(BAR);
    const order = screen.getAllByLabelText(/^Aufgabe in .+ anlegen$/, HIDDEN).map((b) => String(b.props.accessibilityLabel).replace(/^Aufgabe in (.+) anlegen$/, '$1'));
    const { empty } = columns();
    const shown = [...state().columns].sort((a, b) => a.order - b.order);
    const want = [...shown.filter((c) => trayItems(c.id).length > 0), ...shown.filter((c) => trayItems(c.id).length === 0)].map((c) => c.name);
    expect(order).toEqual(want);
    expect(order[order.length - 1]).toBe(empty.name);
    expect(screen.queryAllByLabelText(/Spalte (anlegen|hinzufügen)|Neue Spalte/, HIDDEN)).toHaveLength(0);
    expect(screen.queryAllByText(/Neue Spalte|\+ ?Spalte/, HIDDEN)).toHaveLength(0);
    await cleanup();
  });
});
