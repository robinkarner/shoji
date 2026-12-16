// r13-w4 (W4 requirement 7, Jest): the section „Wiederholen“ of a counting routine after the opening glide – its numbers (streak,
// record, rate, goal), the grid of the last 12 weeks (a tap on a past due day switches it, a long press opens the day's menu, at
// touch every cell 44 px), the exceptions (× takes one back; r13-g29: „+ Datum“ opens the date picker, only due open days from
// today on can be picked, a press skips one, „Nächstes Mal“, the week mode for x times a week) and „Pausieren …“ (r13-g29: „bis“
// from the date picker, „Offen“) / „Fortsetzen“; the deletion question with the three ways at a week item („Ab hier beenden“ chosen, „Ganze Routine“ names weeks and
// checks), the plain question at an ordinary item.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { weekPreview } from '@/core/domain/datePick';
import { DEFAULT_SETTINGS, type Item, type Recurrence, type RecurrenceDay } from '@/core/domain/types';
import { ItemDialogsHost } from '@/ui/app/ItemDialogs';
import { RepeatSection } from '@/ui/inspector/RepeatSection';
import { useAppStore } from '@/ui/state/appStore';
import { useItemDeleteAsk } from '@/ui/state/itemUi';
import { useRecurrenceAsk, useRoutineDayMenu } from '@/ui/state/recurrenceAsk';

import { makeItem, makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const mockTick = jest.fn();
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => mockTick() } }));
// a chip's window rectangle: Jest has no layout (natively measureInWindow answers after the frame)
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 0, y: 400, width: 120, height: 32 }, null),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});

const TODAY = '2026-10-09';
const call = () => jest.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
const toggleRecurringDay = call();
const toggleItemDone = call();
const skipRecurringDay = call();
const unskipRecurrenceKey = call();
const pauseRecurrence = call();
const resumeRecurrence = call();
const deleteRecurring = call();
const deleteItem = jest.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());

const rule = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'col-test', unit: 'day', every: 1, from: '2026-09-28', counts: true, createdAt: 1, updatedAt: 1, ...over });
const entry = (key: string, over: Partial<RecurrenceDay> = {}): RecurrenceDay => ({ id: `s1~${key}`, seriesId: 's1', key, updatedAt: 1, ...over });
const CHECKED = ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'];

function setStore(items: Item[], sections: Recurrence[], days: RecurrenceDay[] = []) {
  useAppStore.setState({
    today: TODAY,
    currentWeek: '2026-W41',
    items: Object.fromEntries(items.map((i) => [i.id, i])),
    seriesSections: new Map([['s1', sections]]),
    seriesDays: new Map([['s1', days]]),
    docLinks: new Map(),
    canvasCards: new Map(),
    timeRanges: [],
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable' },
    toggleRecurringDay,
    toggleItemDone,
    skipRecurringDay,
    unskipRecurrenceKey,
    pauseRecurrence,
    resumeRecurrence,
    deleteRecurring,
    deleteItem,
  });
}

beforeEach(() => {
  for (const f of [toggleRecurringDay, toggleItemDone, skipRecurringDay, unskipRecurrenceKey, pauseRecurrence, resumeRecurrence, deleteRecurring, deleteItem]) f.mockClear();
  mockTick.mockClear();
  useRecurrenceAsk.setState({ request: undefined, seq: 0 });
  useRoutineDayMenu.setState({ request: undefined });
  useItemDeleteAsk.setState({ ask: undefined });
});

const weekItem = () => makeItem({ id: 's1~2026-W41', recurrenceId: 's1', title: 'Laufen' });
const section = (item: Item, touch = false) => render(<RepeatSection theme={mockTheme} item={item} touch={touch} settled reveal={() => undefined} />);
/** Jest has no layout: the grid learns its width from one layout event. */
const layoutGrid = (width: number) => fireEvent(screen.getByLabelText('Verlauf der letzten 12 Wochen, neueste oben'), 'layout', { nativeEvent: { layout: { width, height: 400, x: 0, y: 0 } } });

