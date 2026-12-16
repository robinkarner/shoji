// The sheet „Verschieben nach“ natively (r14-mw, Auftrag runde14-1.0.2-teil-c Paket MW Abnahme 7 (f), E23 to E25): it opens from the
// item menu's row „Verschieben nach …“ (which has no submenu), a pick calls its store action exactly once and the sheet stays open
// showing the new state; at the iPad (820 × 1180) one column beside the element, in the phone's operation a sheet from below over
// the whole width whose content scrolls.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DEFAULT_SETTINGS, type Item } from '@/core/domain/types';
import { ItemMenuHost } from '@/ui/app/ItemMenu';
import { MoveSheetHost } from '@/ui/app/MoveSheet';
import { useAppStore } from '@/ui/state/appStore';
import { useItemMenu, useMoveSheet } from '@/ui/state/itemUi';
import { FONT } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { makeItem } from './helpers';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

const RECT = { x: 60, y: 300, width: 220, height: 56 };
const original = Dimensions.get('window');
const at = (width: number, height: number) => Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 }, screen: { width, height, scale: 2, fontScale: 1 } });

function setStore(item: Item) {
  useAppStore.setState({
    today: '2026-10-09',
    currentWeek: '2026-W41',
    items: { [item.id]: item },
    labels: new Map(),
    columns: [
      { id: 'col-1', name: 'Interessen/Projekte', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 },
      { id: 'col-2', name: 'Medizin', colorKey: 'red', order: 1, createdAt: 1, updatedAt: 1 },
    ] as never,
    timeRanges: [{ id: 'tr-vormittag', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }],
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable' },
  });
}

async function openFromMenu(item: Item): Promise<void> {
  const { width, height } = Dimensions.get('window');
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider>
        <ItemMenuHost />
        <MoveSheetHost />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  // the menu a hold opened (Paket MT): at the element
  await act(async () => useItemMenu.getState().show({ itemId: item.id, x: RECT.x + 20, y: RECT.y + 20, inlineEdit: false, rect: RECT }));
  const row = screen.getByRole('menuitem', { name: 'Verschieben nach …' });
  // E23: one row without a submenu – it opens no level
  expect(row.props.accessibilityState?.expanded).toBeUndefined();
  await userEvent.setup().press(row);
}

const sheetFrame = () => StyleSheet.flatten(screen.getByTestId(/^movesheet-(one|two|bottom)$/).props.style) as Record<string, unknown>;

beforeEach(() => {
  jest.useRealTimers();
});

afterEach(() => {
  jest.restoreAllMocks();
  useItemMenu.getState().hide();
  useMoveSheet.getState().close();
  Dimensions.set({ window: original, screen: original });
});

describe('r14-mw: the sheet „Verschieben nach“ natively', () => {
  it('iPad (820): opens from the menu in one column beside the element; a week pick calls moveItem once, the sheet stays open', async () => {
    at(820, 1180);
    const item = makeItem({ id: 'mw-1', columnId: 'col-1', week: '2026-W41' });
    setStore(item);
    const moveItem = jest.fn(async (_id: string, _target: unknown) => true);
    useAppStore.setState({ moveItem: moveItem as never });
    await openFromMenu(item);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(useMoveSheet.getState().request).toMatchObject({ itemId: 'mw-1', anchor: { element: RECT } });
    expect(screen.getByTestId('movesheet-one')).toBeTruthy();
    // laid out: content measured, then placed beside or under the element – never on it
    await fireEvent(screen.getByTestId('movesheet-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 520 } } });
    const f = sheetFrame();
    expect(f.width).toBe(402);
    const top = f.top as number;
    const left = f.left as number;
    const apart = top >= RECT.y + RECT.height || top + (f.height as number) <= RECT.y || left >= RECT.x + RECT.width || left + 402 <= RECT.x;
    expect(apart).toBe(true);
    await userEvent.setup().press(screen.getByRole('button', { name: /^KW 42 ·/ }));
    expect(moveItem).toHaveBeenCalledTimes(1);
    expect(moveItem).toHaveBeenCalledWith('mw-1', { kind: 'week', week: '2026-W42' });
    expect(screen.getByTestId('movesheet-one')).toBeTruthy();
  });

  it('a day pick: one store action (applyAction) with its toast, the sheet stays open and shows the day', async () => {
    at(820, 1180);
    const item = makeItem({ id: 'mw-2', columnId: 'col-1', week: '2026-W41' });
    setStore(item);
    const applyAction = jest.fn(async (_label: string, patches: { itemId: string; after: Partial<Item> }[], _toast?: boolean) => {
      const p = patches[0];
      useAppStore.setState((s) => ({ items: { ...s.items, [p.itemId]: { ...s.items[p.itemId], ...p.after } } }));
      return true;
    });
    useAppStore.setState({ applyAction: applyAction as never });
    await openFromMenu(item);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Mittwoch, 7. Oktober' }));
    expect(applyAction).toHaveBeenCalledTimes(1);
    expect(applyAction.mock.calls[0][0]).toBe('Tag gesetzt');
    expect(applyAction.mock.calls[0][2]).toBe(true);
    expect(screen.getByRole('button', { name: 'Mittwoch, 7. Oktober' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(useMoveSheet.getState().request?.itemId).toBe('mw-2');
    // the X closes it
    await userEvent.setup().press(screen.getByRole('button', { name: 'Schließen' }));
    expect(useMoveSheet.getState().request).toBeUndefined();
  });

  // r14-kw (R14-MW-G5): „KW n“ in the mono face as everywhere else; the Monday under it stays in the text's face
  it('r14-kw: the weeks are written „KW n“ in the mono face, the chosen one semibold', async () => {
    at(820, 1180);
    const item = makeItem({ id: 'mw-kw', columnId: 'col-1', week: '2026-W41' });
    setStore(item);
    await openFromMenu(item);
    const face = (text: string) => (StyleSheet.flatten(screen.getByText(text).props.style) as { fontFamily?: string }).fontFamily;
    expect(face('KW 41')).toBe(FONT.monoSemibold);
    for (const kw of ['KW 39', 'KW 40', 'KW 42', 'KW 43']) expect(face(kw)).toBe(FONT.mono);
  });

  it('the phone (390): a sheet from below over the whole width, its content in a scroll view', async () => {
    at(390, 844);
    const item = makeItem({ id: 'mw-3', columnId: 'col-1', week: '2026-W41' });
    setStore(item);
    await openFromMenu(item);
    expect(screen.getByTestId('movesheet-bottom')).toBeTruthy();
    await fireEvent(screen.getByTestId('movesheet-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 1400 } } });
    const f = sheetFrame();
    expect(f).toMatchObject({ left: 0, right: 0, bottom: 0 });
    // as tall as its content, at most up to the head bar: the content (1400) scrolls inside it
    expect(f.height as number).toBeLessThan(844);
    expect(f.height as number).toBeGreaterThan(600);
  });
});
