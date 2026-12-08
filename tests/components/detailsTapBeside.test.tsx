// r14-gf13 (Auftrag runde14-1.0.1 Paket GF13 „Details-Leiste in der App: ein Tipp daneben wirkt, Bildlauf bleibt“; Systemanalyse
// navigation N1, gleichheit F-1): the details overlay as the iOS app renders it (jest-expo, iOS, the beispiel data) at the iPad
// held upright (820 × 1180, overlay placement) – board, calendar and pinboard:
// - no full-area Pressable lies over the view any more (requirement 1; until r14-gf13 the transparent scrim „Inspector schließen“
//   took the first tap beside the panel and every scroll);
// - for each exception one tap is enough – a card or block, the „+“, the calendar's head, the pinboard's islands and list rows
//   (requirement 2): the touch passes keepOpen's native mark, the panel's row (useTapBeside) does not close, the target's own tap
//   acts and the details stay or follow it;
// - a tap beside on anything else closes the details (D11, as in the web); a scroll, pan or zoom beside does not (requirement 3);
// - the panel's VoiceOver escape is „Details schließen“ (requirement 4).
// The touch is dispatched as React Native dispatches it (capture from the root to the target, then bubbling back up, one event
// object for the whole way), the target's own tap through its own handler (its Gesture Handler tap or its Pressable). What Jest
// cannot show – UIKit's hit test and the gesture arbitration on the device – is in the Handliste (docs/nachweise/runde14/r14-gf13).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import type { ViewKey } from '@/core/domain/types';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { endCalendarPanel, openCalendarDetails } from '@/ui/calendar/detailCardState';
import { primaryCard, useCanvasUi } from '@/ui/canvas/canvasUi';
import { DragProvider } from '@/ui/drag/DragContext';
import { DETAILS_CLOSE_LABEL, OVERLAY_ARM_MS } from '@/ui/inspector/InspectorOverlay';
import { markKeepOpen } from '@/ui/inspector/keepOpen';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { type HitNode, hitTestBlockers } from './hitTestable';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/nativeViews.test.tsx: the router, the crypto module and the tab layout's scene context replaced
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// each Gesture Handler detector leaves its gesture on its child's view (`testGesture`): the rendered tree shows host views only,
// and a target's own tap is the single Tap of the nearest detector above it
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual<Record<string, unknown>>('react-native-gesture-handler');
  const React = jest.requireActual<typeof import('react')>('react');
  const Detector = (props: { gesture: unknown; children: ReactElement }) =>
    React.createElement(actual.GestureDetector as never, { ...props, children: React.cloneElement(props.children, { testGesture: props.gesture } as never) } as never);
  return { ...actual, GestureDetector: Detector };
});
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

/** The iPad held upright: the details stand as the overlay over the view (768–1327 px). */
const IPAD = { width: 820, height: 1180 };
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };

type Inst = { type: unknown; props: Record<string, unknown>; parent: Inst | null; children: (Inst | string)[]; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const isHost = (i: Inst) => typeof i.type === 'string';

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** Every view with an onLayout handler gets the screen's size (minus the bars), as the native layout pass would give it. */
async function layOut(): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD.width, height: IPAD.height - INSETS.top - INSETS.bottom } } });
  });
}

async function show(view: ViewKey, make: () => ReactElement): Promise<void> {
  Dimensions.set({ window: { ...IPAD, scale: 2, fontScale: 1 }, screen: { ...IPAD, scale: 2, fontScale: 1 } });
  const metrics = { frame: { x: 0, y: 0, ...IPAD }, insets: INSETS };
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
    await layOut();
    await settle();
  }
}

/** The open overlay's panel: the native view with VoiceOver's escape „Details schließen“ (undefined: closed). */
function panel(): Inst | undefined {
  return root().queryAll((i) => isHost(i) && Array.isArray(i.props.accessibilityActions) && (i.props.accessibilityActions as { label?: string }[]).some((a) => a.label === DETAILS_CLOSE_LABEL))[0];
}

