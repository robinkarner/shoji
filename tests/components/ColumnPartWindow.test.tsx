// The window of one part of a column natively (r13-fk1, R13-FK1-B1): the phone's sheet rises over the on-screen keyboard whenever
// it is up – the keyboard comes only for a field of this modal (until the Nachbesserung only the web knew the focus, so the app's
// sheet stayed under the keyboard) – and its list scrolls the focused field back into view when it gets lower or longer. The
// board's window (anchored under its half of the row) does not move with the keyboard (the counter-case). The editors are stubs:
// what is checked is the window's frame. R13-FK1-B7: iOS (jest-expo's platform) takes the larger of safe area and keyboard,
// Android their sum.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, screen } from '@testing-library/react-native';
import { Dimensions, Keyboard, Platform, ScrollView, StyleSheet, TextInput } from 'react-native';

import type { Column } from '@/core/domain/types';
import { partWindowReserve } from '@/core/layout/columnEditor';
import { ColumnPartWindow, type PartPlacement } from '@/ui/common/ColumnPartWindow';

import { HIDDEN, makeTheme } from './helpers';

const mockTheme = makeTheme('lite');

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));
// the toast as a stub: its place above the window's foot as a text
jest.mock('@/ui/common/ToastCard', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const rn = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    TOAST_DEFAULT_BOTTOM: 24,
    toastBox: (width: number) => ({ width: Math.min(520, width - 32), height: 44 }),
    WindowToast: ({ above }: { above?: number }) => createElement(rn.Text, null, `toast ${above ?? 'default'}`),
  };
});
jest.mock('@/ui/common/SlotEditor', () => ({ SlotEditor: () => null }));
// the categories' editor as a stub: a head and one name field in the list (createElement – a jest.mock factory sees no JSX runtime)
jest.mock('@/ui/common/LabelEditor', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const rn = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LabelEditor: ({ frame }: { frame: (head: unknown, body: unknown) => unknown }) =>
      frame(createElement(rn.Text, null, '+ Kategorie'), createElement(rn.TextInput, { accessibilityLabel: 'Name der Kategorie' })),
  };
});

const COLUMN: Column = { id: 'col-1', name: 'Sport', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
const SHEET: PartPlacement = { kind: 'sheet' };
const ANCHOR: PartPlacement = { kind: 'anchor', anchor: { x: 100, y: 100, width: 160, height: 44 } };
type Frame = { bottom?: number; top?: number; maxHeight?: number };
type Layout = { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } };

/** The keyboard's listeners as the hook registers them (iOS in jest-expo: keyboardWillShow / keyboardWillHide). */
let keyboard: Record<string, (e: unknown) => void> = {};

beforeEach(() => {
  keyboard = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    keyboard[name] = fn;
    return { remove: () => undefined };
  }) as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** Opens the categories' window; returns a reader of the panel's frame as placed (the panel: aria-modal). */
async function open(placement: PartPlacement): Promise<() => Frame> {
  await render(<ColumnPartWindow part="labels" column={COLUMN} placement={placement} returnTo={null} onClose={() => undefined} useEscape={() => undefined} />);
  return () => StyleSheet.flatten(screen.container.queryAll((i) => i.props['aria-modal'] === true)[0].props.style) as Frame;
}

/** The window's list (the ScrollView's host) and a way to lay it out at a height. */
function listOf() {
  const list = screen.container.queryAll((i) => i.type === 'RCTScrollView')[0];
  expect(list).toBeTruthy();
  return {
    layout: (height: number) => act(async () => (list.props.onLayout as (e: Layout) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } })),
    grow: (height: number) => act(async () => (list.props.onContentSizeChange as (w: number, h: number) => void)(360, height)),
  };
}

const showKeyboard = (height: number) => act(async () => keyboard.keyboardWillShow?.({ endCoordinates: { height, screenY: 844 - height, screenX: 0, width: 390 } }));
const hideKeyboard = () => act(async () => keyboard.keyboardWillHide?.({}));

