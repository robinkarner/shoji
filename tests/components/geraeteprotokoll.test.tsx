// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 5; G-E13): the device log in the app as the iOS build runs it (the real
// tab layout under Expo Router's test router, as tests/components/viewSwitch.test.tsx). Switched on, a view switch writes what it read
// and handed over and the switch's flow; opening the panel writes its flow – the time from the tap to the first movement, the JS
// thread's lag and the counts of onMeasured and computeBoardLayout. Switched off it writes nothing. The settings row copies the
// text. A render probe: the log switched on renders the board no more often than switched off (with the counter case that the probe
// counts the board at all).
//
// Requirement 3 (keptRow in Jest): not reproduced here – the window grows from the scroll handler's reaction on the UI thread
// (useAnimatedScrollHandler, a no-op in Jest), and a momentum scroll does not exist in Jest; the web specs carry it
// (tests/web/vergangenheit-laderand.spec.ts), the device the Handliste's run with the log on.

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Slot } from 'expo-router';
import { render } from '@testing-library/react-native';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Profiler, type ReactNode } from 'react';
import { Dimensions, Share } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TabsLayout from '@/app/(tabs)/_layout';
import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import FilesRoute from '@/app/(tabs)/dateien';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import DayPlanRoute from '@/app/(tabs)/tagesplan';
import PhotosRoute from '@/app/(tabs)/fotos';
import { EMPTY_VIEW_MEMORY } from '@/core/domain/viewMemory';
import type { Item, ViewKey } from '@/core/domain/types';
import { deviceLogEntries, deviceLogOn, logDevice, setDeviceLog } from '@/dev/deviceLog';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { useViewMemory } from '@/ui/app/viewMemory';
import { switchView } from '@/ui/app/viewScene';
import { resetWeekViews } from '@/ui/app/weekViews';
import { DragProvider } from '@/ui/drag/DragContext';
import { DeviceLogRows } from '@/ui/settings/DeviceLogRows';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// Expo Router's unstable standard-navigation API (not used by the app) loads an ESM-only package Jest does not transform
jest.mock('standard-navigation', () => ({ createStandardNavigator: () => undefined }));

const renders: Partial<Record<ViewKey, number>> = {};
function scene(view: ViewKey, Route: () => ReactNode) {
  return function Scene() {
    return (
      <Profiler id={view} onRender={() => void (renders[view] = (renders[view] ?? 0) + 1)}>
        <Route />
      </Profiler>
    );
  };
}

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
const IPAD_QUER = { width: 1180, height: 820 };

function TestRoot() {
  const d = Dimensions.get('window');
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <Slot />
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

/** Every view with an onLayout handler gets the screen's size (minus the bars), as the native layout pass would give it. */
async function layOut(): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD_QUER.width, height: IPAD_QUER.height - INSETS.top - INSETS.bottom } } });
  });
}

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function show(view: ViewKey): Promise<void> {
  await act(async () => switchView(view));
  await settle();
  await layOut();
  await settle();
}

async function mountApp(): Promise<void> {
  Dimensions.set({ window: { ...IPAD_QUER, scale: 2, fontScale: 1 }, screen: { ...IPAD_QUER, scale: 2, fontScale: 1 } });
  useViewMemory.setState(EMPTY_VIEW_MEMORY, true);
  resetWeekViews();
  await renderRouter(
    {
      _layout: TestRoot,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': scene('board', BoardRoute),
      '(tabs)/tagesplan': scene('dayplan', DayPlanRoute),
      '(tabs)/calendar': scene('calendar', CalendarRoute),
      '(tabs)/pinnwand': scene('canvas', PinboardRoute),
      '(tabs)/dateien': scene('library', FilesRoute),
      '(tabs)/fotos': scene('photos', PhotosRoute),
    },
    { initialUrl: '/' },
  );
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
  await settle();
  await layOut();
  await settle();
  await show('calendar');
  await show('board');
}

function itemOfThisWeek(): Item {
  const s = useAppStore.getState();
  const ids = Object.keys(s.items).sort();
  const id = ids.find((i) => s.items[i].week === s.currentWeek && s.items[i].doneAt === undefined && !s.settings.hiddenColumnIds.includes(s.items[i].columnId)) ?? ids[0];
  return s.items[id];
}

/** The switch and the panel as Robin would do it: board → calendar → board, then a card chosen (the panel opens beside the board). */
async function switchAndOpen(): Promise<void> {
  await show('calendar');
  await show('board');
  // a flow writes its entry when its timer has run (1 s)
  await settle(1100);
  await act(async () => useAppStore.getState().select(itemOfThisWeek().id));
  await settle(200);
  await layOut();
  await settle(1100);
  await act(async () => useAppStore.getState().select(undefined));
  await settle(400);
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('geraeteprotokoll')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});
afterEach(() => setDeviceLog(false));
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