/** A view that watches the touches while the overlay stands open (useTapBeside attaches its handlers only then). */
const watches = (i: Inst) => isHost(i) && typeof i.props.onTouchEnd === 'function' && typeof i.props.onTouchCancel === 'function';
/** Does the view hold the topbar („Kopfzeile“)? */
const holdsTopbar = (i: Inst) => i.queryAll((n) => isHost(n) && n.props.accessibilityLabel === 'Kopfzeile').length > 0;

/** The panel's row (DetailsSide): the view beside the topbar that watches the touches while the overlay stands open. */
function panelRow(): Inst | undefined {
  return root().queryAll((i) => watches(i) && !holdsTopbar(i))[0];
}

/** R14-GF13-B1: the topbar's own listener (ViewShell) – the bar lies outside the panel's row. */
function barWatcher(): Inst | undefined {
  return root().queryAll((i) => watches(i) && holdsTopbar(i))[0];
}

/** Opens the overlay for a selection and waits past its arming time (a press right after opening is the opening gesture's rest). */
async function openWith(selectIt: () => void): Promise<void> {
  await act(async () => selectIt());
  await settle(OVERLAY_ARM_MS + 80);
}

/**
 * Requirement 1: views in the panel's row – beside the view's body and the panel, where the native scrim stood until r14-gf13 – that
 * cover the whole row (absoluteFill) and take the responder (a Pressable's host takes it with onStartShouldSetResponder).
 */
function fullAreaResponders(): string[] {
  const row = panelRow();
  if (!row) return ['kein Zeilen-Hörer'];
  return row.children
    .filter((i): i is Inst => typeof i !== 'string' && isHost(i))
    .filter((i) => {
      const s = (StyleSheet.flatten(i.props.style as never) ?? {}) as Record<string, unknown>;
      const fill = s.position === 'absolute' && s.top === 0 && s.left === 0 && s.right === 0 && s.bottom === 0;
      const responds = typeof i.props.onStartShouldSetResponder === 'function' || typeof i.props.onResponderRelease === 'function';
      return fill && responds;
    })
    .map((i) => String(i.props.accessibilityLabel ?? i.props.testID ?? i.type));
}

type TouchName = 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';
let stamp = 1_000;

/** One touch event as React Native builds it: the changed finger, all fingers still down, one object for the whole way. */
function touchEvent(name: TouchName, x: number, y: number, fingers = 1): object {
  const finger = { identifier: 0, pageX: x, pageY: y, locationX: 4, locationY: 4, timestamp: stamp, target: 1 };
  const down = name === 'touchEnd' || name === 'touchCancel' ? [] : Array.from({ length: fingers }, (_, k) => ({ ...finger, identifier: k }));
  stamp += 16;
  return {
    nativeEvent: { ...finger, touches: down, changedTouches: [finger] },
    persist: () => undefined,
    stopPropagation: () => undefined,
    preventDefault: () => undefined,
  };
}

/** Dispatches a touch event at `target` as React Native does: capture phase root → target, then bubbling target → root. */
async function dispatch(target: Inst, name: TouchName, ev: object): Promise<void> {
  const path: Inst[] = [];
  for (let n: Inst | null = target; n; n = n.parent) if (isHost(n)) path.push(n);
  const bubbled = `on${name[0].toUpperCase()}${name.slice(1)}`;
  await act(async () => {
    for (const n of [...path].reverse()) (n.props[`${bubbled}Capture`] as ((e: object) => void) | undefined)?.(ev);
    for (const n of path) (n.props[bubbled] as ((e: object) => void) | undefined)?.(ev);
  });
}

/** A tap at `target`: touch start, the target's own tap (`own`), touch end – one finger, no travel. */
async function tap(target: Inst, own: () => Promise<void> | void, at = { x: 300, y: 500 }): Promise<void> {
  await dispatch(target, 'touchStart', touchEvent('touchStart', at.x, at.y));
  await act(async () => {
    await own();
  });
  await dispatch(target, 'touchEnd', touchEvent('touchEnd', at.x, at.y));
  await settle(60);
}

