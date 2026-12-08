// r13-g13 (Robin V395): the board corner natively (jest-expo renders as iOS, the iPad app) – the align button is there from the
// start, without web marks, and unusable until the corner reports that the current week is off its place (the state itself is
// decided on the UI thread: tests/unit/currentWeekCue.test.ts and tests/web/r13-g13.spec.ts). Its hit area at the touch is 44 × 44
// inside the corner, its face 28 × 28; the place follows alignButtonPlace (beside "WOCHE" in the 104-px corner, in its place in
// the narrow one).

// Nachbesserung r14-hw (R14-HW-B4; Auftrag runde14-1.0.2-teil-d E43): „WOCHE“ is the button „Woche wählen“ natively – a press opens
// the calendar's window „Springen zu“ on the week in view, a picked day hands its week to onPickWeek; in the columns edit mode and
// while „Aktuelle KW“ stands in its place it is no target – then the board's menu („Woche wählen …“, requestBoardWeekPick) opens
// the same window (R14-HW-B2). The corner's state is reckoned at render here (the reaction runs then, as in wochenstreifen.test.tsx).

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { useLayoutEffect } from 'react';
import { StyleSheet } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

import type { IsoWeek } from '@/core/domain/types';
import { ALIGN_FACE_TOUCH, alignButtonPlace } from '@/core/layout/currentWeekCue';
import { CurrentWeekCorner } from '@/ui/board/CurrentWeekButton';
import { requestBoardWeekPick } from '@/ui/common/WeekJump';
import { type DragShared, DragProvider, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';

import { makeTheme } from './helpers';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => undefined } }));
// the trigger's window rectangle: Jest has no layout
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 8, y: 60, width: 63, height: 44 }, null),
}));

const theme = makeTheme('lite');

type Host = { props: Record<string, unknown>; parent: Host | null };
/** The button's hit area: its own size and the place of the fading box that holds it. */
function hitArea(button: Host): { left: number; top: number; width: number; height: number } {
  const own = StyleSheet.flatten(button.props.style as object) as { width: number; height: number };
  let box = button.parent;
  while (box && (StyleSheet.flatten(box.props.style as object) as { left?: number } | undefined)?.left === undefined) box = box.parent;
  const at = StyleSheet.flatten(box?.props.style as object) as { left: number; top: number };
  return { left: at.left, top: at.top, width: own.width, height: own.height };
}

function corner(kwWidth: number, margin: number) {
  return (
    <DragProvider>
      <CurrentWeekCorner
        theme={theme}
        kwWidth={kwWidth}
        margin={margin}
        top={8}
        height={44}
        scrollAreaH={makeMutable(700)}
        currentRow={40}
        currentLabel="KW 41"
        touch
        editing={false}
        onPress={() => undefined}
        endReserve={96}
      />
    </DragProvider>
  );
}

describe('CurrentWeekCorner natively (r13-g13)', () => {
  it('the align button is mounted, named, hidden from assistive tech and disabled until it may be used; no web marks', async () => {
    await render(corner(88, 16));
    const button = screen.getByLabelText('Aktuelle KW 41 ausrichten', { includeHiddenElements: true });
    expect(button).toHaveProp('accessibilityElementsHidden', true);
    expect(button).toHaveProp('importantForAccessibility', 'no-hide-descendants');
    expect(button.props.dataSet).toBeUndefined();
    expect(button).toBeDisabled();
    // the pill as before, also unusable while the current week is in view
    expect(screen.getByLabelText('Aktuelle KW 41, nach oben', { includeHiddenElements: true })).toHaveProp('accessibilityElementsHidden', true);
  });

  it('touch: a 44 × 44 hit area inside the 104-px corner, ending at the first lane, around a 28-px face beside "WOCHE"', async () => {
    await render(corner(88, 16));
    const button = screen.getByLabelText('Aktuelle KW 41 ausrichten', { includeHiddenElements: true });
    const hit = hitArea(button as unknown as Host);
    const place = alignButtonPlace(104, 16, true, 44);
    expect(place.beside).toBe(true);
    expect(hit).toMatchObject({ left: place.hitLeft, width: 44, height: 44, top: 0 });
    expect(hit.left + hit.width).toBeLessThanOrEqual(104);
    const face = StyleSheet.flatten(button.children.map((c) => (typeof c === 'string' ? null : c))[0]?.props.style) as { width: number; height: number; marginLeft: number };
    expect(face).toMatchObject({ width: ALIGN_FACE_TOUCH, height: ALIGN_FACE_TOUCH, marginLeft: place.faceLeft - place.hitLeft });
  });

  it('narrow KW column (iPad portrait, 56 + 8): the button stands in the place of "WOCHE", its hit area from the left edge', async () => {
    await render(corner(56, 8));
    const button = screen.getByLabelText('Aktuelle KW 41 ausrichten', { includeHiddenElements: true });
    const hit = hitArea(button as unknown as Host);
    expect(alignButtonPlace(64, 8, true, 44).beside).toBe(false);
    expect(hit).toMatchObject({ left: 0, width: 44 });
  });
});

