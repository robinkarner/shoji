// The shared hold gesture (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirements 1 to 4 and 6; Robin N214: „dann freest es.
// Dann kann ich nicht mehr Drag and Drop machen“). Natively an element no longer lifts by Pan.activateAfterLongPress (its iOS timer
// lifted after the pan had failed, without an end) but by a LongPress, and the pan takes over from the first move
// (src/ui/drag/holdGesture.ts). First on the real board as the iPad app (jest-expo renders as iOS): its controller is taken from
// the render and a card's gesture is driven as Gesture Handler calls it natively – the hold, then the pan. Then the gesture itself
// with a site that only records its callbacks: the site's press callback once per first finger, and the gesture's own net. The
// wiring at each of the nine places: holdGestureSites.test.tsx.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';
import { type ComposedGesture, Gesture } from 'react-native-gesture-handler';

import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { LIFT_NET } from '@/core/physics/liftNet';
import { Board } from '@/ui/board/Board';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_IDLE, PHASE_LIFTED, PHASE_PRESSING } from '@/ui/drag/DragContext';
import { isDragBusyJs } from '@/ui/drag/dragBusy';
import { holdToDrag, liftAfterHold } from '@/ui/drag/holdGesture';
import type { BoardDragController } from '@/ui/drag/useBoardDrag';
import { useAppStore } from '@/ui/state/appStore';
import { selectingShared } from '@/ui/state/boardSelection';
import { type ItemMenuRequest, useItemMenu, useTitleEdit } from '@/ui/state/itemUi';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
// the board's drag controller and the drag context as the board renders them
const mockBoard: { controller?: BoardDragController; d?: DragShared } = {};
jest.mock('@/ui/drag/useBoardDrag', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/useBoardDrag')>('@/ui/drag/useBoardDrag');
  const context = jest.requireActual<typeof import('@/ui/drag/DragContext')>('@/ui/drag/DragContext');
  return {
    ...actual,
    useBoardDrag: (...args: Parameters<typeof actual.useBoardDrag>) => {
      const controller = actual.useBoardDrag(...args);
      mockBoard.controller = controller;
      mockBoard.d = context.useDragShared();
      return controller;
    },
  };
});

type H = Record<string, (...a: unknown[]) => void>;
interface Card {
  hold: H;
  pan: H;
}

const column = (i: number): Column => ({ id: `col-${i + 1}`, name: `Spalte ${i + 1}`, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

function setBoard(): string {
  const week = useAppStore.getState().currentWeek;
  const items: Record<string, Item> = {
    'it-1': { id: 'it-1', title: 'Erste Aufgabe', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
    'it-2': { id: 'it-2', title: 'Zweite Aufgabe', columnId: 'col-2', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
  };
  useAppStore.setState({
    columns: [column(0), column(1), column(2)],
    items,
    selectedItemId: undefined,
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] },
  });
  return week;
}

const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 10, y: 10, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number, count = 1) => {
  const t = { id: count - 1, x: 10, y: 10, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: count, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });
type M = ReturnType<typeof manager>;

const dispatch = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

let week = '';
async function renderBoard(): Promise<{ c: BoardDragController; d: DragShared }> {
  week = setBoard();
  await render(
    <DragProvider>
      <Board inspectorWidth={0} />
    </DragProvider>,
  );
  await act(async () => {});
  const c = mockBoard.controller;
  const d = mockBoard.d;
  if (!c || !d) throw new Error('board controller not rendered');
  // the board laid its cards out and published them: the lift finds the card in its cell
  expect(d.geometry.value).not.toBeNull();
  expect(d.cardTargets.value['it-1']).toBeDefined();
  return { c, d };
}

/** The card's native drag gesture: Simultaneous(hold, pan). */
function cardGesture(c: BoardDragController, id: string, columnId: string): Card {
  const g = c.makeCardGesture(id, week, columnId) as ComposedGesture;
  const parts = g.toGestureArray();
  expect(parts).toHaveLength(2);
  const [hold, pan] = parts;
  expect(hold.handlerName).toBe('LongPressGestureHandler');
  expect(pan.handlerName).toBe('PanGestureHandler');
  expect(pan.config.manualActivation).toBe(true);
  // no activateAfterLongPress natively any more (its timer lifted after a fail, N214-3)
  expect(pan.config.activateAfterLongPress).toBeUndefined();
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

/** The first finger goes down on the card: both recognizers get it, the pan begins. */
async function press(card: Card, x = 100, y = 200): Promise<{ mp: M; mh: M }> {
  const mp = manager();
  const mh = manager();
  await dispatch(() => {
    card.pan.onTouchesDown(touch(x, y), mp);
    card.hold.onTouchesDown(touch(x, y), mh);
    card.pan.onBegin(ev(x, y));
  });
  return { mp, mh };
}

const original = Dimensions.get('window');
beforeAll(() => {
  // iPad held landscape (1024 × 768 pt), as the iPad app runs it
  Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});
// fake timers throughout: a lift arms the nets' JS timers (up to LIFT_NET.silentMs), none may outlive its test
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
});
afterEach(() => {
  jest.useRealTimers();
  selectingShared.value = 0;
  mockBoard.controller = undefined;
  mockBoard.d = undefined;
  menus.length = 0;
  useItemMenu.getState().hide();
  useTitleEdit.getState().stop();
});