/** The single Tap of the nearest Gesture Handler detector above `target` ran to its end: what its finger's lift does natively. */
function gestureTap(target: Inst, at = { x: 300, y: 500 }): () => void {
  return () => {
    let n: Inst | null = target;
    while (n && !n.props.testGesture) n = n.parent;
    if (!n) throw new Error('no GestureDetector above the target');
    const g = n.props.testGesture as { toGestureArray(): { handlerName: string; config: { numberOfTaps?: number }; handlers: { onEnd?: (e: object, ok: boolean) => void } }[] };
    const single = g.toGestureArray().find((p) => p.handlerName === 'TapGestureHandler' && (p.config.numberOfTaps ?? 1) === 1 && p.handlers.onEnd);
    if (!single) throw new Error('no single tap on the detector');
    single.handlers.onEnd!({ absoluteX: at.x, absoluteY: at.y, x: 12, y: 12, numberOfPointers: 1, pointerType: 0, handlerTag: 1, state: 5, duration: 80 }, true);
  };
}

/** A Pressable's own press (React Native's responder release on its view). */
const press = (n: Inst) => fireEvent.press(n as unknown as Parameters<typeof fireEvent.press>[0]);

/** A card's or block's spoken name starts with its title, then a comma (cardA11yLabel; the block's label). */
const namesTitle = (label: unknown, title: string) => typeof label === 'string' && (label === title || label.startsWith(`${title},`));

/** The host view of a control by its accessible name, or of a card by its title (`card`). */
function byName(name: string, card = false): Inst {
  const hit = root().queryAll((i) => isHost(i) && (card ? namesTitle(i.props.accessibilityLabel, name) : i.props.accessibilityLabel === name))[0];
  if (!hit) throw new Error(`nothing named „${name}“`);
  return hit;
}

/** Does a touch starting at `target` pass a native keepOpen mark on its way (its own view or an ancestor)? */
function passesKeepOpen(target: Inst): boolean {
  for (let n: Inst | null = target; n; n = n.parent) if (isHost(n) && n.props.onTouchStart === markKeepOpen) return true;
  return false;
}

const errors: string[] = [];
const original = Dimensions.get('window');
let consoleError: ReturnType<typeof jest.spyOn>;

beforeAll(async () => {
  consoleError = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a))).join(' ').slice(0, 600));
  });
  setRepositoryForTests(createRepository(createDb('details-tap-beside')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});

afterAll(() => {
  Dimensions.set({ window: original, screen: original });
  consoleError.mockRestore();
});

/** Two items of the current week whose cards the board shows. */
function boardCards(): { id: string; title: string }[] {
  const s = useAppStore.getState();
  const items = Object.values(s.items).filter((i) => i.week === s.currentWeek && i.title.length > 3);
  return items.filter((i) => root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && namesTitle(n.props.accessibilityLabel, i.title)).length === 1).map((i) => ({ id: i.id, title: i.title }));
}

/** The overlay stands open: the panel's row watches the touches (useTapBeside attaches its handlers only then). */
const overlayOpen = () => panelRow() !== undefined;

/** Two blocks of the calendar's shown week: items with a day in the current week whose block the calendar draws. */
function calendarBlocks(): { id: string; title: string }[] {
  const s = useAppStore.getState();
  return Object.values(s.items)
    .filter((i) => i.week === s.currentWeek && i.date && i.title.length > 3)
    .filter((i) => root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && namesTitle(n.props.accessibilityLabel, i.title) && passesKeepOpen(n)).length === 1)
    .map((i) => ({ id: i.id, title: i.title }));
}

/** The pinboard's cards as drawn: the card's own view (its detector's child) with its spoken name. */
const canvasCards = () => root().queryAll((n) => isHost(n) && !!n.props.testGesture && n.props.onTouchStart === markKeepOpen && n.props.accessibilityRole === 'button');
const chosenCard = () => primaryCard(useCanvasUi.getState().selected);

/** The view's main scroll view (the first native one in the view's body). */
const scrollView = () => root().queryAll((n) => n.type === 'RCTScrollView')[0];

/** All texts inside a view (its Text children), joined. */
const textsIn = (n: Inst) => n.queryAll((i) => i.type === 'Text').map((i) => [i.props.children].flat().join('')).join('|');

