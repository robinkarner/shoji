// The calendar's detail card in the form of the details in the iOS app (r14-kg2, Auftrag runde14-1.1-marke-2 Paket KG2, ME14; Robin N319
// „wieso so ein krasser Unterschied zwischen Handy und normal … Warum habe ich da keine Trenner?“; jest-expo renders as iOS, the real
// store over fake-indexeddb, the iPad held across):
// - the order: title, short note, „Erledigt“ in the same top row, then Spalte, Stufe, KATEGORIE, Tag, Zeitangabe, Dauer, Wiederholen,
//   Dokumente (only with documents), AKTIONEN – one build for a task, an appointment and a series' week item
// - „Erledigt“ (an appointment „Termin“) right in the top row with its circle or sign, its target 44 px
// - the lines in borderStrong: over Stufe, KATEGORIE, Tag, Zeitangabe and AKTIONEN (without Stufe one less)
// - a routine's week line stands in the row „Wiederholen“ under the rule, before „Ändern …“
// What Jest cannot show – the place on the screen, the heights – is in tests/web/detailkarte-form.spec.ts and the hand test list.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet, View, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { addDays, isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import { defaultStages } from '@/core/domain/stages';
import type { Column, Item } from '@/core/domain/types';
import { templatePattern } from '@/core/recurrence/templates';
import { newId } from '@/platform/ids';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { PALETTES } from '@/ui/theme/tokens';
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

const TODAY = todayLocal(new Date());
const WEEK = isoWeekOf(TODAY);
const original = Dimensions.get('window');
const state = () => useAppStore.getState();
/** The form's names and headings in the order they stand (the eyebrows are upper case). */
const NAMES = /^(Spalte|Stufe|Fach|KATEGORIE|Tag|Zeitangabe|Dauer|Wiederholen|Dokumente|AKTIONEN)$/;
const STRONG = new Set([PALETTES.lite.borderStrong, PALETTES.deep.borderStrong]);

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

let stages: Column;
let plain: Column;