/** r14-mt (E26): every menu request since the test began (a hold let go without a move asks for the element's menu once). */
const menus: ItemMenuRequest[] = [];
useItemMenu.subscribe((s, prev) => {
  if (s.request && s.request !== prev.request) menus.push(s.request);
});
/** The card's rest rectangle in the window, as the board lays it out (where the ghost springs back to). */
function restRect(d: DragShared, id: string): { width: number; height: number } {
  const t = d.cardTargets.value[id];
  return { width: t.w, height: t.h };
}

/** Time passes: the nets' JS timers fire, their looks run (scheduleOnUI is a 0-ms timer in the worklets mock). */
const pass = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
};

describe('native board: the shared hold gesture lifts, the pan takes over (r14-gf2)', () => {
  it('the hold lifts; the pan is asked once to activate at the first move, carries the drag and its end', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const { mp } = await press(card);
    expect(d.phase.value).toBe(PHASE_PRESSING);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).toBe('it-1');
    await dispatch(() => {
      card.pan.onTouchesMove(touch(102, 203), mp);
      card.pan.onTouchesMove(touch(104, 206), mp);
    });
    expect(mp.activate).toHaveBeenCalledTimes(1);
    expect(mp.fail).not.toHaveBeenCalled();
    // the pan's own start no longer lifts (the hold did): the drag stays the same
    await dispatch(() => card.pan.onStart(ev(104, 206)));
    expect(d.activeId.value).toBe('it-1');
    await dispatch(() => card.pan.onUpdate(ev(140, 260)));
    expect(d.phase.value).toBe(PHASE_DRAGGING);
    await dispatch(() => {
      card.pan.onTouchesUp(touch(140, 260), mp);
      card.pan.onEnd(ev(140, 260), true);
      card.pan.onFinalize(ev(140, 260), true);
      card.hold.onFinalize(ev(140, 260), true);
    });
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
  });

  it.each([
    ['the pan finishes first', true],
    ['the hold finishes first', false],
  ])('held and let go without moving (%s): the hold’s end releases the lift as the pan’s end did', async (_name, panFirst) => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const { mp } = await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    expect(d.phase.value).toBe(PHASE_LIFTED);
    await dispatch(() => {
      card.pan.onTouchesUp(touch(100, 200), mp);
      // the pan never activated: it fails at the release; the hold ends
      if (panFirst) card.pan.onFinalize(ev(100, 200), false);
      card.hold.onFinalize(ev(100, 200), true);
      if (!panFirst) card.pan.onFinalize(ev(100, 200), false);
    });
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
    // r14-gf3 (E1, Robin N215-3): at the touch a lift let go in place is a cancel – nothing is chosen, no details (until then the
    // long tap of rule D4 chose the card)
    expect(useAppStore.getState().selectedItemId).toBeUndefined();
    // r14-mt (E26, Robin N235): … and the card's menu opens at the card – exactly one request, with its rest rectangle (E24)
    expect(menus).toHaveLength(1);
    expect(menus[0]).toMatchObject({ itemId: 'it-1', inlineEdit: true, rect: restRect(d, 'it-1') });
    expect(menus[0].rect!.width).toBeGreaterThan(0);
    // nothing was moved: no undo entry, the card in its cell
    expect(useAppStore.getState().items['it-1']).toMatchObject({ columnId: 'col-1', week });
  });

  it('r14-mt: a finger’s tremor up to HOLD_SLOP after the lift, then let go – the menu opens; the card stays in its cell', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const { mp } = await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    // the first move hands the drag to the pan (natively at once): its moves and its end
    await dispatch(() => card.pan.onTouchesMove(touch(103, 202), mp));
    await dispatch(() => card.pan.onStart(ev(103, 202)));
    await dispatch(() => card.pan.onUpdate(ev(106, 207)));
    await dispatch(() => {
      card.pan.onTouchesUp(touch(106, 207), mp);
      card.pan.onEnd(ev(106, 207), true);
      card.pan.onFinalize(ev(106, 207), true);
      card.hold.onFinalize(ev(106, 207), true);
    });
    expect(menus).toHaveLength(1);
    expect(menus[0]).toMatchObject({ itemId: 'it-1', rect: restRect(d, 'it-1') });
    expect(useAppStore.getState().items['it-1']).toMatchObject({ columnId: 'col-1', week });
  });

  it('r14-mt: a move beyond HOLD_SLOP since the lift is a drag – no menu, also when the finger came back to its place', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const { mp } = await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    await dispatch(() => card.pan.onTouchesMove(touch(104, 200), mp));
    await dispatch(() => card.pan.onStart(ev(104, 200)));
    await dispatch(() => card.pan.onUpdate(ev(130, 200)));
    await dispatch(() => card.pan.onUpdate(ev(100, 200)));
    await dispatch(() => {
      card.pan.onTouchesUp(touch(100, 200), mp);
      card.pan.onEnd(ev(100, 200), true);
      card.pan.onFinalize(ev(100, 200), true);
      card.hold.onFinalize(ev(100, 200), true);
    });
    expect(d.phase.value).not.toBe(PHASE_LIFTED);
    expect(menus).toHaveLength(0);
  });

  it('r14-mt: while its title is being written, holding stays as it was – no menu (E26)', async () => {
    const { c } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    await act(async () => useTitleEdit.getState().start('it-1', false, true));
    const { mp } = await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    await dispatch(() => {
      card.pan.onTouchesUp(touch(100, 200), mp);
      card.pan.onFinalize(ev(100, 200), false);
      card.hold.onFinalize(ev(100, 200), true);
    });
    expect(menus).toHaveLength(0);
  });

  it('after the pan failed or was cancelled the hold never lifts (requirement 2)', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    await press(card);
    // the pan failed (natively: another recognizer won the arbitration; its end comes, the hold's timer still runs)
    await dispatch(() => card.pan.onFinalize(ev(100, 200), false));
    expect(d.phase.value).toBe(PHASE_IDLE);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
    await dispatch(() => card.hold.onFinalize(ev(100, 200), true));
    expect(d.phase.value).toBe(PHASE_IDLE);
  });

  it('a move beyond 10 pt before the hold gives the press to the scroll: pan and hold fail; within 10 pt both wait', async () => {
    const { c } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const { mp, mh } = await press(card);
    await dispatch(() => {
      card.pan.onTouchesMove(touch(106, 208), mp);
      card.hold.onTouchesMove(touch(106, 208), mh);
    });
    expect(mp.fail).not.toHaveBeenCalled();
    expect(mh.fail).not.toHaveBeenCalled();
    await dispatch(() => {
      card.pan.onTouchesMove(touch(100, 211), mp);
      card.hold.onTouchesMove(touch(100, 211), mh);
    });
    expect(mp.fail).toHaveBeenCalled();
    expect(mh.fail).toHaveBeenCalled();
    expect(mp.activate).not.toHaveBeenCalled();
  });

  it('where the card refuses the press (mode „Auswählen“), the hold fails as well as the pan – whichever gets the finger first', async () => {
    const { c } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    selectingShared.value = 1;
    const { mp, mh } = await press(card);
    expect(mp.fail).toHaveBeenCalled();
    expect(mh.fail).toHaveBeenCalled();
    // the next press, the hold first
    const mh2 = manager();
    const mp2 = manager();
    await dispatch(() => {
      card.hold.onTouchesDown(touch(100, 200), mh2);
      card.pan.onTouchesDown(touch(100, 200), mp2);
    });
    expect(mh2.fail).toHaveBeenCalled();
    expect(mp2.fail).toHaveBeenCalled();
  });

  it('a second finger before the pan took over cancels the lift; the card springs home', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    expect(d.phase.value).toBe(PHASE_LIFTED);
    const mp = manager();
    const mh = manager();
    await dispatch(() => {
      card.pan.onTouchesDown(touch(160, 200, 2), mp);
      card.hold.onTouchesDown(touch(160, 200, 2), mh);
    });
    expect(mp.fail).toHaveBeenCalled();
    expect(mh.fail).toHaveBeenCalled();
    await dispatch(() => {
      card.pan.onFinalize(ev(100, 200), false);
      card.hold.onFinalize(ev(100, 200), false);
    });
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
    expect(useAppStore.getState().selectedItemId).toBeUndefined();
    // r14-mt (E26): a second finger is no release – no menu
    expect(menus).toHaveLength(0);
  });
});

