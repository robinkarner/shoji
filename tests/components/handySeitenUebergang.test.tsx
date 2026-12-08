// The entrance of the phone's pages in the iOS app (r14-kr3, Auftrag runde14-1.0.2-teil-d Paket KR3, Abnahme (b); E60 Fassung 2;
// Robin N215-9 „smoother“, N310 „das X bleibt“; jest-expo, iOS):
// - the app's real root layout (src/app/_layout.tsx) gives the pages of an element, a document and a picture the stack's entrance
//   (`slide_from_right`, on iOS the system's push), with „Bewegung reduzieren“ the fade alone; the tabs, the settings and „Sync &
//   Geräte“ have none (the stack's `animation: 'none'`); no page turns the swipe from the edge off;
// - the element's page still has the X „Schließen“ at the right end of its head and no „Zurück“;
// - a new element's title opens on the page and stays open (NATIV-1, r14-et): when the page becomes tappable, no view around the field
//   changes whether it holds its children itself – such a change moves the field into another native view, and it loses the focus.
// What Jest cannot show – the slide itself, the swipe back – is in the Handliste (docs/nachweise/runde14/los-1.0.2-d, KR3).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, DeviceEventEmitter, Dimensions, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import RootLayout from '@/app/_layout';
import ItemRoute from '@/app/item/[id]';
import { pageEnterOptions } from '@/ui/app/pageEnter';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

type Options = Record<string, unknown> | (() => Record<string, unknown>);
interface Recorded {
  screenOptions?: Record<string, unknown>;
  screens: Map<string, Options | undefined>;
}
const mockStack: Recorded = { screens: new Map() };
let mockParams: Record<string, string> = {};

// the stack records what the layout gives it; the rest of the router as in the other tests of the pages
jest.mock('expo-router', () => {
  const { Children, useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(
    ({ screenOptions, children }: { screenOptions?: Record<string, unknown>; children?: unknown }) => {
      mockStack.screenOptions = screenOptions;
      for (const c of Children.toArray(children as never) as { props: { name: string; options?: never } }[]) mockStack.screens.set(c.props.name, c.props.options);
      return null;
    },
    { Screen: () => null },
  );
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
// the root's doors: the fonts are there, the database open, the settings read; its hosts beside the stack are not this test's
jest.mock('@/ui/theme/fonts', () => ({ useAppFonts: () => true }));
jest.mock('@/ui/common/DbGate', () => ({ DbGate: ({ children }: { children: unknown }) => children }));
jest.mock('@/ui/app/StoreBoot', () => ({ StoreBoot: ({ children }: { children: unknown }) => children }));
jest.mock('@/ui/settings/SyncSection', () => ({ useSyncAutoRun: () => undefined }));
jest.mock('@/ui/common/useKeyboardShortcuts', () => ({ ...jest.requireActual<object>('@/ui/common/useKeyboardShortcuts'), useKeyboardShortcuts: () => undefined }));
jest.mock('@/ui/app/ItemMenu', () => ({ ItemMenuHost: () => null, ColumnMenuHost: () => null }));
jest.mock('@/ui/app/MoveSheet', () => ({ MoveSheetHost: () => null }));
jest.mock('@/ui/app/ItemDialogs', () => ({ ItemDialogsHost: () => null }));
jest.mock('@/ui/app/ViewMenu', () => ({ ViewMenuHost: () => null }));
jest.mock('@/ui/library/DocumentDialogs', () => ({ DocumentDialogsHost: () => null }));
jest.mock('@/ui/library/DocChipDragLayer', () => ({ DocChipDragLayer: () => null, DocTakeLayer: () => null }));
jest.mock('@/ui/drag/DragLayer', () => ({ DragLayer: () => null }));
jest.mock('@/ui/canvas/CanvasCardMenu', () => ({ CanvasCardMenuHost: () => null, openCardMenuBelow: () => undefined }));
jest.mock('@/ui/common/Toast', () => ({ ToastHost: () => null }));

const PAGES = ['item/[id]', 'doc/[id]', 'image/[id]'] as const;
const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };
const METRICS = { frame: { x: 0, y: 0, ...IPHONE }, insets: INSETS };
const original = Dimensions.get('window');

/** A page's options as the navigator gets them (a function is asked at every navigation). */
function optionsOf(name: string): Record<string, unknown> {
  const o = mockStack.screens.get(name);
  return (typeof o === 'function' ? o() : o) ?? {};
}

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

afterEach(() => cleanup());
afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the stack’s options in the iOS app (E60)', () => {
  it('element, document and picture slide in from the right; tabs, settings and „Sync & Geräte“ stay without', async () => {
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <RootLayout />
      </SafeAreaProvider>,
    );
    await settle();
    expect([...mockStack.screens.keys()]).toEqual(['(tabs)', 'settings', 'sync', ...PAGES]);
    expect(mockStack.screenOptions).toMatchObject({ headerShown: false, animation: 'none' });
    for (const name of PAGES) expect([name, optionsOf(name)]).toEqual([name, { animation: 'slide_from_right' }]);
    // unchanged: no animation of their own, so the stack's 'none'
    for (const name of ['(tabs)', 'settings', 'sync']) expect([name, optionsOf(name).animation]).toEqual([name, undefined]);
    // the swipe from the edge stays on everywhere
    for (const name of mockStack.screens.keys()) expect(optionsOf(name).gestureEnabled).toBeUndefined();
    expect(mockStack.screenOptions?.gestureEnabled).toBeUndefined();
  });

  it('„Bewegung reduzieren“: only the fade, as soon as the person turns it on, and back', async () => {
    expect(AccessibilityInfo.addEventListener).toBeDefined();
    expect(pageEnterOptions()).toEqual({ animation: 'slide_from_right' });
    const change = changeOfReducedMotion();
    change(true);
    expect(pageEnterOptions()).toEqual({ animation: 'fade' });
    change(false);
    expect(pageEnterOptions()).toEqual({ animation: 'slide_from_right' });
  });
});

