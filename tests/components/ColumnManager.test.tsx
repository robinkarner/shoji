// Spalten-Manager (Plan §6.5, Entscheidung D16, Befund handy-05): „+ Spalte“ heißt immer so; erst der Versuch, die 9. Spalte
// anzulegen, meldet „Höchstens 8 Spalten“. Removing asks first – an empty column too (P12-B5, Sammel-Nachbesserung Los B; until
// then it went at once), one with elements „wohin?“ (a hidden target marked); the last visible column stays. Gestapelt (Handy) zeigt
// die Zahl unter dem Namen, gesprochen „n Elemente“ (Sammelrunde Los 1.0.1, R14-GF17-G3).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Column, Item } from '@/core/domain/types';
import { columnPartsButtonLabel, partButtonLabel } from '@/core/layout/columnEditor';
import { ADD_COLUMN_LABEL, ColumnManager, MAX_COLUMNS_TOAST } from '@/ui/inspector/ColumnManager';

import { makeItem, makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const column = (i: number): Column => ({ id: `col-${i}`, name: `Spalte ${i}`, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

const mockStore = {
  state: {
    settings: { density: 'comfortable', theme: 'lite', hiddenColumnIds: [] as string[] },
    columns: [] as Column[],
    items: {} as Record<string, Item>,
    // r13-fk1: a row reads its column's categories (the colour of the phone's trigger „Kategorien“); the store has them since r13-u11
    labels: new Map(),
    putColumn: jest.fn(async (_c: Column) => {}),
    putColumns: jest.fn(async (_c: Column[]) => {}),
    deleteColumn: jest.fn(async (_id: string, _to?: string) => {}),
    moveColumn: jest.fn(async (_id: string, _to: number) => true),
    toggleHiddenColumn: jest.fn(async (_id: string) => {}),
    showToast: jest.fn((_t: string, _u?: boolean) => {}),
    // r14-gf17: the palette's pick (the same store action as the board's)
    setColumnColor: jest.fn(async (_id: string, _key: string) => true),
  },
};

jest.mock('@/ui/state/appStore', () => ({ useAppStore: Object.assign((sel: (s: unknown) => unknown) => sel(mockStore.state), { getState: () => mockStore.state }) }));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
// the colour square's window rectangle: Jest has no layout (natively measureInWindow answers after the frame)
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 16, y: 300, width: 44, height: 44 }, null),
}));

function setColumns(n: number) {
  mockStore.state.columns = Array.from({ length: n }, (_, i) => column(i));
}