describe('native board: a lift without an end no longer locks dragging (r14-gf2, the net)', () => {
  it('lifted and no end: once the finger is reported gone, the lift ends after the grace, ghost and dragBusy are free, and another card lifts', async () => {
    const { c, d } = await renderBoard();
    const card = cardGesture(c, 'it-1', 'col-1');
    const other = cardGesture(c, 'it-2', 'col-2');
    await press(card);
    await dispatch(() => card.hold.onStart(ev(100, 200)));
    expect(d.activeId.value).toBe('it-1');
    expect(isDragBusyJs()).toBe(true);
    // whatever the cause, no end comes; the pan's pointers are cancelled when the touch sequence ends
    await dispatch(() => card.pan.onTouchesCancelled(touch(100, 200), manager()));
    await pass(LIFT_NET.goneGraceMs + 50);
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
    // requirement 6: the cleanup freed the ghost – nothing waits for a drag any more (the day clock, the routines)
    expect(isDragBusyJs()).toBe(false);
    // r14-mt (E26): an end by the net is no release – no menu
    expect(menus).toHaveLength(0);
    const { mp } = await press(other, 400, 200);
    expect(mp.fail).not.toHaveBeenCalled();
    await dispatch(() => other.hold.onStart(ev(400, 200)));
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).toBe('it-2');
  });
});