/** The app's listener of the system's setting (Jest's AccessibilityInfo is a mock; else the device event). */
function changeOfReducedMotion(): (on: boolean) => void {
  const calls = (AccessibilityInfo.addEventListener as unknown as { mock?: { calls: [string, (on: boolean) => void][] } }).mock?.calls ?? [];
  const own = calls.filter(([event]) => event === 'reduceMotionChanged').map(([, fn]) => fn);
  return (on) => {
    if (own.length > 0) for (const fn of own) fn(on);
    else DeviceEventEmitter.emit('reduceMotionChanged', on);
  };
}

type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null };

/**
 * Whether Fabric lets this view hold its children itself (a stacking context; React Native 0.86, ViewShadowNode.cpp) – the reasons the
 * app's views use. Without one its children become children of the next view above that has one, and where this changes while the
 * views stand, the children move: removed from one native view, added to another. A focused text field loses its focus on the way.
 */
function holdsChildren(n: Host): boolean {
  const s = (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
  const pointer = s.pointerEvents ?? n.props.pointerEvents;
  return (
    n.props.collapsable === false ||
    pointer === 'none' ||
    pointer === 'box-only' ||
    !!n.props.nativeID ||
    n.props.accessible === true ||
    (s.opacity ?? 1) !== 1 ||
    s.transform !== undefined ||
    s.zIndex !== undefined ||
    s.display === 'none' ||
    (s.overflow !== undefined && s.overflow !== 'visible') ||
    n.props.accessibilityElementsHidden === true ||
    n.props.accessibilityViewIsModal === true ||
    (n.props.importantForAccessibility ?? 'auto') !== 'auto' ||
    n.props.removeClippedSubviews === true
  );
}

/** The views around `n`, from the inside out, each with whether it holds its children itself. */
function viewsAround(n: Host): boolean[] {
  const out: boolean[] = [];
  for (let p = n.parent; p; p = p.parent) if (p.type === 'View') out.push(holdsChildren(p));
  return out;
}

describe('a new element’s title on the page (NATIV-1, r14-et)', () => {
  it('opens marked and stays open: no view around the field changes its kind when the page becomes tappable; a blur would end it', async () => {
    setRepositoryForTests(createRepository(createDb('handy-seiten-titel')));
    await act(async () => {
      await useAppStore.getState().init();
      await useAppStore.getState().loadSeed({ seed: 42, weeks: 2, cols: 2, perCell: 1 });
    });
    const id = Object.keys(useAppStore.getState().items)[0];
    mockParams = { id };
    await act(async () => useTitleEdit.getState().markFresh(id));
    Dimensions.set({ window: { ...IPHONE, scale: 3, fontScale: 1 }, screen: { ...IPHONE, scale: 3, fontScale: 1 } });
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <DragProvider>
            <ThemeProvider>
              <ItemRoute />
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    const field = () => screen.getByLabelText('Titel') as unknown as Host;
    /** The page takes no taps yet (the second tap of a double tap, D12): some view around the field lets them through. */
    const closedToTaps = () => {
      for (let p = field().parent; p; p = p.parent) if ((StyleSheet.flatten(p.props.style as never) as { pointerEvents?: string } | undefined)?.pointerEvents === 'none') return true;
      return false;
    };
    expect(field().props).toMatchObject({ autoFocus: true, selectTextOnFocus: true });
    expect(closedToTaps()).toBe(true);
    const before = viewsAround(field());
    expect(before.length).toBeGreaterThan(5);
    await settle(DOUBLE_TAP_MS + 150);
    // the page is tappable now – the very change that moved the field
    expect(closedToTaps()).toBe(false);
    expect(viewsAround(field())).toEqual(before);
    expect(field().props).toMatchObject({ autoFocus: true, selectTextOnFocus: true });
    // counter case: what the moved field did – its blur ends the edit (the title stands as text again)
    await fireEvent(field() as never, 'blur');
    expect(screen.queryByLabelText('Titel')).toBeNull();
    expect(screen.getByRole('button', { name: /^Titel ändern: / })).toBeTruthy();
  });
});

describe('the element’s page in the iOS app (N310 „das X bleibt“)', () => {
  it('the head has the X „Schließen“ at its right end and no „Zurück“; the page’s content has no own entrance', async () => {
    setRepositoryForTests(createRepository(createDb('handy-seiten-uebergang')));
    await act(async () => {
      await useAppStore.getState().init();
      await useAppStore.getState().loadSeed({ seed: 42, weeks: 2, cols: 2, perCell: 1 });
    });
    mockParams = { id: Object.keys(useAppStore.getState().items)[0] };
    Dimensions.set({ window: { ...IPHONE, scale: 3, fontScale: 1 }, screen: { ...IPHONE, scale: 3, fontScale: 1 } });
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <DragProvider>
            <ThemeProvider>
              <ItemRoute />
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    expect(screen.queryByRole('button', { name: 'Zurück' })).toBeNull();
    const x = screen.getByRole('button', { name: 'Schließen' });
    // the last button of the head: after it none in the same group
    const group = x.parent!.queryAll((i) => i.props.accessibilityRole === 'button');
    expect(group.at(-1)).toBe(x);
    // natively the stack moves the whole page – its content stands at once, without a transform or a fade of its own
    let up = x.parent;
    while (up) {
      const s = (StyleSheet.flatten(up.props.style as never) ?? {}) as { opacity?: number; transform?: unknown };
      expect([s.opacity ?? 1, s.transform]).toEqual([1, undefined]);
      up = up.parent;
    }
  });
});