describe('device log natively (iOS, iPad quer, the real tab layout)', () => {
  it('switched off: a view switch and the panel write no entry', async () => {
    setDeviceLog(false);
    await mountApp();
    await switchAndOpen();
    const entries = deviceLogEntries();
    await screen.unmount();
    expect(deviceLogOn()).toBe(false);
    expect(entries).toHaveLength(0);
  }, 60_000);

  it('switched on: the switch writes the weeks read and handed over and its flow; the panel its flow with time, lag and counts', async () => {
    await mountApp();
    setDeviceLog(true);
    await switchAndOpen();
    const entries = deviceLogEntries();
    await screen.unmount();
    const kinds = entries.map((e) => `${e.view}:${e.kind}`);
    console.log(`[protokoll] ${entries.length} Einträge: ${JSON.stringify(entries.filter((e) => e.kind !== 'scrollTo').map((e) => [e.view, e.kind, e.fields]))}`);
    expect(kinds).toEqual(expect.arrayContaining(['board:leave', 'board:enterView', 'calendar:return', 'calendar:leave', 'calendar:enterView', 'board:return']));
    const enter = entries.find((e) => e.view === 'calendar' && e.kind === 'enterView')!;
    expect(enter.fields).toEqual(expect.objectContaining({ to: 'board', shown: expect.stringMatching(/^\d{4}-W\d{2}$/) }));
    const back = entries.find((e) => e.view === 'board' && e.kind === 'return')!;
    expect(back.fields).toEqual(expect.objectContaining({ y: expect.any(Number), week: expect.stringMatching(/^\d{4}-W\d{2}$/) }));
    const flows = entries.filter((e) => e.kind === 'flow');
    const flowOf = (name: string) => flows.find((f) => f.fields?.flow === name)?.fields;
    for (const name of ['ansicht', 'leiste']) {
      const f = flowOf(name);
      expect([name, f]).toEqual([name, expect.objectContaining({ firstMoveMs: expect.any(Number), jsLagMs: expect.any(Number), measured: expect.any(Number), layouts: expect.any(Number) })]);
      expect(f!.firstMoveMs as number).toBeGreaterThanOrEqual(0);
      expect(f!.jsLagMs as number).toBeGreaterThanOrEqual(0);
    }
    // the counter case: the panel beside the board gives it a new width – the board computes its layout again
    expect(flowOf('leiste')!.layouts as number).toBeGreaterThan(0);
    expect(flows.find((f) => f.fields?.flow === 'leiste')!.view).toBe('board');
    // each entry with its time in ms, oldest first
    expect(entries.every((e, i) => i === 0 || e.t >= entries[i - 1].t)).toBe(true);
  }, 60_000);

  it('render probe: switched on, the board renders as often as switched off (the counter case: the probe counts its renders)', async () => {
    const run = async (on: boolean) => {
      await mountApp();
      setDeviceLog(on);
      setPerfEnabled(true);
      for (const k of Object.keys(renders)) delete renders[k as ViewKey];
      probeWindowStart(on ? 'an' : 'aus');
      await switchAndOpen();
      const components = probeWindowStop();
      setPerfEnabled(false);
      const scenes = { ...renders };
      await screen.unmount();
      return { board: components.Board ?? 0, boardScene: scenes.board ?? 0 };
    };
    const off = await run(false);
    const on = await run(true);
    console.log(`[protokoll] Renders aus ${JSON.stringify(off)} an ${JSON.stringify(on)}`);
    expect(off.board).toBeGreaterThan(0);
    expect(on).toEqual(off);
  }, 90_000);
});

describe('device log in the settings (the very bottom)', () => {
  it('switched on, „Protokoll teilen …“ hands over the text; switched off the entries are gone', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction } as never);
    const view = await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 820, height: 1180 }, insets: INSETS }}>
        <ThemeProvider>
          <DeviceLogRows stacked={false} />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    expect(view.queryByText('Protokoll teilen …')).toBeNull();
    await fireEvent.press(view.getByLabelText('Protokoll für die Fehlersuche: An'));
    expect(deviceLogOn()).toBe(true);
    logDevice('board', 'grow', { from: '2025-W41', to: '2024-W41' });
    await fireEvent.press(await view.findByText('Protokoll teilen …'));
    const text = (share.mock.calls[0]?.[0] as { message: string }).message;
    expect(text.split('\n')[0]).toBe('Shoji · Protokoll für die Fehlersuche (nur bis zum Neustart, ohne Titel)');
    expect(text).toContain('board     grow          from=2025-W41 to=2024-W41');
    await fireEvent.press(view.getByLabelText('Protokoll für die Fehlersuche: Aus'));
    expect(deviceLogOn()).toBe(false);
    expect(deviceLogEntries()).toHaveLength(0);
    expect(view.queryByText('Protokoll teilen …')).toBeNull();
    await view.unmount();
    share.mockRestore();
  });
});