/** A scroll beside the panel: the finger goes down, travels 160 pt and lifts – as UIKit's scroll leaves the touch to React Native. */
async function scrollBeside(target: Inst): Promise<void> {
  await dispatch(target, 'touchStart', touchEvent('touchStart', 300, 700));
  await dispatch(target, 'touchMove', touchEvent('touchMove', 300, 680));
  await dispatch(target, 'touchMove', touchEvent('touchMove', 300, 600));
  await dispatch(target, 'touchEnd', touchEvent('touchEnd', 300, 540));
  await settle(60);
}

async function endCase(): Promise<void> {
  await screen.unmount();
  await act(async () => {
    useAppStore.getState().select(undefined);
    useCanvasUi.getState().select([]);
    useCanvasUi.getState().setPanelOpen(false);
    useCanvasUi.getState().setListMode(false);
    endCalendarPanel();
  });
  await settle(5);
  expect(errors).toEqual([]);
}

describe('details at the iPad held upright, iOS app (r14-gf13; the board beside its panel since r14-sl1)', () => {
  // r14-sl1 (E19, Robin N235 Frage 4, L-78): the board's details stand beside it from 768 px – no overlay over the board, so no
  // row that watches the touches beside it either; a tap on the board acts as on the desktop beside its in-flow panel (überholt for
  // the board: „a tap beside on anything else closes the details“, „a tap on the topbar closes them“ – they stand for the calendar's
  // and the pinboard's overlays below)
  /** The board's details are open: their X „Schließen“ is drawn. */
  const boardPanelOpen = () => screen.queryAllByLabelText('Schließen').length > 0;

  describe('Wochenboard', () => {
    it('r14-sl1: beside the board – no overlay, no row watching the touches, no full-area Pressable; X closes', async () => {
      await show('board', () => <BoardRoute />);
      const [a] = boardCards();
      await openWith(() => useAppStore.getState().select(a.id));
      expect(boardPanelOpen()).toBe(true);
      // no overlay, no row watching the touches
      expect(panel()).toBeUndefined();
      expect(overlayOpen()).toBe(false);
      expect(screen.queryByLabelText('Inspector schließen')).toBeNull();
      await act(async () => press(screen.getAllByLabelText('Schließen')[0] as unknown as Inst));
      await settle(60);
      expect(useAppStore.getState().selectedItemId).toBeUndefined();
      await endCase();
    });

    it('one tap on another card chooses it, the details stay open and show it', async () => {
      await show('board', () => <BoardRoute />);
      const [a, b] = boardCards();
      expect(b).toBeDefined();
      await openWith(() => useAppStore.getState().select(a.id));
      const card = byName(b.title, true);
      expect(passesKeepOpen(card)).toBe(true);
      await tap(card, gestureTap(card));
      expect(useAppStore.getState().selectedItemId).toBe(b.id);
      expect(boardPanelOpen()).toBe(true);
      await endCase();
    });

    // r14-al1 (E48, L-78 with N214-12/N283): the one „+“ opens the sheet „Neu“ with the chosen card's column; its „Aufgabe“ creates
    it('the „+“ and the sheet „Neu“ create beside the chosen card, the details follow the new item', async () => {
      await show('board', () => <BoardRoute />);
      const [a] = boardCards();
      await openWith(() => useAppStore.getState().select(a.id));
      const before = Object.keys(useAppStore.getState().items).length;
      // the floating „+“ (r14-al1: one, „Neu anlegen“)
      const plus = root().queryAll((n) => isHost(n) && n.props.accessibilityLabel === 'Neu anlegen')[0];
      expect(plus).toBeDefined();
      expect(passesKeepOpen(plus)).toBe(true);
      await tap(plus, () => press(plus));
      await settle(60);
      expect(boardPanelOpen()).toBe(true);
      // the sheet's „Aufgabe“ by its mark – since R14-AL1-B3 every cell's button carries such a name too (L-78)
      const add = root().queryAll((n) => isHost(n) && n.props.testID === 'newsheet-task')[0];
      expect(add).toBeDefined();
      expect(String(add.props.accessibilityLabel)).toMatch(/^Aufgabe in .+, KW \d+ anlegen$/);
      expect(passesKeepOpen(add)).toBe(true);
      await tap(add, () => press(add));
      await settle(120);
      const s = useAppStore.getState();
      expect(Object.keys(s.items).length).toBe(before + 1);
      expect(s.selectedItemId).not.toBe(a.id);
      expect(s.selectedItemId && s.items[s.selectedItemId]).toBeTruthy();
      expect(boardPanelOpen()).toBe(true);
      await endCase();
    });

    it('r14-sl1: a tap on „Aktuelle KW“ beside the panel acts there, the details stay (nothing lies over the board to close)', async () => {
      await show('board', () => <BoardRoute />);
      const [a] = boardCards();
      await openWith(() => useAppStore.getState().select(a.id));
      const corner = root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel ?? '').startsWith('Aktuelle'))[0];
      expect(corner).toBeDefined();
      const pressed = jest.fn();
      await tap(corner, () => {
        pressed();
        return press(corner);
      });
      expect(pressed).toHaveBeenCalledTimes(1);
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      expect(boardPanelOpen()).toBe(true);
      await endCase();
    });

    it('r14-sl1: the topbar has no listener beside the board’s panel – a tap on it leaves the details open (as in the web beside an in-flow panel)', async () => {
      await show('board', () => <BoardRoute />);
      const [a] = boardCards();
      await openWith(() => useAppStore.getState().select(a.id));
      expect(barWatcher()).toBeUndefined();
      const bar = byName('Kopfzeile');
      await tap(bar, () => undefined, { x: 40, y: 30 });
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      expect(boardPanelOpen()).toBe(true);
      await endCase();
    });

    it('a scroll beside keeps the details open; the scroll view lies free under the finger', async () => {
      await show('board', () => <BoardRoute />);
      const [a] = boardCards();
      await openWith(() => useAppStore.getState().select(a.id));
      const scroll = scrollView();
      expect(scroll).toBeDefined();
      expect(scroll.props.scrollEnabled).not.toBe(false);
      expect(hitTestBlockers(scroll as unknown as HitNode)).toEqual([]);
      await scrollBeside(scroll);
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      expect(boardPanelOpen()).toBe(true);
      // a native gesture that takes the touch (touchCancel: a pan, a lift) keeps them open as well
      await dispatch(scroll, 'touchStart', touchEvent('touchStart', 300, 700));
      await dispatch(scroll, 'touchCancel', touchEvent('touchCancel', 300, 700));
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      await endCase();
    });
  });

  describe('Kalender', () => {
    it('no full-area Pressable over the view; one tap on another block chooses it, the details stay open', async () => {
      await show('calendar', () => <CalendarRoute />);
      const [a, b] = calendarBlocks();
      expect(b).toBeDefined();
      await openWith(() => openCalendarDetails(a.id));
      expect(overlayOpen()).toBe(true);
      expect(fullAreaResponders()).toEqual([]);
      const block = root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && namesTitle(n.props.accessibilityLabel, b.title) && passesKeepOpen(n))[0];
      await tap(block, gestureTap(block));
      expect(useAppStore.getState().selectedItemId).toBe(b.id);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });

    it('one tap on the head’s ‹ › turns the week, the details stay open', async () => {
      await show('calendar', () => <CalendarRoute />);
      const [a] = calendarBlocks();
      await openWith(() => openCalendarDetails(a.id));
      const next = root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && / vor$/.test(String(n.props.accessibilityLabel ?? '')))[0];
      expect(next).toBeDefined();
      expect(passesKeepOpen(next)).toBe(true);
      const head = root().queryAll((n) => isHost(n) && n.props.onTouchStart === markKeepOpen && n.queryAll((i) => i === next).length > 0)[0];
      const before = textsIn(head);
      await tap(next, () => press(next));
      await settle(120);
      expect(textsIn(head)).not.toBe(before);
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });

    it('a scroll beside keeps the details open', async () => {
      await show('calendar', () => <CalendarRoute />);
      const [a] = calendarBlocks();
      await openWith(() => openCalendarDetails(a.id));
      const scroll = scrollView();
      expect(hitTestBlockers(scroll as unknown as HitNode)).toEqual([]);
      await scrollBeside(scroll);
      expect(useAppStore.getState().selectedItemId).toBe(a.id);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });
  });

  describe('Pinnwand', () => {
    /** The pinboard with its first card chosen and the details open. */
    async function pinboardOpen(): Promise<Inst[]> {
      await show('canvas', () => <PinboardRoute />);
      const cards = canvasCards();
      expect(cards.length).toBeGreaterThan(1);
      await act(async () => gestureTap(cards[0])());
      await settle(60);
      expect(chosenCard()).toBeDefined();
      await openWith(() => useCanvasUi.getState().setPanelOpen(true));
      expect(overlayOpen()).toBe(true);
      return cards;
    }

    it('no full-area Pressable over the view; one tap on another card chooses it, the details stay open', async () => {
      const cards = await pinboardOpen();
      expect(fullAreaResponders()).toEqual([]);
      const first = chosenCard();
      await tap(cards[1], gestureTap(cards[1]));
      expect(chosenCard()).toBeDefined();
      expect(chosenCard()).not.toBe(first);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });

    it('one tap on an island’s tool (+ Notiz) acts, the details stay open and follow the new card', async () => {
      await pinboardOpen();
      const first = chosenCard();
      const note = byName('+ Notiz');
      expect(passesKeepOpen(note)).toBe(true);
      await tap(note, () => press(note));
      await settle(120);
      expect(chosenCard()).toBeDefined();
      expect(chosenCard()).not.toBe(first);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });

    it('a zoom (two fingers) or a pan beside keeps the details open; a tap on the free surface closes them', async () => {
      await pinboardOpen();
      const first = chosenCard();
      const surface = root().queryAll((n) => isHost(n) && !!n.props.testGesture && n.props.onTouchStart !== markKeepOpen && (n.props.testGesture as { toGestureArray(): { handlerName: string }[] }).toGestureArray().some((g) => g.handlerName === 'PinchGestureHandler'))[0];
      expect(surface).toBeDefined();
      expect(passesKeepOpen(surface)).toBe(false);
      // zoom: the second finger comes down, Gesture Handler's pinch takes the touch
      await dispatch(surface, 'touchStart', touchEvent('touchStart', 300, 600, 2));
      await dispatch(surface, 'touchCancel', touchEvent('touchCancel', 300, 600));
      // pan: one finger travels, the surface's pan takes the touch
      await dispatch(surface, 'touchStart', touchEvent('touchStart', 300, 600));
      await dispatch(surface, 'touchMove', touchEvent('touchMove', 340, 600));
      await dispatch(surface, 'touchCancel', touchEvent('touchCancel', 340, 600));
      await settle(60);
      expect(chosenCard()).toBe(first);
      expect(overlayOpen()).toBe(true);
      // a tap on the free surface beside the panel closes the details
      await tap(surface, () => undefined);
      expect(chosenCard()).toBeUndefined();
      await endCase();
    });

    it('list: one tap on another row chooses it, the details stay open and show it', async () => {
      await show('canvas', () => <PinboardRoute />);
      await act(async () => useCanvasUi.getState().setListMode(true));
      await settle(60);
      for (let round = 0; round < 2; round++) {
        await layOut();
        await settle();
      }
      const rows = root().queryAll((n) => isHost(n) && n.props.accessibilityRole === 'button' && typeof n.props.onResponderRelease === 'function' && passesKeepOpen(n) && /: /.test(String(n.props.accessibilityLabel ?? '')));
      expect(rows.length).toBeGreaterThan(1);
      await act(async () => press(rows[0]));
      await settle(OVERLAY_ARM_MS + 80);
      const first = chosenCard();
      expect(first).toBeDefined();
      expect(overlayOpen()).toBe(true);
      await tap(rows[1], () => press(rows[1]));
      expect(chosenCard()).toBeDefined();
      expect(chosenCard()).not.toBe(first);
      expect(overlayOpen()).toBe(true);
      await endCase();
    });
  });
});