describe('„WOCHE“ opens the week picker natively (r14-hw E43; Nachbesserung R14-HW-B4, B2, G5)', () => {
  // useAnimatedReaction at render: the prepared value, and the reaction when it changed (as Reanimated's mapper does per frame)
  const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
  let saved: unknown;
  beforeAll(() => {
    saved = reanimatedMock.useAnimatedReaction;
    reanimatedMock.useAnimatedReaction = (prepare: () => unknown, react: (v: unknown, prev: unknown) => void) => {
      const reactLib = jest.requireActual<typeof import('react')>('react');
      const [slot] = reactLib.useState(() => ({ seen: false, v: undefined as unknown }));
      const v = prepare();
      if (!slot.seen || slot.v !== v) {
        react(v, slot.seen ? slot.v : null);
        slot.seen = true;
        slot.v = v;
      }
    };
    useAppStore.setState({ today: '2026-11-26', currentWeek: '2026-W48' });
  });
  afterAll(() => {
    reanimatedMock.useAnimatedReaction = saved;
  });

  const drag: { d?: DragShared } = {};
  function Capture() {
    const d = useDragShared();
    useLayoutEffect(() => {
      drag.d = d;
    });
    return null;
  }
  function pickCorner(props: { editing: boolean; onPick: (w: IsoWeek) => void; kwWidth?: number; margin?: number }) {
    return (
      <DragProvider>
        <Capture />
        <CurrentWeekCorner
          theme={theme}
          kwWidth={props.kwWidth ?? 88}
          margin={props.margin ?? 16}
          top={0}
          height={44}
          scrollAreaH={makeMutable(700)}
          currentRow={0}
          currentLabel="KW 48"
          touch
          editing={props.editing}
          onPress={() => undefined}
          endReserve={96}
          weekInView={() => '2026-W48'}
          onPickWeek={props.onPick}
        />
      </DragProvider>
    );
  }
  const dialog = () => screen.queryAllByLabelText('Woche wählen', { includeHiddenElements: true }).find((e) => e.props.role === 'dialog') ?? null;
  const weekButton = () => screen.getAllByLabelText('Woche wählen', { includeHiddenElements: true }).find((e) => e.props.role !== 'dialog')!;

  it('a press opens „Springen zu“ on the week in view; a picked day hands its week over and closes it; the face 4 px clear of the bar', async () => {
    const user = userEvent.setup();
    const onPick = jest.fn();
    await render(pickCorner({ editing: false, onPick }));
    const button = screen.getByRole('button', { name: 'Woche wählen' });
    expect(button).not.toBeDisabled();
    // R14-HW-G5: the hit is the corner's 44 px, the face inside it 36 px (4 px from the bar above and the rows below)
    expect((StyleSheet.flatten(button.props.style as object) as { height: number }).height).toBe(44);
    expect(dialog()).toBeNull();
    await user.press(button);
    expect(dialog()).not.toBeNull();
    expect(screen.getByText('SPRINGEN ZU')).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    await user.press(screen.getByRole('button', { name: 'Donnerstag, 3. Dezember 2026, KW 49' }));
    expect(onPick).toHaveBeenCalledWith('2026-W49');
    expect(dialog()).toBeNull();
  });

  // r14-nf (E63, R14-HW-G3): the calendar title's ˅ – beside the word in the wide corner, in a second line in the narrow one
  it('carries the ˅: wide corner 16 px, 10 after the word, ink2, in ink while the window is open', async () => {
    const user = userEvent.setup();
    await render(pickCorner({ editing: false, onPick: jest.fn() }));
    const icon = () => screen.getByTestId('icon-ChevronDown', { includeHiddenElements: true });
    expect(icon()).toHaveProp('width', 16);
    expect(icon()).toHaveProp('strokeWidth', 2);
    expect(icon()).toHaveProp('stroke', theme.c.ink2);
    const box = StyleSheet.flatten(screen.getByTestId('weekchevron-beside', { includeHiddenElements: true }).props.style as object) as { marginLeft: number; width: number };
    expect(box).toMatchObject({ marginLeft: 10, width: 16 });
    await user.press(screen.getByRole('button', { name: 'Woche wählen' }));
    expect(icon()).toHaveProp('stroke', theme.c.ink);
  });

  // Nachbesserung r14-nf (R14-NF-B1): with 10 px the stroke touched the face's end there
  it('carries the ˅: frozen pane of a board that scrolls sideways (88) 4 px after the word, 3 px from its box to the face’s end', async () => {
    await render(pickCorner({ editing: false, onPick: jest.fn(), kwWidth: 88, margin: 0 }));
    expect(screen.getByTestId('icon-ChevronDown', { includeHiddenElements: true })).toHaveProp('width', 16);
    const mark = screen.getByTestId('weekchevron-beside', { includeHiddenElements: true });
    expect(StyleSheet.flatten(mark.props.style as object) as object).toMatchObject({ marginLeft: 4, width: 16, marginRight: 0 });
    expect(StyleSheet.flatten(mark.parent?.props.style as object) as object).toMatchObject({ paddingLeft: 8, paddingRight: 3 });
  });

  it('carries the ˅: narrow corner (56 + 8) 12 px in a second line, both lines as high as the pill’s, the touch target 44', async () => {
    await render(pickCorner({ editing: false, onPick: jest.fn(), kwWidth: 56, margin: 8 }));
    const icon = screen.getByTestId('icon-ChevronDown', { includeHiddenElements: true });
    expect(icon).toHaveProp('width', 12);
    expect(screen.queryByTestId('weekchevron-beside', { includeHiddenElements: true })).toBeNull();
    const line = StyleSheet.flatten(screen.getByTestId('weekchevron-below', { includeHiddenElements: true }).props.style as object) as { height: number };
    expect(line.height).toBe(15);
    expect((StyleSheet.flatten(screen.getByText('WOCHE').props.style as object) as { lineHeight: number }).lineHeight).toBe(15);
    expect((StyleSheet.flatten(screen.getByRole('button', { name: 'Woche wählen' }).props.style as object) as { height: number; minWidth: number })).toMatchObject({ height: 44, minWidth: 44 });
  });

  it('in the columns edit mode it is no target: disabled and hidden from assistive technology', async () => {
    const user = userEvent.setup();
    const onPick = jest.fn();
    await render(pickCorner({ editing: true, onPick }));
    const button = weekButton();
    expect(button).toBeDisabled();
    expect(button).toHaveProp('accessibilityElementsHidden', true);
    await user.press(button);
    expect(dialog()).toBeNull();
  });

  it('while „Aktuelle KW“ stands in its place it is no target; the menu „Woche wählen …“ opens the same window and the pick arrives', async () => {
    const user = userEvent.setup();
    const onPick = jest.fn();
    const { rerender } = await render(pickCorner({ editing: false, onPick }));
    // the current week (row 0) far above the view: the pill
    const d = drag.d!;
    d.geometry.value = { rowTops: [0, 300, 600], rowHeights: [300, 300, 300] } as unknown as typeof d.geometry.value;
    d.totalHeight.value = 10000;
    d.scrollY.value = 3000;
    await rerender(pickCorner({ editing: false, onPick }));
    await act(async () => undefined);
    expect(screen.getByLabelText('Aktuelle KW 48, nach oben', { includeHiddenElements: true })).toHaveProp('accessibilityElementsHidden', false);
    const button = weekButton();
    expect(button).toBeDisabled();
    expect(button).toHaveProp('accessibilityElementsHidden', true);
    // R14-HW-B2: the board's menu row – the window docks under the menu's button
    await act(async () => {
      expect(requestBoardWeekPick({ rect: { x: 1000, y: 10, width: 36, height: 36 }, el: null })).toBe(true);
    });
    expect(dialog()).not.toBeNull();
    // the window stands beside the word's hidden layer (not inside it): reachable and visible to assistive technology
    await user.press(screen.getByRole('button', { name: 'Montag, 30. November 2026, KW 49' }));
    expect(onPick).toHaveBeenCalledWith('2026-W49');
    expect(dialog()).toBeNull();
    d.geometry.value = null;
    d.scrollY.value = 0;
  });
});
