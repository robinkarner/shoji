// r14-gf14 (Auftrag runde14-1.0.1 Paket GF14 requirements 1 and 2; Systemanalyse Z-2, Z-4) as the iOS app runs it (jest-expo, iOS,
// the beispiel data on the real store over fake-indexeddb):
// - AppState „background“ saves every field of the register while it is open, and the field stays open (requirement 1): the title
//   in the card, the column's name, title, short note and Von/Bis in the details, the short note in the calendar's detail card
//   (R14-GF14-B4), the name of a time range. The chain is the app's:
//   AppState → onLeave (src/platform/lifecycle.ts, mounted at the root as src/app/_layout.tsx does) → saveOpenDrafts → each field.
//   Before, UIKit kept the field's focus in the background and nothing was saved until a blur that never came when iOS ended the app.
// - a change of the same item from elsewhere (a sync, the other view) never overwrites a typed field in the details; an untouched
//   field follows the stock (requirement 2).
// What Jest cannot show – iOS ending the app in the switcher – is the Handliste's point (docs/nachweise/runde14/r14-gf14).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AppState, type AppStateStatus, Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import CalendarRoute from '@/app/(tabs)/calendar';
import BoardRoute from '@/app/(tabs)/index';
import ItemRoute from '@/app/item/[id]';
import SettingsRoute from '@/app/settings';
import type { Item, ViewKey } from '@/core/domain/types';
import { onLeave } from '@/platform/lifecycle';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { DragProvider } from '@/ui/drag/DragContext';
import { getRepository, setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useColumnEdit, useTitleEdit } from '@/ui/state/itemUi';
import { openDraftCount, saveOpenDrafts } from '@/ui/state/openDrafts';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/nativeViews.test.tsx: the router, the crypto module and the tab layout's scene context replaced
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/',
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
type Device = { width: number; height: number };
const IPAD: Device = { width: 1180, height: 820 };
const IPHONE: Device = { width: 390, height: 844 };

type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function show(d: Device, view: ViewKey | null, make: () => ReactElement): Promise<void> {
  Dimensions.set({ window: { ...d, scale: 2, fontScale: 1 }, screen: { ...d, scale: 2, fontScale: 1 } });
  const metrics = { frame: { x: 0, y: 0, ...d }, insets: INSETS };
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={metrics}>
        <DragProvider>
          <ThemeProvider>
            <ViewKeyContext.Provider value={view}>{make()}</ViewKeyContext.Provider>
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
  // the details route takes taps only after the second tap of a double tap could have come (Inspector `armed`, D12)
  await settle(DOUBLE_TAP_MS + 50);
}

/** The AppState listeners the app registered (onPause of the root, the drag controllers, the editor). */
const appState: ((s: AppStateStatus) => void)[] = [];
let offLeave: () => void = () => undefined;
const original = Dimensions.get('window');

/** The app goes into the background (iOS: the app switcher, the home gesture); then every started write lands. */
async function leaveApp(): Promise<void> {
  await act(async () => {
    for (const fn of [...appState]) fn('inactive');
    for (const fn of [...appState]) fn('background');
  });
  await act(async () => {
    await writesSettled();
  });
}

/** What the database holds now (the store writes it; a restart reads it from there). */
async function stored(): Promise<{ items: Item[]; ranges: { id: string; name: string }[]; columns: { id: string; name: string }[] }> {
  const repo = getRepository();
  const meta = await repo.loadMeta();
  return { items: await repo.allItems(), ranges: meta.timeRanges, columns: meta.columns };
}

beforeAll(async () => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, fn: (s: AppStateStatus) => void) => {
    appState.push(fn);
    return { remove: () => appState.splice(appState.indexOf(fn), 1) };
  }) as never);
  setRepositoryForTests(createRepository(createDb('drafts-on-leave')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
  // the root's line (src/app/_layout.tsx Themed)
  offLeave = onLeave(saveOpenDrafts);
});

afterAll(() => {
  offLeave();
  Dimensions.set({ window: original, screen: original });
});

/** An item of the current week the board shows at the iPad in landscape (no routine: its title belongs to the series). */
function currentItem(): Item {
  const s = useAppStore.getState();
  const it = Object.values(s.items)
    .filter((i) => i.week === s.currentWeek && !i.recurrenceId)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!it) throw new Error('kein Element in der aktuellen Woche');
  return it;
}