beforeAll(async () => {
  Dimensions.set({ window: { width: 1366, height: 1024, scale: 2, fontScale: 1 }, screen: { width: 1366, height: 1024, scale: 2, fontScale: 1 } });
  jest.spyOn(View.prototype as unknown as { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void }, 'measureInWindow').mockImplementation((cb) => cb(0, 120, 360, 600));
  setRepositoryForTests(createRepository(createDb('detailkarte-form')));
  await act(async () => {
    await state().init();
    await state().loadSeed({ seed: 42, weeks: 2, cols: 4, perCell: 1 });
    const list = [...state().columns].sort((a, b) => a.order - b.order);
    await state().setColumnSlots(list[0].id, defaultStages(newId), 'Stufen', 'stages');
    await state().createLabel(list[0].id, { name: 'Fotobuch' });
    await state().createLabel(list[0].id, { name: 'Skiurlaub' });
    await writesSettled();
  });
  const list = [...state().columns].sort((a, b) => a.order - b.order);
  stages = list[0];
  plain = list[2];
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

/** The calendar with `item`'s card open (the panel closed: the selection shows as the card). */
async function cardOf(item: Item): Promise<void> {
  calendarMemory.chosen = undefined;
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DragProvider>
        <ThemeProvider>
          <Calendar onSelect={() => undefined} startView="week" areaWidth={1366} areaTargetWidth={1366} />
        </ThemeProvider>
      </DragProvider>
    </GestureHandlerRootView>,
  );
  await act(async () => state().select(item.id));
  await settle();
}

async function make(partial: Partial<Item> & Pick<Item, 'title' | 'columnId'>): Promise<Item> {
  let made: Item | undefined;
  await act(async () => {
    made = await state().createItem({ week: WEEK, date: addDays(TODAY, 0), ...partial });
    await writesSettled();
  });
  return made!;
}

/** The card itself (its name „Details: <Titel>“; natively RN has no role „dialog“ to query). */
const theCard = () => screen.getByLabelText(/^Details: /, HIDDEN);
/** The card's names in their order (only in the card: the calendar's head has „Tag“ too). */
const names = () =>
  within(theCard())
    .getAllByText(NAMES, HIDDEN)
    .map((t) => String(t.props.children));

/** The card's lines: views of the card with a top border in borderStrong. */
type Node = { type: unknown; props: { style?: unknown }; children: (Node | string)[] };
function strongLines(): number {
  let n = 0;
  const walk = (node: Node) => {
    if (typeof node.type === 'string') {
      const s = StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle | undefined;
      if (s && (s.borderTopWidth ?? 0) >= 1 && STRONG.has(String(s.borderTopColor))) n += 1;
    }
    for (const c of node.children ?? []) if (typeof c !== 'string') walk(c);
  };
  walk(theCard() as unknown as Node);
  return n;
}

describe('r14-kg2: the detail card in the details’ form natively (ME14)', () => {
  it('a task with a stage and two categories: the order of the details, „Erledigt“ in the top row, five lines', async () => {
    const item = await make({ title: 'Texte schreiben', columnId: stages.id, slotId: stages.slots?.[0]?.id });
    await cardOf(item);
    expect(names()).toEqual(['Spalte', 'Stufe', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Dauer', 'Wiederholen', 'AKTIONEN']);
    // title, then „Erledigt“ – both before the first name: the top row
    const all = screen.getAllByText(/^(Texte schreiben|Erledigt|Spalte)$/, HIDDEN).map((t) => String(t.props.children));
    expect(all.filter((t) => t !== 'Texte schreiben' || all.indexOf(t) === all.lastIndexOf(t))).toEqual(expect.arrayContaining(['Erledigt', 'Spalte']));
    expect(all.indexOf('Erledigt')).toBeLessThan(all.indexOf('Spalte'));
    // the circle beside „Erledigt“, its target 44 px at the touch
    const box = screen.getByRole('checkbox', HIDDEN);
    expect((StyleSheet.flatten(box.props.style as ViewStyle) as ViewStyle).width).toBe(44);
    expect(strongLines()).toBe(5);
    // the categories as chips with „+“ last, „Ohne“ first
    expect(screen.getByLabelText('Kategorie: Fotobuch', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Neue Kategorie', HIDDEN)).toBeTruthy();
    expect(screen.queryAllByText(/^\+ ?\S/, HIDDEN)).toHaveLength(0);
    await cleanup();
  });

  it('an appointment in a column without stages: „Termin“ in the top row, no row „Stufe“, four lines, no „Dauer“ with a clock time', async () => {
    const item = await make({ title: 'Kundentermin', columnId: plain.id, start: '14:00', end: '15:00', kind: 'event' });
    await cardOf(item);
    expect(names()).toEqual(['Spalte', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Wiederholen', 'AKTIONEN']);
    expect(screen.getAllByText('Termin', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Erledigt', HIDDEN)).toHaveLength(0);
    expect(strongLines()).toBe(4);
    await cleanup();
  });

  it('a series’ week item: the rule, then „Ändern …“ and the item menu’s rows under each other in the row „Wiederholen“', async () => {
    const item = await make({ title: 'Wocheneinkauf', columnId: plain.id, start: '10:00', end: '11:00' });
    await act(async () => {
      await state().createRecurrence(item.id, templatePattern('weekly', TODAY));
      await writesSettled();
    });
    const week = Object.values(state().items).find((i) => i.recurrenceId && i.title === 'Wocheneinkauf' && i.week === WEEK);
    expect(week).toBeDefined();
    await cardOf(week!);
    expect(names()).toEqual(['Spalte', 'KATEGORIE', 'Tag', 'Zeitangabe', 'Wiederholen', 'AKTIONEN']);
    // „Ändern …“ and the rows of a week item under the rule, in the row „Wiederholen“ (before the line of „AKTIONEN“)
    const change = screen.getByLabelText('Wiederholung bearbeiten …', HIDDEN);
    const rows = screen.getAllByText(/^(Ändern …|Diesen Tag auslassen|Diese Woche auslassen|Pausieren …|AKTIONEN)$/, HIDDEN).map((t) => String(t.props.children));
    expect(rows[0]).toBe('Ändern …');
    expect(rows[rows.length - 1]).toBe('AKTIONEN');
    expect(change).toBeTruthy();
    await cleanup();
  });
});