// The gesture at any site: a pan that only records its callbacks (the site), driven as Gesture Handler calls it natively
const siteLog: string[] = [];
const siteRefuses = { on: false };
function sitePan() {
  return Gesture.Pan()
    .onTouchesDown((_e, m) => {
      'worklet';
      siteLog.push('down');
      if (siteRefuses.on) m.fail();
    })
    .onStart(() => {
      'worklet';
      siteLog.push('start');
    })
    .onEnd((_e, ok) => {
      'worklet';
      siteLog.push(`end ${ok}`);
    })
    .onFinalize((_e, ok) => {
      'worklet';
      siteLog.push(`finalize ${ok}`);
    });
}
function site(): Card {
  const [hold, pan] = holdToDrag(sitePan(), 250, 'test').toGestureArray();
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}
const lifted = (x: number, y: number) => ({ ...touch(x, y), numberOfTouches: 0 });

describe('the shared hold gesture at any site (r14-gf2)', () => {
  beforeEach(() => {
    siteLog.length = 0;
    siteRefuses.on = false;
  });

  it('the site’s press callback runs once for the first finger, whichever recognizer gets it first; its refusal fails both (R14-GF2-B1)', async () => {
    for (const holdFirst of [false, true]) {
      siteLog.length = 0;
      siteRefuses.on = holdFirst;
      const g = site();
      const mp = manager();
      const mh = manager();
      await dispatch(() => {
        if (holdFirst) g.hold.onTouchesDown(touch(100, 200), mh);
        g.pan.onTouchesDown(touch(100, 200), mp);
        if (!holdFirst) g.hold.onTouchesDown(touch(100, 200), mh);
      });
      expect(siteLog).toEqual(['down']);
      expect(mp.fail).toHaveBeenCalledTimes(holdFirst ? 1 : 0);
      expect(mh.fail).toHaveBeenCalledTimes(holdFirst ? 1 : 0);
    }
  });

  it('natively liftAfterHold builds the hold gesture, with the pan’s enabled state and the gestures it runs alongside', () => {
    const pinch = Gesture.Pinch();
    const g = liftAfterHold(sitePan().enabled(false).simultaneousWithExternalGesture(pinch), 250, 'test') as ComposedGesture;
    const [hold, pan] = g.toGestureArray();
    expect(hold.handlerName).toBe('LongPressGestureHandler');
    expect(hold.config.enabled).toBe(false);
    expect(hold.config.simultaneousWith).toContain(pinch);
    expect(pan.config.manualActivation).toBe(true);
    expect(pan.config.activateAfterLongPress).toBeUndefined();
  });

  it('in the web liftAfterHold activates the pan by the hold’s timer only – no activation distance a slow swipe reaches (R14-KS-B2)', () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const pan = liftAfterHold(sitePan(), 250, 'test') as ReturnType<typeof sitePan>;
      expect(pan.handlerName).toBe('PanGestureHandler');
      expect(pan.config.activateAfterLongPress).toBe(250);
      // Gesture Handler's web pan fails beyond 15 px before the hold; its default activation distance is the same 15 px (`>=`), so
      // a move landing exactly 15 px from the press activated it before the hold – the distance now lies out of any finger's reach
      expect(pan.config.minDist).toBeGreaterThanOrEqual(1e6);
      expect(pan.config.manualActivation).toBeUndefined();
    } finally {
      os.restore();
    }
  });

  it('the net: lifted, every finger gone and no end – after the grace the site gets onEnd(false) and onFinalize(false) once; a late end changes nothing', async () => {
    const g = site();
    await dispatch(() => {
      g.pan.onTouchesDown(touch(100, 200), manager());
      g.hold.onTouchesDown(touch(100, 200), manager());
      g.hold.onStart(ev(100, 200));
    });
    expect(siteLog).toEqual(['down', 'start']);
    await dispatch(() => g.hold.onTouchesUp(lifted(100, 200), manager()));
    await pass(LIFT_NET.goneGraceMs - 50);
    expect(siteLog).toEqual(['down', 'start']);
    await pass(100);
    expect(siteLog).toEqual(['down', 'start', 'end false', 'finalize false']);
    await dispatch(() => {
      g.pan.onFinalize(ev(100, 200), false);
      g.hold.onFinalize(ev(100, 200), true);
    });
    expect(siteLog).toEqual(['down', 'start', 'end false', 'finalize false']);
  });

  it('the net: a lift never taken over and without any touch event ends after the silence; the pan then fails at its next move', async () => {
    const g = site();
    await dispatch(() => {
      g.pan.onTouchesDown(touch(100, 200), manager());
      g.hold.onTouchesDown(touch(100, 200), manager());
      g.hold.onStart(ev(100, 200));
    });
    await pass(LIFT_NET.silentMs - 100);
    expect(siteLog).toEqual(['down', 'start']);
    await pass(200);
    expect(siteLog).toEqual(['down', 'start', 'end false', 'finalize false']);
    const mp = manager();
    await dispatch(() => g.pan.onTouchesMove(touch(130, 240), mp));
    expect(mp.fail).toHaveBeenCalled();
    expect(mp.activate).not.toHaveBeenCalled();
  });

  it('the net: the element’s next press ends a lift that never ended, then begins anew', async () => {
    const g = site();
    await dispatch(() => {
      g.pan.onTouchesDown(touch(100, 200), manager());
      g.hold.onTouchesDown(touch(100, 200), manager());
      g.hold.onStart(ev(100, 200));
    });
    await dispatch(() => {
      g.pan.onTouchesDown(touch(120, 220), manager());
      g.hold.onTouchesDown(touch(120, 220), manager());
    });
    expect(siteLog).toEqual(['down', 'start', 'end false', 'finalize false', 'down']);
    await dispatch(() => g.hold.onStart(ev(120, 220)));
    expect(siteLog.at(-1)).toBe('start');
  });

  it('a drag the pan took over and that ends normally gets exactly one end; the grace after it changes nothing', async () => {
    const g = site();
    const mp = manager();
    await dispatch(() => {
      g.pan.onTouchesDown(touch(100, 200), mp);
      g.hold.onTouchesDown(touch(100, 200), manager());
      g.hold.onStart(ev(100, 200));
      g.pan.onTouchesMove(touch(104, 206), mp);
      g.pan.onStart(ev(104, 206));
      g.pan.onTouchesUp(lifted(140, 260), mp);
      g.hold.onTouchesUp(lifted(140, 260), manager());
      g.pan.onEnd(ev(140, 260), true);
      g.pan.onFinalize(ev(140, 260), true);
      g.hold.onFinalize(ev(140, 260), true);
    });
    await pass(LIFT_NET.silentMs + 100);
    expect(siteLog).toEqual(['down', 'start', 'end true', 'finalize true']);
  });
});
