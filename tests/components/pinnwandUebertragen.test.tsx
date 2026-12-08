// Cards onto another pinboard and „Alle auswählen“ as the iOS app does it (r14-pt, Auftrag runde14-1.0.2-teil-d Paket PT, E61,
// Abnahme (b)): at the iPad held upright and at the iPhone
// - an image card held until it lifts and let go without moving opens its menu at the card with both rows („Auf Pinnwand kopieren …“,
//   „Auf Pinnwand verschieben …“), chooses nothing and opens no page; held and dragged it moves and opens none;
// - the row opens the sheet with the pinboards (its own one cannot be chosen), a press moves the card – one undo entry, „Öffnen“;
// - a finger held on free space opens the menu of the free area, „Alle auswählen“ chooses every card and opens no page.
// What Jest cannot show (UIKit's arbitration of hold, pan and pinch on the device) is in the Handliste.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import PinboardRoute from '@/app/(tabs)/pinnwand';
import { canvasCardId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { Asset } from '@/core/domain/types';
import { GESTURE, MENU_HOLD_MS } from '@/core/physics/springs';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { CanvasCardMenuHost } from '@/ui/canvas/CanvasCardMenu';
import { canvasHost } from '@/ui/canvas/canvasActions';
import { useCanvasUi } from '@/ui/canvas/canvasUi';
import { DragProvider } from '@/ui/drag/DragContext';
import { getRepository, setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/pinnwand',
    useLocalSearchParams: () => ({}),
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// each Gesture Handler detector leaves its gesture on its child's view (as detailsTapBeside.test.tsx)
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

const IPAD = { width: 820, height: 1180 };
const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
const PICTURE: Asset = { id: 'sha256-strand', kind: 'image', mime: 'image/png', bytes: 100, width: 320, height: 200, origin: { source: 'picker' }, alt: 'Strand', createdAt: 1, updatedAt: 1 };

type Handlers = Record<string, ((...a: unknown[]) => void) | undefined>;
type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
interface Part {
  handlerName: string;
  config: Record<string, unknown>;
  handlers: Handlers;
}
const root = () => (screen as unknown as { container: Inst }).container;
const gestures = (): Part[][] => root().queryAll((i) => typeof i.type === 'string' && !!i.props.testGesture).map((i) => (i.props.testGesture as { toGestureArray(): Part[] }).toGestureArray());

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

let other = '';
let image = '';
let note = '';

async function show(d: { width: number; height: number }): Promise<void> {
  Dimensions.set({ window: { ...d, scale: 2, fontScale: 1 }, screen: { ...d, scale: 2, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...d }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <ViewKeyContext.Provider value="canvas">
              <PinboardRoute />
            </ViewKeyContext.Provider>
            <CanvasCardMenuHost />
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
}

const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x, y, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number, count = 1) => {
  const t = { id: 0, x, y, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: count, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** The card's own gestures: the shared hold and its pan, found at the card's view by its spoken name. */
function cardHold(name: RegExp): { hold: Handlers; pan: Handlers } {
  const view = root().queryAll((i) => typeof i.type === 'string' && !!i.props.testGesture && name.test(String(i.props.accessibilityLabel ?? '')))[0];
  if (!view) throw new Error(`no card ${String(name)}`);
  const parts = (view.props.testGesture as { toGestureArray(): Part[] }).toGestureArray();
  const i = parts.findIndex((p) => p.handlerName === 'LongPressGestureHandler' && p.config.minDurationMs === GESTURE.holdMs);
  expect(parts[i + 1]?.config.manualActivation).toBe(true);
  return { hold: parts[i].handlers, pan: parts[i + 1].handlers };
}

/** Held until it lifts; `move`: dragged there by the finger; then let go. */
async function holdCard(name: RegExp, move?: { x: number; y: number }): Promise<void> {
  const g = cardHold(name);
  const at = { x: 300, y: 300 };
  await act(async () => {
    g.pan.onTouchesDown?.(touch(at.x, at.y), manager());
    g.hold.onTouchesDown?.(touch(at.x, at.y), manager());
    g.pan.onBegin?.(ev(at.x, at.y));
    g.hold.onStart?.(ev(at.x, at.y));
    await Promise.resolve();
  });
  const to = move ?? at;
  await act(async () => {
    if (move) {
      g.pan.onTouchesMove?.(touch(to.x, to.y), manager());
      g.pan.onStart?.(ev(to.x, to.y));
      g.pan.onUpdate?.(ev(to.x, to.y));
    }
    g.pan.onTouchesUp?.({ ...touch(to.x, to.y), numberOfTouches: 0 }, manager());
    g.hold.onTouchesUp?.({ ...touch(to.x, to.y), numberOfTouches: 0 }, manager());
    if (move) g.pan.onEnd?.(ev(to.x, to.y), true);
    g.pan.onFinalize?.(ev(to.x, to.y), !!move);
    g.hold.onFinalize?.(ev(to.x, to.y), !move);
    await Promise.resolve();
  });
  await settle(60);
}

const routed = (): number => {
  const { router } = jest.requireMock<{ router: Record<string, { mock?: { calls: unknown[] } }> }>('expo-router');
  return (router.push.mock?.calls.length ?? 0) + (router.navigate.mock?.calls.length ?? 0);
};
const cardsOn = (canvasId: string) => [...(useAppStore.getState().canvasCards.get(canvasId)?.values() ?? [])].map((c) => c.id);

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('pinnwand-uebertragen')));
  await act(async () => {
    await useAppStore.getState().init();
    useAppStore.setState({ assets: new Map([[PICTURE.id, PICTURE]]) });
    const s = useAppStore.getState();
    // the development build starts with the sample cards: the case has its own two
    await s.removeCards(cardsOn(DEFAULT_CANVAS_ID));
    await s.placeImages(DEFAULT_CANVAS_ID, [{ assetId: PICTURE.id, x: 0, y: 0 }]);
    note = (await s.createNoteFromText(DEFAULT_CANVAS_ID, 'Koffer packen', 0, 320))!.cardId;
    other = (await s.createCanvas('Urlaub'))!;
  });
  image = canvasCardId(DEFAULT_CANVAS_ID, 'image', PICTURE.id);
});
beforeEach(() => {
  jest.useRealTimers();
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

async function endCase(): Promise<void> {
  await screen.unmount();
  await act(async () => {
    const ui = useCanvasUi.getState();
    ui.hideMenu();
    ui.showPageMenu(undefined);
    ui.showTransfer(undefined);
    ui.select([]);
  });
  await settle(5);
}

for (const [name, device] of [
  ['iPad 820 × 1180', IPAD],
  ['iPhone 390 × 844', IPHONE],
] as const) {
  describe(`the pinboard at the ${name}, iOS app (r14-pt, E61)`, () => {
    it('an image card held and let go without moving: its menu with both rows; the sheet moves it to the other pinboard – one undo entry', async () => {
      await show(device);
      const before = routed();
      await holdCard(/^Bild: Strand/);
      const menu = screen.getByLabelText('Karte: Strand');
      expect(within(menu).getByRole('menuitem', { name: 'Auf Pinnwand kopieren …' })).toBeTruthy();
      const row = within(menu).getByRole('menuitem', { name: 'Auf Pinnwand verschieben …' });
      // nothing chosen, no page opened, no undo entry, the card at its place (E1, E26)
      expect([useCanvasUi.getState().selected, routed() - before]).toEqual([[], 0]);
      expect(useAppStore.getState().canvasCards.get(DEFAULT_CANVAS_ID)?.get(image)).toMatchObject({ x: 0, y: 0 });
      expect(useCanvasUi.getState().menu?.anchor).toHaveProperty('element');
      const entries = (await getRepository().undo.all()).length;

      await userEvent.setup().press(row);
      expect(screen.queryByLabelText('Karte: Strand')).toBeNull();
      const sheet = screen.getByTestId('transfersheet');
      expect(within(sheet).getByRole('menuitem', { name: 'Allgemein – hier' }).props.accessibilityState).toMatchObject({ disabled: true });
      await userEvent.setup().press(within(sheet).getByRole('menuitem', { name: 'Auf „Urlaub“ verschieben' }));
      await settle(80);
      expect(screen.queryByTestId('transfersheet')).toBeNull();
      expect([cardsOn(DEFAULT_CANVAS_ID), cardsOn(other)]).toEqual([[note], [canvasCardId(other, 'image', PICTURE.id)]]);
      expect((await getRepository().undo.all()).length).toBe(entries + 1);
      expect(useAppStore.getState().toast).toMatchObject({ text: 'Karte auf „Urlaub“ verschoben', canUndo: true, action: { label: 'Öffnen' } });
      await act(async () => {
        await useAppStore.getState().undo();
      });
      expect([cardsOn(DEFAULT_CANVAS_ID).sort(), cardsOn(other)]).toEqual([[image, note].sort(), []]);
      await endCase();
    });

    it('held and dragged it moves and opens no menu', async () => {
      await show(device);
      await holdCard(/^Bild: Strand/, { x: 380, y: 420 });
      expect(screen.queryByLabelText(/^Karte/)).toBeNull();
      expect(useAppStore.getState().canvasCards.get(DEFAULT_CANVAS_ID)?.get(image)?.y).not.toBe(0);
      await act(async () => {
        await useAppStore.getState().undo();
      });
      await endCase();
    });

    it('a finger held on free space: the menu of the free area, „Alle auswählen“ chooses every card and opens no page; on a card it is the card`s', async () => {
      await show(device);
      const surface = gestures().find((g) => g.some((p) => p.handlerName === 'LongPressGestureHandler' && p.config.minDurationMs === MENU_HOLD_MS))!;
      const hold = surface.find((p) => p.handlerName === 'LongPressGestureHandler')!.handlers;
      const tap = surface.find((p) => p.handlerName === 'TapGestureHandler')!.handlers;
      // on a card the surface's hold gives up: its own hold lifts it (the first card lies at the world's origin in the start view)
      const cam = canvasHost()!.camera();
      const onCard = { x: (40 - cam.x) * cam.zoom, y: (40 - cam.y) * cam.zoom };
      const refuse = manager();
      hold.onTouchesDown?.(touch(onCard.x, onCard.y), refuse);
      expect(refuse.fail).toHaveBeenCalled();
      // right of both cards (every view here got the screen's height from the layout pass, the note too)
      const free = { x: (1200 - cam.x) * cam.zoom, y: (40 - cam.y) * cam.zoom };
      const accept = manager();
      const before = routed();
      await act(async () => {
        hold.onTouchesDown?.(touch(free.x, free.y), accept);
        hold.onStart?.(ev(free.x, free.y));
        await Promise.resolve();
      });
      expect(accept.fail).not.toHaveBeenCalled();
      const menu = screen.getByLabelText('Pinnwand: Allgemein');
      await userEvent.setup().press(within(menu).getByRole('menuitem', { name: 'Alle auswählen' }));
      expect([...useCanvasUi.getState().selected].sort()).toEqual([image, note].sort());
      // the finger's release is no tap on free space: the choice stays
      await act(async () => {
        tap.onEnd?.(ev(free.x, free.y), true);
        await Promise.resolve();
      });
      expect(useCanvasUi.getState().selected).toHaveLength(2);
      expect(routed()).toBe(before);
      await endCase();
    });
  });
}
