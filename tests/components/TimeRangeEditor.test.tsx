// Zeitbereich-Editor (Plan §6.5, Befunde handy-05 und ipad-hoch-uhrzeit-schliessen-zweimal): übliche Uhrzeit-Schreibweisen
// werden beim Verlassen zu HH:MM; Unlesbares bleibt als Entwurf mit Meldung stehen (die Eingabe geht nicht verloren); Esc
// verwirft den Entwurf der Zeile ohne zu speichern.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { fitRangeEdit } from '@/core/domain/timeRangeEdit';
import type { TimeRange } from '@/core/domain/types';
import { TimeRangeEditor } from '@/ui/inspector/TimeRangeEditor';
import { useRangeRemoveAsk } from '@/ui/state/itemUi';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const RANGES: TimeRange[] = [
  { id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'r2', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 },
];

const mockStore = {
  state: {
    settings: { density: 'comfortable', theme: 'lite' },
    timeRanges: RANGES,
    items: {} as Record<string, { timeRangeId?: string }>,
    updateTimeRanges: jest.fn(async (_r: TimeRange[], _label: string) => {}),
    deleteTimeRange: jest.fn(async (_id: string) => {}),
    showToast: jest.fn((_t: string) => {}),
  },
};

jest.mock('@/ui/state/appStore', () => {
  const useAppStore = (sel: (s: unknown) => unknown) => sel(mockStore.state);
  useAppStore.getState = () => mockStore.state;
  return { useAppStore };
});
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

const field = (label: string) => screen.getByLabelText(label);