describe('ColumnPartWindow natively (R13-FK1-B1)', () => {
  it('the sheet rises over the keyboard whenever it is up – no focus report needed – and goes back down when it hides', async () => {
    const frame = await open(SHEET);
    // at the bottom edge: 8 px inset + the safe area (20)
    expect(frame().bottom).toBe(28);
    const lowMax = frame().maxHeight ?? 0;
    await showKeyboard(300);
    // over the keyboard; the sheet gets lower, not the page. R13-FK1-B7: iOS's keyboard height reaches down to the screen's edge (the
    // safe area included) – 8 + max(20, 300), not 8 + 20 + 300 (34 pt too high on a phone with a home bar)
    expect(frame().bottom).toBe(308);
    expect(frame().maxHeight).toBe(lowMax - 280);
    await hideKeyboard();
    expect(frame().bottom).toBe(28);
  });

  it('R13-FK1-B7: on Android the keyboard height comes without the navigation bar – the sheet stands over both (the sum)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const frame = await open(SHEET);
    expect(frame().bottom).toBe(28);
    await act(async () => keyboard.keyboardDidShow?.({ endCoordinates: { height: 300, screenY: 544, screenX: 0, width: 390 } }));
    expect(frame().bottom).toBe(328);
    await act(async () => keyboard.keyboardDidHide?.({}));
    expect(frame().bottom).toBe(28);
  });

  it('counter-case: the board’s window under its half of the row stays where it is', async () => {
    const frame = await open(ANCHOR);
    const before = frame();
    expect(before.bottom).toBeUndefined();
    await showKeyboard(300);
    expect(frame()).toEqual(before);
  });

  // Nachbesserung r14-kr2 (R14-KR2-G1): opened low beside the calendar's tray on the iPad held across
  describe('beside the calendar’s tray (iPad 1180 × 820)', () => {
    const original = Dimensions.get('window');
    const TRAY: PartPlacement = { kind: 'element', element: { x: 0, y: 122, width: 248, height: 698 }, room: { top: 122, free: 820 }, near: { x: 91, y: 742, width: 106, height: 44 } };
    const panelHeight = (height: number) =>
      act(async () => {
        const panel = screen.container.queryAll((i) => i.props['aria-modal'] === true)[0];
        (panel.props.onLayout as (e: Layout) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 380, height } } });
      });
    beforeEach(() => Dimensions.set({ window: { width: 1180, height: 820, scale: 2, fontScale: 1 }, screen: { width: 1180, height: 820, scale: 2, fontScale: 1 } }));
    afterEach(async () => {
      await cleanup();
      Dimensions.set({ window: original, screen: original });
    });

    // Sammelrunde Los 1.0.2-D (R14-KR2-B3, L-78: until then it opened at the bottom edge and moved up with the first new row): it opens
    // with the room for three more rows (144 px at the touch) and stays there while they come
    it('opened with room for three more rows it stays while they come, then it moves up and may take the whole room; lower again it stays; the toast stands clear of it', async () => {
      const frame = await open(TRAY);
      // the whole room from under the head to the bottom edge, whatever its place (it was cut to what was left below it)
      expect(frame().maxHeight).toBe(820 - 8 - 130);
      await panelHeight(328);
      const opened = 820 - 8 - 328 - partWindowReserve(true);
      expect(frame().top).toBe(opened);
      // under it there is room for the toast in its place
      expect(screen.getByText(`toast ${24 + 20}`, HIDDEN)).toBeTruthy();
      for (const height of [266, 314, 362, 410, 458]) {
        await panelHeight(height);
        expect(frame().top).toBe(opened);
      }
      // beyond that it moves up, and the toast stands over it
      await panelHeight(506);
      expect(frame().top).toBe(820 - 8 - 506);
      expect(screen.getByText(`toast ${506 + 8 + 8}`, HIDDEN)).toBeTruthy();
      await panelHeight(410);
      expect(frame().top).toBe(820 - 8 - 506);
    });

    it('with the keyboard up it ends over it; back down it stands where it stood', async () => {
      const frame = await open(TRAY);
      await panelHeight(314);
      await showKeyboard(400);
      expect((frame().top ?? 0) + Math.min(314, frame().maxHeight ?? 0)).toBeLessThanOrEqual(820 - 400 - 8);
      expect(frame().top).toBeGreaterThanOrEqual(130);
      await hideKeyboard();
      // (L-78, R14-KR2-B3: with the room for three more rows)
      expect(frame().top).toBe(820 - 8 - 314 - partWindowReserve(true));
    });

    it('opened high up the toast keeps its place', async () => {
      await open({ ...TRAY, near: { x: 91, y: 214, width: 106, height: 44 } } as PartPlacement);
      await panelHeight(328);
      expect(screen.getByText(`toast ${24 + 20}`, HIDDEN)).toBeTruthy();
    });
  });

  it('the sheet’s list scrolls the focused field back into view when it gets lower; a field in view stays', async () => {
    const scrollTo = jest.fn();
    jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(scrollTo);
    jest.spyOn(ScrollView.prototype as unknown as { getInnerViewRef: () => unknown }, 'getInnerViewRef').mockReturnValue({ content: true });
    // the focused field lies at 300–344 in the list's content
    const field = { measureLayout: (_to: unknown, ok: (x: number, y: number, w: number, h: number) => void) => ok(0, 300, 340, 44) };
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
    await open(SHEET);
    const list = listOf();
    // 500 px high: the field is in view, nothing scrolls
    await list.layout(500);
    expect(scrollTo).not.toHaveBeenCalled();
    // the keyboard came up, the list is 200 px high: the field's bottom (344 + 8) at the list's lower edge
    await list.layout(200);
    expect(scrollTo).toHaveBeenCalledWith({ y: 152, animated: true });
    // the list grows (a new entry) while the field is in view now: nothing more
    await list.grow(900);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('without a focused field nothing scrolls', async () => {
    const scrollTo = jest.fn();
    jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(scrollTo);
    jest.spyOn(ScrollView.prototype as unknown as { getInnerViewRef: () => unknown }, 'getInnerViewRef').mockReturnValue({ content: true });
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
    await open(SHEET);
    const list = listOf();
    await list.layout(500);
    await list.layout(200);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