describe('the numbers and the grid (W4 requirements 1 and 2)', () => {
  it('streak with its unit, record, rate and goal; nothing before the opening glide ends', async () => {
    const item = weekItem();
    setStore([item], [rule({ goal: { target: 30, since: '2026-09-28', atGoal: 'continue', by: '2026-12-31' } })], CHECKED.map((d) => entry(d, { doneAt: 1 })));
    const { rerender } = await render(<RepeatSection theme={mockTheme} item={item} touch={false} settled={false} reveal={() => undefined} />);
    expect(screen.queryByText('Serie')).toBeNull();
    await rerender(<RepeatSection theme={mockTheme} item={item} touch={false} settled reveal={() => undefined} />);
    expect(screen.getByText('Serie')).toBeOnTheScreen();
    expect(screen.getAllByText('11 Tage in Folge')).toHaveLength(2);
    expect(screen.getByText('11 von 11 Tagen')).toBeOnTheScreen();
    expect(screen.getByText('11/30 bis 31.12.')).toBeOnTheScreen();
  });

  it('a tap on a past due day nachträgt it, a long press opens the day menu; future days only skip; at touch the cells are 44 px', async () => {
    const item = weekItem();
    setStore([item], [rule()], [entry('2026-10-06', { doneAt: 1 })]);
    await section(item, true);
    await layoutGrid(358);
    const user = userEvent.setup();
    const monday = screen.getByLabelText('Montag, 5. Oktober: verpasst');
    expect(monday).toHaveStyle({ width: 44, height: 44 });
    await user.press(monday);
    expect(toggleRecurringDay).toHaveBeenCalledWith('s1', '2026-10-05');
    await fireEvent(screen.getByLabelText('Samstag, 10. Oktober: kommt noch'), 'longPress', { nativeEvent: { pageX: 100, pageY: 200 } });
    expect(useRoutineDayMenu.getState().request).toMatchObject({ seriesId: 's1', date: '2026-10-10', point: { x: 100, y: 200 } });
    expect(useRoutineDayMenu.getState().request?.toggle).toBeUndefined();
    // the future day: no tap action
    await user.press(screen.getByLabelText('Samstag, 10. Oktober: kommt noch'));
    expect(toggleRecurringDay).toHaveBeenCalledTimes(1);
    // 2 weeks from the start (KW 40, 41): 14 cells, newest week first
    expect(screen.getAllByLabelText(/: (geschafft|verpasst|heute offen|kommt noch)$/)).toHaveLength(14);
  });
});

/** The date picker's window: a dialog named by its label (a View with a role is no accessibility element to *ByRole). */
const pickerWindow = (name: string) => screen.queryAllByLabelText(name, { includeHiddenElements: true }).find((e) => e.props.role === 'dialog') ?? null;