describe('ColumnManager', () => {
  beforeEach(() => {
    setColumns(4);
    mockStore.state.settings = { ...mockStore.state.settings, hiddenColumnIds: [] };
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'col-0' }), b: makeItem({ id: 'b', columnId: 'col-0' }) };
    for (const fn of [mockStore.state.putColumn, mockStore.state.deleteColumn, mockStore.state.showToast, mockStore.state.moveColumn]) fn.mockClear();
  });

  // r14-fo (E11, Auftrag runde14-1.0.2-teil-b Paket FO requirement 2 and 7 (c)): the phone's sheets also across – at 844 × 390 each
  // row has the phone's two triggers (each part as its own sheet), at 1180 × 820 the one button for both parts under the row
  it('r14-fo: 844 × 390 (iPhone quer) – the parts as the phone`s sheets inside the safe area; 1180 × 820 – both parts under the row', async () => {
    const original = Dimensions.get('window');
    const at = (width: number, height: number) => Dimensions.set({ window: { width, height, scale: 3, fontScale: 1 }, screen: { width, height, scale: 3, fontScale: 1 } });
    try {
      at(844, 390);
      const metrics = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 47, bottom: 21 } };
      await render(
        <SafeAreaProvider initialMetrics={metrics}>
          <ColumnManager stacked={false} />
        </SafeAreaProvider>,
      );
      expect(screen.getByRole('button', { name: partButtonLabel('slots', 'Spalte 0') })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: partButtonLabel('labels', 'Spalte 0') })).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: columnPartsButtonLabel('Spalte 0') })).toBeNull();
      await userEvent.setup().press(screen.getByRole('button', { name: partButtonLabel('slots', 'Spalte 0') }));
      // the sheet: „Schließen“ in its title names the part it closes
      expect(screen.getByRole('button', { name: partButtonLabel('slots', 'Spalte 0', true) })).toBeOnTheScreen();
      // R14-FO-B1 (requirement 5): the sheet stands between the notch's sides and above the home indicator – 8 px beyond each
      const panel = StyleSheet.flatten(screen.container.queryAll((i) => i.props['aria-modal'] === true)[0].props.style) as { left: number; width: number; bottom: number };
      expect(panel.left).toBe(47 + 8);
      expect(panel.left + panel.width).toBe(844 - 47 - 8);
      expect(panel.bottom).toBe(21 + 8);
      await screen.unmount();
      at(1180, 820);
      await render(<ColumnManager stacked={false} />);
      expect(screen.getByRole('button', { name: columnPartsButtonLabel('Spalte 0') })).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: partButtonLabel('slots', 'Spalte 0') })).toBeNull();
      // R14-FO-B5: unmounted before the window is set back (a later Dimensions change would render it outside act)
      await screen.unmount();
    } finally {
      Dimensions.set({ window: original, screen: original });
    }
  });

  it('D16: unter der Grenze legt „+ Spalte“ eine neue Spalte an', async () => {
    const user = userEvent.setup();
    await render(<ColumnManager stacked={false} />);
    const add = screen.getByRole('button', { name: 'Spalte anlegen' });
    expect(screen.getByText(ADD_COLUMN_LABEL)).toBeOnTheScreen();
    // r14-kg2 (ME17): the plus is the app's sign before the word, never a typed „+“ (the word and the spoken name stay)
    expect(ADD_COLUMN_LABEL).toBe('Spalte');
    expect(screen.queryAllByText(/^\+ ?\S/)).toHaveLength(0);
    await user.press(add);
    expect(mockStore.state.putColumn).toHaveBeenCalledTimes(1);
    expect(mockStore.state.putColumn.mock.calls[0][0]).toMatchObject({ name: 'Neue Spalte', order: 4 });
    expect(mockStore.state.showToast).not.toHaveBeenCalled();
  });

  it('D16: bei 8 Spalten bleibt die Beschriftung, der Versuch meldet „Höchstens 8 Spalten“ und legt nichts an', async () => {
    setColumns(8);
    const user = userEvent.setup();
    await render(<ColumnManager stacked={false} />);
    expect(screen.getByText(ADD_COLUMN_LABEL)).toBeOnTheScreen();
    expect(screen.queryByText(/Maximal/)).not.toBeOnTheScreen();
    const add = screen.getByRole('button', { name: 'Spalte anlegen' });
    expect(add).toBeEnabled();
    await user.press(add);
    expect(mockStore.state.putColumn).not.toHaveBeenCalled();
    expect(mockStore.state.showToast).toHaveBeenCalledWith(MAX_COLUMNS_TOAST);
    expect(MAX_COLUMNS_TOAST).toBe('Höchstens 8 Spalten');
  });

  // Sammel-Nachbesserung Los B (P12-B5): one rule with the board's X – an empty column asks too (before: removed at once)
  it('an empty column asks before it goes („Entfernen“); one with elements asks „wohin?“', async () => {
    const user = userEvent.setup();
    await render(<ColumnManager stacked={false} />);
    const deletes = screen.getAllByRole('button', { name: 'Spalte löschen' });
    await user.press(deletes[1]); // Spalte 1: leer
    expect(mockStore.state.deleteColumn).not.toHaveBeenCalled();
    expect(screen.getByText('Spalte „Spalte 1“ ist leer — entfernen?')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Entfernen' }));
    expect(mockStore.state.deleteColumn).toHaveBeenCalledWith('col-1');
    await user.press(deletes[0]); // Spalte 0: zwei Elemente
    expect(mockStore.state.deleteColumn).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2 Elemente — wohin?')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: '→ Spalte 2' }));
    expect(mockStore.state.deleteColumn).toHaveBeenLastCalledWith('col-0', 'col-2');
    expect(screen.queryByText('2 Elemente — wohin?')).not.toBeOnTheScreen();
  });

  // r12s/p12: the arrows move through the store's undoable moveColumn (the same action as dragging a head in the board's edit mode)
  it('the arrows move a column one place through moveColumn; the ends are disabled', async () => {
    const user = userEvent.setup();
    await render(<ColumnManager stacked={false} />);
    const down = screen.getAllByRole('button', { name: 'Nach unten' });
    const up = screen.getAllByRole('button', { name: 'Nach oben' });
    await user.press(down[0]);
    expect(mockStore.state.moveColumn).toHaveBeenLastCalledWith('col-0', 1);
    await user.press(up[3]);
    expect(mockStore.state.moveColumn).toHaveBeenLastCalledWith('col-3', 2);
    expect(up[0]).toBeDisabled();
    expect(down[3]).toBeDisabled();
    expect(mockStore.state.putColumn).not.toHaveBeenCalled();
  });

  it('die letzte Spalte lässt sich nicht löschen', async () => {
    setColumns(1);
    await render(<ColumnManager stacked={false} />);
    expect(screen.getByRole('button', { name: 'Spalte löschen – die letzte sichtbare Spalte bleibt' })).toBeDisabled();
  });

  // P12-B5: the last VISIBLE column stays, as on the board – a hidden one beside it may go; a hidden target is marked
  it('the last visible column is locked, the hidden ones are not; „wohin?“ marks a hidden target', async () => {
    mockStore.state.settings = { ...mockStore.state.settings, hiddenColumnIds: ['col-1', 'col-2', 'col-3'] };
    const { unmount } = await render(<ColumnManager stacked={false} />);
    expect(screen.getByRole('button', { name: 'Spalte löschen – die letzte sichtbare Spalte bleibt' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Spalte löschen' })).toHaveLength(3);
    await unmount();
    mockStore.state.settings = { ...mockStore.state.settings, hiddenColumnIds: ['col-2'] };
    const user = userEvent.setup();
    await render(<ColumnManager stacked={false} />);
    await user.press(screen.getAllByRole('button', { name: 'Spalte löschen' })[0]); // Spalte 0: zwei Elemente
    expect(screen.getByRole('button', { name: '→ Spalte 2 · ausgeblendet' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '→ Spalte 1' })).toBeOnTheScreen();
  });

  it('gestapelt: die Zahl unter dem Namen (gesprochen „n Elemente“); Esc im Namen verwirft, ohne umzubenennen', async () => {
    await render(<ColumnManager stacked />);
    // R14-GF17-G3: the number alone (as in the wide row) – „39 Ele…“ said less at 390; the word is its accessible name
    expect(screen.getByLabelText('2 Elemente')).toHaveTextContent('2');
    expect(screen.getAllByLabelText('0 Elemente')).toHaveLength(3);
    const name = screen.getAllByLabelText('Spaltenname')[0];
    await fireEvent(name, 'focus');
    await fireEvent.changeText(name, 'Umbenannt');
    await fireEvent(name, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    await fireEvent(name, 'blur');
    expect(mockStore.state.putColumn).not.toHaveBeenCalled();
    expect(screen.getAllByLabelText('Spaltenname')[0].props.value).toBe('Spalte 0');
  });

  it('leer verlassen bringt den gespeicherten Namen zurück, sonst wird umbenannt', async () => {
    await render(<ColumnManager stacked={false} />);
    const name = screen.getAllByLabelText('Spaltenname')[0];
    await fireEvent.changeText(name, '   ');
    await fireEvent(name, 'blur');
    expect(mockStore.state.putColumn).not.toHaveBeenCalled();
    expect(screen.getAllByLabelText('Spaltenname')[0].props.value).toBe('Spalte 0');
    await fireEvent.changeText(screen.getAllByLabelText('Spaltenname')[0], ' Lesen ');
    await fireEvent(screen.getAllByLabelText('Spaltenname')[0], 'blur');
    expect(mockStore.state.putColumn.mock.calls[0][0]).toMatchObject({ id: 'col-0', name: 'Lesen' });
  });

  // r14-gf17 (GF17 requirement 3, Gleichheit F-5): the board's palette – on the phone the only way; before, each tap stepped on
  it.each([false, true])('the colour square opens the board’s palette, one tap picks a colour (stacked %s)', async (stacked) => {
    mockStore.state.setColumnColor.mockClear();
    await render(<ColumnManager stacked={stacked} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Farbe von „Spalte 1“ ändern, jetzt Blau' }));
    expect(screen.getByLabelText('Farbe von „Spalte 1“')).toBeOnTheScreen();
    // the eight colours, the current one checked
    expect(screen.getAllByRole('radio')).toHaveLength(8);
    expect(screen.getByRole('radio', { name: 'Blau' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Rot' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Rot' }));
    expect(mockStore.state.setColumnColor).toHaveBeenCalledWith('col-1', 'red');
    expect(mockStore.state.putColumn).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Farbe von „Spalte 1“')).toBeNull();
  });
});