/** An item with a clock time (its details show Von and Bis), no routine; `nth` picks another one. */
function timedItem(nth = 0): Item {
  const it = Object.values(useAppStore.getState().items)
    .filter((i) => !!i.start && !!i.end && !i.recurrenceId)
    .sort((a, b) => a.id.localeCompare(b.id))[nth];
  if (!it) throw new Error('kein Element mit Uhrzeit');
  return it;
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmmOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

describe('r14-gf14: AppState „background“ saves every open field, the field stays open (iOS)', () => {
  it('the title in the card and the column name on the board (iPad landscape)', async () => {
    const item = currentItem();
    const column = useAppStore.getState().columns[0];
    await show(IPAD, 'board', () => <BoardRoute />);
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Titel bearbeiten'), 'Titel aus dem Kasterl');
    await leaveApp();
    expect(useAppStore.getState().items[item.id].title).toBe('Titel aus dem Kasterl');
    expect((await stored()).items.find((i) => i.id === item.id)?.title).toBe('Titel aus dem Kasterl');
    // the field stays open: still mounted, the edit still running
    expect(screen.getByLabelText('Titel bearbeiten')).toBeTruthy();
    expect(useTitleEdit.getState().editingId).toBe(item.id);
    await act(async () => useTitleEdit.getState().stop());
    await settle();

    await act(async () => useColumnEdit.getState().start(column.id));
    await settle();
    await fireEvent.changeText(screen.getByLabelText(`Spalte ${column.name} umbenennen`), 'Spalte im Hintergrund');
    expect(openDraftCount()).toBeGreaterThanOrEqual(1);
    await leaveApp();
    expect(useAppStore.getState().columns.find((c) => c.id === column.id)?.name).toBe('Spalte im Hintergrund');
    expect((await stored()).columns.find((c) => c.id === column.id)?.name).toBe('Spalte im Hintergrund');
    expect(useColumnEdit.getState().editingId).toBe(column.id);
    await act(async () => useColumnEdit.getState().stop());
    await screen.unmount();
    await settle(5);
  });

  it('title, short note and Von/Bis in the details (iPhone, the details route)', async () => {
    const item = timedItem();
    mockParams = { id: item.id };
    await show(IPHONE, null, () => <ItemRoute />);
    await fireEvent.press(screen.getByLabelText(`Titel ändern: ${useAppStore.getState().items[item.id].title}`));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Titel'), 'Titel aus den Details');
    await fireEvent.press(screen.getByLabelText('Kurznotiz bearbeiten'));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Kurznotiz'), 'Notiz aus den Details');
    await fireEvent.changeText(screen.getByLabelText('Von'), '06:15');
    await fireEvent.changeText(screen.getByLabelText('Bis'), '07:45');
    await leaveApp();
    const now = useAppStore.getState().items[item.id];
    expect({ title: now.title, note: now.note, start: now.start, end: now.end }).toEqual({ title: 'Titel aus den Details', note: 'Notiz aus den Details', start: '06:15', end: '07:45' });
    const row = (await stored()).items.find((i) => i.id === item.id);
    expect({ title: row?.title, note: row?.note, start: row?.start, end: row?.end }).toEqual({ title: 'Titel aus den Details', note: 'Notiz aus den Details', start: '06:15', end: '07:45' });
    // the fields stay open with what was typed
    expect(screen.getByLabelText('Titel').props.value).toBe('Titel aus den Details');
    expect(screen.getByLabelText('Kurznotiz').props.value).toBe('Notiz aus den Details');
    // a second leave writes nothing more (each saver compares with the store)
    const undoBefore = (await getRepository().undo.all()).length;
    await leaveApp();
    expect((await getRepository().undo.all()).length).toBe(undoBefore);
    await screen.unmount();
    await settle(5);
  });

  it('an invalid clock time stays a draft without a message, nothing is reset', async () => {
    const item = timedItem();
    mockParams = { id: item.id };
    await show(IPHONE, null, () => <ItemRoute />);
    const before = useAppStore.getState().items[item.id].start;
    await fireEvent.changeText(screen.getByLabelText('Von'), '6');
    await leaveApp();
    expect(useAppStore.getState().items[item.id].start).toBe(before);
    expect(screen.getByLabelText('Von').props.value).toBe('6');
    expect(screen.queryByText(/Uhrzeit als HH:MM/)).toBeNull();
    await screen.unmount();
    await settle(5);
  });

  // R14-GF14-B4: the calendar's detail card writes its short note in place (CardNote), registered as well
  it('the short note in the calendar’s detail card (iPad landscape)', async () => {
    const s = useAppStore.getState();
    const item = Object.values(s.items)
      .filter((i) => i.week === s.currentWeek && !!i.date && !i.recurrenceId)
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!item) throw new Error('kein Termin in der aktuellen Woche');
    await show(IPAD, 'calendar', () => <CalendarRoute />);
    await act(async () => useAppStore.getState().select(item.id));
    await settle();
    // the card's note at rest is its text, a button with the hint (NoteText variant „card“)
    await fireEvent.press(screen.getByHintText('Kurznotiz bearbeiten'));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Kurznotiz'), 'Notiz aus der Karte');
    await leaveApp();
    expect(useAppStore.getState().items[item.id].note).toBe('Notiz aus der Karte');
    expect((await stored()).items.find((i) => i.id === item.id)?.note).toBe('Notiz aus der Karte');
    // the card keeps writing
    expect(screen.getByLabelText('Kurznotiz').props.value).toBe('Notiz aus der Karte');
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  });

  it('the name of a time range in the settings (iPhone)', async () => {
    const range = [...useAppStore.getState().timeRanges].sort((a, b) => a.from.localeCompare(b.from))[0];
    await show(IPHONE, null, () => <SettingsRoute />);
    const field = screen.getAllByLabelText('Name des Zeitbereichs')[0];
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 'Früher Morgen');
    await leaveApp();
    expect(useAppStore.getState().timeRanges.find((t) => t.id === range.id)?.name).toBe('Früher Morgen');
    expect((await stored()).ranges.find((t) => t.id === range.id)?.name).toBe('Früher Morgen');
    expect(screen.getAllByLabelText('Name des Zeitbereichs')[0].props.value).toBe('Früher Morgen');
    await screen.unmount();
    await settle(5);
  });
});