/** The row saves a task after the focus left it (R13-KB1-B2): let that task run. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

async function type(label: string, text: string) {
  await fireEvent(field(label), 'focus');
  await fireEvent.changeText(field(label), text);
  await fireEvent(field(label), 'blur');
  await settle();
}

describe('TimeRangeEditor', () => {
  beforeEach(() => {
    mockStore.state.updateTimeRanges.mockClear();
    mockStore.state.deleteTimeRange.mockClear();
    mockStore.state.items = {};
    useRangeRemoveAsk.getState().close();
  });

  // Sammelrunde 1.1-M (R14-KG2-B4, ME17): natively too the plus before „Zeitbereich“ is the app's sign, never a typed „+“; the word
  // and the spoken name („+ Zeitbereich“) stay
  it('„+ Zeitbereich“: the sign before the word, no typed plus; its spoken name stays', async () => {
    await render(<TimeRangeEditor stacked />);
    expect(screen.getAllByText('Zeitbereich').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('+ Zeitbereich')).toBeOnTheScreen();
    expect(screen.queryAllByText(/^\+ ?\S/)).toHaveLength(0);
  });

  it.each([
    ['930', '09:30'],
    ['0930', '09:30'],
    ['9.30', '09:30'],
    ['9:30', '09:30'],
  ])('„%s“ wird als %s gespeichert', async (raw, saved) => {
    await render(<TimeRangeEditor stacked />);
    await type('Vormittag: Von', raw);
    expect(mockStore.state.updateTimeRanges).toHaveBeenCalledTimes(1);
    expect(mockStore.state.updateTimeRanges.mock.calls[0][0][0]).toMatchObject({ id: 'r1', from: saved, to: '12:00' });
  });

  it('gleiche Uhrzeit anders geschrieben („8:00“) ist keine Änderung', async () => {
    await render(<TimeRangeEditor stacked={false} />);
    await type('Vormittag: Von', '8:00');
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    expect(field('Vormittag: Von').props.value).toBe('08:00');
  });

  it('Unlesbares bleibt stehen und wird gemeldet, nichts gespeichert', async () => {
    await render(<TimeRangeEditor stacked />);
    await type('Vormittag: Von', 'abc');
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    expect(field('Vormittag: Von').props.value).toBe('abc');
    expect(screen.getByText(/HH:MM/)).toBeOnTheScreen();
  });

  // r13-kb1 (KB1-E1, R13-KD1-B8): an overlap fits the neighbour like the calendar's window (before: „Überschneidet sich mit
  // „Nachmittag“ – wird nicht gespeichert“ and nothing saved; changed on purpose, L-78)
  it('KB1-E1: an overlap names the neighbour’s new start while typing and saves range and neighbour in one call (one undo entry)', async () => {
    await render(<TimeRangeEditor stacked />);
    await fireEvent(field('Vormittag: Bis'), 'focus');
    await fireEvent.changeText(field('Vormittag: Bis'), '1430');
    expect(screen.getByText('Nachmittag beginnt dann 14:30')).toBeOnTheScreen();
    expect(screen.queryByText(/Überschneidet sich/)).toBeNull();
    await fireEvent(field('Vormittag: Bis'), 'blur');
    await settle();
    expect(mockStore.state.updateTimeRanges).toHaveBeenCalledTimes(1);
    const [write, label] = mockStore.state.updateTimeRanges.mock.calls[0];
    expect(write).toEqual([
      { ...RANGES[0], to: '14:30' },
      { ...RANGES[1], from: '14:30' },
    ]);
    expect(label).toBe('Zeitbereich geändert, Nachbar angepasst');
  });

  it('KB1-E1: a neighbour that would keep less than 15 min still blocks – red, the window’s reason, nothing saved, the typed form stays', async () => {
    await render(<TimeRangeEditor stacked />);
    await type('Vormittag: Bis', '1650');
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    expect(field('Vormittag: Bis').props.value).toBe('16:50');
    expect(screen.getByText('„Nachmittag“ hätte dann weniger als 15 Minuten – wird nicht gespeichert')).toBeOnTheScreen();
  });

  it('Esc verwirft den Entwurf der Zeile, das Blur danach speichert nicht', async () => {
    await render(<TimeRangeEditor stacked />);
    await fireEvent(field('Vormittag: Von'), 'focus');
    await fireEvent.changeText(field('Vormittag: Von'), '0700');
    await fireEvent(field('Vormittag: Von'), 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    await fireEvent(field('Vormittag: Von'), 'blur');
    await settle();
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    expect(field('Vormittag: Von').props.value).toBe('08:00');
  });

  // R13-KB1-B3: since R13-KB1-B2 the row saves on leaving it – Esc drops the whole row's draft, a field left with Tab included (as
  // „Abbrechen“ in the window); before, the field left was saved already and Esc took back only the current one
  it('R13-KB1-B3: Von, Tab to Bis, Bis, Esc – nothing saved, both fields show the stored range again', async () => {
    await render(<TimeRangeEditor stacked />);
    await fireEvent(field('Vormittag: Von'), 'focus');
    await fireEvent.changeText(field('Vormittag: Von'), '0900');
    const blurVon = field('Vormittag: Von').props.onBlur as (e: unknown) => void;
    const focusBis = field('Vormittag: Bis').props.onFocus as (e: unknown) => void;
    // Tab: the blur and the next field's focus in one task, as the browser does
    await act(() => {
      blurVon({ nativeEvent: {} });
      focusBis({ nativeEvent: {} });
    });
    await settle();
    await fireEvent.changeText(field('Vormittag: Bis'), '1100');
    await fireEvent(field('Vormittag: Bis'), 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    await fireEvent(field('Vormittag: Bis'), 'blur');
    await settle();
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    expect(field('Vormittag: Von').props.value).toBe('08:00');
    expect(field('Vormittag: Bis').props.value).toBe('12:00');
  });

  // r13-kb1 Nachbesserung (R13-KB1-B2): before, each field saved on its own – „Bis“ first (14:00) pushed „Nachmittag“ to 14:00–17:00
  // although the final range 13:30–14:00 lies wholly inside it, and the list gave other ranges than the window
  it.each([
    ['web: the blur comes before the next field’s focus', 'web'],
    ['native: the next field’s focus comes before the blur', 'native'],
  ])('R13-KB1-B2: Bis first, then Von in the same row – one save on leaving the row, the window’s ranges (%s)', async (_title, order) => {
    await render(<TimeRangeEditor stacked />);
    await fireEvent(field('Vormittag: Bis'), 'focus');
    await fireEvent.changeText(field('Vormittag: Bis'), '1400');
    if (order === 'web') {
      // in one task, as the browser does (an awaited fireEvent would let the row's deferred save run between the two)
      const blurBis = field('Vormittag: Bis').props.onBlur as (e: unknown) => void;
      const focusVon = field('Vormittag: Von').props.onFocus as (e: unknown) => void;
      await act(() => {
        blurBis({ nativeEvent: {} });
        focusVon({ nativeEvent: {} });
      });
    } else {
      await fireEvent(field('Vormittag: Von'), 'focus');
      await fireEvent(field('Vormittag: Bis'), 'blur');
    }
    await settle();
    expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
    // the field left shows the read form at once
    expect(field('Vormittag: Bis').props.value).toBe('14:00');
    await fireEvent.changeText(field('Vormittag: Von'), '1330');
    expect(screen.getByText('Nachmittag endet dann 13:30')).toBeOnTheScreen();
    await fireEvent(field('Vormittag: Von'), 'blur');
    await settle();
    expect(mockStore.state.updateTimeRanges).toHaveBeenCalledTimes(1);
    const [write, label] = mockStore.state.updateTimeRanges.mock.calls[0];
    const fit = fitRangeEdit(RANGES, { ...RANGES[0], from: '13:30', to: '14:00' });
    expect(write).toEqual(fit.write);
    expect(write).toEqual([
      { ...RANGES[0], from: '13:30', to: '14:00' },
      { ...RANGES[1], to: '13:30' },
    ]);
    expect(label).toBe(fit.label);
  });

  it('P18-B6: a range with items asks first – „Abbrechen“ keeps a blocked draft typed in it, nothing is deleted', async () => {
    mockStore.state.items = { i1: { timeRangeId: 'r1' } };
    await render(<TimeRangeEditor stacked />);
    // overlaps „Nachmittag“ so far that it would keep less than 15 min: blocked, not saved, the typed form stays (since r13-kb1
    // a smaller overlap fits the neighbour instead)
    await type('Vormittag: Bis', '1650');
    expect(field('Vormittag: Bis').props.value).toBe('16:50');
    await fireEvent.press(screen.getByLabelText('Zeitbereich Vormittag löschen'));
    expect(useRangeRemoveAsk.getState().ask).toMatchObject({ rangeId: 'r1', count: 1 });
    // „Abbrechen“ of the question
    await act(() => useRangeRemoveAsk.getState().close());
    expect(mockStore.state.deleteTimeRange).not.toHaveBeenCalled();
    expect(field('Vormittag: Bis').props.value).toBe('16:50');
    expect(screen.getByText(/„Nachmittag“ hätte dann weniger als 15 Minuten/)).toBeOnTheScreen();
  });

  // R14-W1-B6 (Sammelrunde Los 1.1-W, as the title in W1-3): another window changes the range while a time is typed in this one –
  // what was typed stays, the untouched fields follow; leaving the row saves the typed time on the other window's name. Before, the
  // draft was dropped and the typed time was gone.
  it('R14-W1-B6: another window renames the range while „Von“ is typed – the typed time stays, the name follows, the save keeps both', async () => {
    const view = await render(<TimeRangeEditor stacked />);
    try {
      await fireEvent(field('Vormittag: Von'), 'focus');
      await fireEvent.changeText(field('Vormittag: Von'), '07:30');
      // the store reads the other window's row: a new object with another name and end
      mockStore.state.timeRanges = [{ ...RANGES[0], name: 'Früh', to: '11:00' }, RANGES[1]];
      await view.rerender(<TimeRangeEditor stacked />);
      expect(field('Früh: Von').props.value).toBe('07:30');
      expect(field('Früh: Bis').props.value).toBe('11:00');
      expect(screen.getByDisplayValue('Früh')).toBeOnTheScreen();
      expect(mockStore.state.updateTimeRanges).not.toHaveBeenCalled();
      await fireEvent(field('Früh: Von'), 'blur');
      await settle();
      expect(mockStore.state.updateTimeRanges).toHaveBeenCalledTimes(1);
      expect(mockStore.state.updateTimeRanges.mock.calls[0][0][0]).toMatchObject({ id: 'r1', name: 'Früh', from: '07:30', to: '11:00' });
    } finally {
      mockStore.state.timeRanges = RANGES;
    }
  });

  it('R14-W1-B6: a row nothing was typed in follows the other window at once (no draft)', async () => {
    const view = await render(<TimeRangeEditor stacked />);
    try {
      await fireEvent(field('Vormittag: Von'), 'focus');
      await fireEvent.changeText(field('Vormittag: Von'), '08:00');
      mockStore.state.timeRanges = [{ ...RANGES[0], from: '06:00' }, RANGES[1]];
      await view.rerender(<TimeRangeEditor stacked />);
      expect(field('Vormittag: Von').props.value).toBe('06:00');
    } finally {
      mockStore.state.timeRanges = RANGES;
    }
  });
});