describe('exceptions and pausing (W4 requirements 3 and 4; r13-g29 the date picker)', () => {
  it('„Ausnahmen“ lists future skips, × takes one back; „+ Datum“ opens the date picker – only due open days from today on, a press skips one', async () => {
    const item = weekItem();
    setStore([item], [rule()], [entry('2026-12-24', { skipped: true }), entry('2026-10-10', { skipped: true })]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Ausnahme 24.12. zurücknehmen' }));
    expect(unskipRecurrenceKey).toHaveBeenCalledWith('s1', '2026-12-24');
    // r13-g29 (G29-E2): no text field any more – the window, the past and the skipped day locked, the due ones free
    expect(screen.queryByLabelText('Datum der Ausnahme')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Ausnahme hinzufügen' }));
    expect(pickerWindow('Tag auslassen')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Donnerstag, 8. Oktober 2026, KW 41' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Samstag, 10. Oktober 2026, KW 41' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Freitag, 9. Oktober 2026, KW 41' })).toBeEnabled();
    await user.press(screen.getByRole('button', { name: 'Montag, 12. Oktober 2026, KW 42' }));
    expect(skipRecurringDay).toHaveBeenCalledTimes(1);
    expect(skipRecurringDay).toHaveBeenCalledWith('s1', '2026-10-12', true);
    expect(mockTick).toHaveBeenCalledTimes(1);
    expect(pickerWindow('Tag auslassen')).toBeNull();
    // „Nächstes Mal“: the next day that can be skipped – today
    await user.press(screen.getByRole('button', { name: 'Ausnahme hinzufügen' }));
    await user.press(screen.getByRole('button', { name: 'Nächstes Mal (Freitag, 9. Oktober 2026, KW 41)' }));
    expect(skipRecurringDay).toHaveBeenLastCalledWith('s1', '2026-10-09', true);
  });

  it('x times a week: „+ Woche“ opens the week mode – past and skipped weeks locked, a press on a row skips its week', async () => {
    const item = weekItem();
    setStore([item], [rule({ unit: 'week', every: 1, timesPerWeek: 3 })], [entry('2026-W43', { skipped: true })]);
    await section(item);
    const user = userEvent.setup();
    expect(screen.getByRole('button', { name: 'Ausnahme hinzufügen' })).toHaveTextContent('Woche');
    await user.press(screen.getByRole('button', { name: 'Ausnahme hinzufügen' }));
    expect(pickerWindow('Woche auslassen')).not.toBeNull();
    expect(screen.getByRole('button', { name: weekPreview('2026-W40') })).toBeDisabled();
    expect(screen.getByRole('button', { name: weekPreview('2026-W43') })).toBeDisabled();
    expect(screen.getByRole('button', { name: weekPreview('2026-W41') })).toBeEnabled();
    await user.press(screen.getByRole('button', { name: weekPreview('2026-W42') }));
    // the week through its first due day from today on
    expect(skipRecurringDay).toHaveBeenCalledWith('s1', '2026-10-12', true);
    expect(pickerWindow('Woche auslassen')).toBeNull();
  });

  it('„Pausieren …“ with „bis“ from the date picker, „Offen“ until „Fortsetzen“, and in a pause „Fortsetzen“', async () => {
    const item = weekItem();
    setStore([item], [rule()]);
    const { unmount } = await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Pausieren …' }));
    // r13-g29 (G29-E3): the form stays, „bis“ is a trigger showing „offen“; nothing pauses before „Pausieren“
    await user.press(screen.getByRole('button', { name: 'Pausieren bis: offen' }));
    await user.press(screen.getByRole('button', { name: '2 Wochen (Donnerstag, 22. Oktober 2026, KW 43)' }));
    expect(pauseRecurrence).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Pausieren bis: Donnerstag, 22. Oktober 2026, KW 43' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Pausieren' }));
    expect(pauseRecurrence).toHaveBeenCalledWith('s1', '2026-10-22');
    await user.press(screen.getByRole('button', { name: 'Pausieren …' }));
    await user.press(screen.getByRole('button', { name: 'Pausieren bis: offen' }));
    await user.press(screen.getByRole('button', { name: 'Offen' }));
    await user.press(screen.getByRole('button', { name: 'Pausieren' }));
    expect(pauseRecurrence).toHaveBeenLastCalledWith('s1', undefined);
    await unmount();
    setStore([item], [rule({ until: '2026-10-08', pause: {} }), rule({ id: 's1~2026-10-19', from: '2026-10-19' })]);
    await section(item);
    expect(screen.getByText('Pausiert bis 18.10.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Fortsetzen' }));
    expect(resumeRecurrence).toHaveBeenCalledWith('s1');
  });
});

describe('the deletion question (W-E6; W4 requirement 5)', () => {
  it('a week item: three ways, „Ab hier beenden“ chosen, „Ganze Routine“ names weeks and checks; „Löschen“ runs the chosen way', async () => {
    const item = weekItem();
    const next = makeItem({ id: 's1~2026-W42', recurrenceId: 's1', week: '2026-W42' });
    setStore([item, next], [rule()], [entry('2026-10-06', { doneAt: 1 }), entry('2026-10-07', { doneAt: 1 })]);
    await render(<ItemDialogsHost />);
    await act(async () => useItemDeleteAsk.getState().open(next.id, undefined, null));
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Nur diese Woche, offene Tage ausgelassen, Haken bleiben', 'Ab hier beenden, ab Mo 12.10. · Verlauf bleibt', 'Ganze Routine, 2 Wochen · 2 Haken']);
    expect(radios[1]).toBeChecked();
    const user = userEvent.setup();
    await user.press(radios[2]);
    await user.press(screen.getByRole('button', { name: 'Löschen' }));
    expect(deleteRecurring).toHaveBeenCalledWith(next.id, 'whole');
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('the current week from its start: no „Ab hier beenden“ (nothing would stay), „Nur diese Woche“ chosen; an ordinary item asks plainly', async () => {
    const item = weekItem();
    setStore([item, makeItem({ id: 'plain' })], [rule({ from: TODAY })]);
    await render(<ItemDialogsHost />);
    await act(async () => useItemDeleteAsk.getState().open(item.id, undefined, null));
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Nur diese Woche, offene Tage ausgelassen, Haken bleiben', 'Ganze Routine, 1 Woche · 0 Haken']);
    expect(screen.getAllByRole('radio')[0]).toBeChecked();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Abbrechen' }));
    await act(async () => useItemDeleteAsk.getState().open('plain', undefined, null));
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Löschen' }));
    expect(deleteItem).toHaveBeenCalledWith('plain');
  });
});