describe('r14-gf14: a change from elsewhere never overwrites a typed field in the details (iOS)', () => {
  it('the typed title stays, the untouched note follows the stock; leaving saves the typed title', async () => {
    const item = timedItem();
    mockParams = { id: item.id };
    await show(IPHONE, null, () => <ItemRoute />);
    await fireEvent.press(screen.getByLabelText(`Titel ändern: ${useAppStore.getState().items[item.id].title}`));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Titel'), 'Mein Entwurf');
    // another device changed title and note of the same item (a sync applies it like an action)
    const cur = useAppStore.getState().items[item.id];
    await act(async () => {
      await useAppStore.getState().applyAction('Abgleich', [{ itemId: item.id, before: { title: cur.title, note: cur.note }, after: { title: 'Vom iPad', note: 'Notiz vom iPad' } }], false);
    });
    await settle();
    expect(screen.getByLabelText('Titel').props.value).toBe('Mein Entwurf');
    expect(screen.getByText('Notiz vom iPad')).toBeTruthy();
    await leaveApp();
    expect(useAppStore.getState().items[item.id].title).toBe('Mein Entwurf');
    expect(useAppStore.getState().items[item.id].note).toBe('Notiz vom iPad');
    await screen.unmount();
    await settle(5);
  });

  // R14-GF14-B1: the app's own save of „Von“ moved the end (Von past Bis keeps the duration) – no change from elsewhere: „Bis“ shows
  // the moved end. Before, the drafts kept the old end, and leaving „Bis“ was refused („mindestens 15 Minuten“) and reset.
  it('Von past Bis, saved when Von is left: Bis shows the moved end, the duration stays', async () => {
    const item = timedItem(1);
    mockParams = { id: item.id };
    await show(IPHONE, null, () => <ItemRoute />);
    const { start, end } = useAppStore.getState().items[item.id];
    const duration = minutesOf(end!) - minutesOf(start!);
    const von = hhmmOf(Math.min(minutesOf(end!) + 30, 23 * 60 + 59 - duration));
    await fireEvent.changeText(screen.getByLabelText('Von'), von);
    await fireEvent(screen.getByLabelText('Von'), 'blur');
    await settle();
    const bis = hhmmOf(minutesOf(von) + duration);
    expect(useAppStore.getState().items[item.id]).toMatchObject({ start: von, end: bis });
    expect(screen.getByLabelText('Von').props.value).toBe(von);
    expect(screen.getByLabelText('Bis').props.value).toBe(bis);
    // leaving „Bis“ saves nothing and says nothing
    await fireEvent(screen.getByLabelText('Bis'), 'blur');
    await settle();
    expect(screen.queryByText(/mindestens 15 Minuten/)).toBeNull();
    expect(useAppStore.getState().items[item.id]).toMatchObject({ start: von, end: bis });
    await screen.unmount();
    await settle(5);
  });

  it('Von past Bis, saved by leaving the app: Bis shows the moved end', async () => {
    const item = timedItem(2);
    mockParams = { id: item.id };
    await show(IPHONE, null, () => <ItemRoute />);
    const { start, end } = useAppStore.getState().items[item.id];
    const duration = minutesOf(end!) - minutesOf(start!);
    const von = hhmmOf(Math.min(minutesOf(end!) + 30, 23 * 60 + 59 - duration));
    await fireEvent.changeText(screen.getByLabelText('Von'), von);
    await leaveApp();
    await settle();
    const bis = hhmmOf(minutesOf(von) + duration);
    expect((await stored()).items.find((i) => i.id === item.id)).toMatchObject({ start: von, end: bis });
    expect(screen.getByLabelText('Bis').props.value).toBe(bis);
    await screen.unmount();
    await settle(5);
  });
});
