// r13-w3 (W3 requirement 9, Jest): the section „Wiederholen“ – „Nicht wiederholen ▾“ with the templates and „Benutzerdefiniert …“,
// a template makes the series at once (the store's createRecurrence), the editor for a new recurrence („Als Routine zählen“, the
// goal only with it), a recurrence's rows (its rule in a line, „Ändern …“ opens the editor with its values, no question when
// nothing changed), and the window of W-E6 with two or three ways, „Ab hier“ chosen. r13-g29 (G29-E1): the goal's „bis“ of a
// routine is the date picker – a pick writes at once, exactly once; „Ohne Datum“ removes the day; nothing before today or the start.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { DEFAULT_SETTINGS, type Item, type Recurrence } from '@/core/domain/types';
import { RecurrenceAskHost } from '@/ui/app/RecurrenceAsk';
import { RepeatSection } from '@/ui/inspector/RepeatSection';
import { useAppStore } from '@/ui/state/appStore';
import { useRecurrenceAsk } from '@/ui/state/recurrenceAsk';
import { askKindChange, askRuleEdit, deleteChoices, RECURRENCE_ASK_TEXT, RECURRENCE_ASK_TEXT_EVENT } from '@/ui/state/recurrenceCommands';

import { makeItem, makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
// no database in Jest: the store's repository is created lazily and never reached here
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
// the date picker's window (r13-g29): no safe area and no haptics in Jest
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => undefined } }));
// a button's window rectangle: Jest has no layout (natively measureInWindow answers after the frame)
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 0, y: 400, width: 160, height: 32 }, null),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});

const TODAY = '2026-10-09';
const createRecurrence = jest.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
const editRecurrence = jest.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
const setRecurrenceFields = jest.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));

const rule = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'col-test', unit: 'day', every: 1, from: '2026-10-05', createdAt: 1, updatedAt: 1, ...over });

function setStore(items: Item[], sections: Recurrence[] = []) {
  useAppStore.setState({
    today: TODAY,
    currentWeek: '2026-W41',
    items: Object.fromEntries(items.map((i) => [i.id, i])),
    seriesSections: new Map(sections.length ? [['s1', sections]] : []),
    seriesDays: new Map(),
    timeRanges: [],
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable' },
    createRecurrence,
    editRecurrence,
    setRecurrenceFields,
  });
}

beforeEach(() => {
  createRecurrence.mockClear();
  editRecurrence.mockClear();
  setRecurrenceFields.mockClear();
  useRecurrenceAsk.setState({ request: undefined, seq: 0 });
});

const section = (item: Item) => render(<RepeatSection theme={mockTheme} item={item} touch={false} settled reveal={() => undefined} />);

describe('RepeatSection', () => {
  it('an ordinary item: „Nicht wiederholen“ opens the templates; a template makes the series at once', async () => {
    const item = makeItem({ date: TODAY });
    setStore([item]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Wiederholen: nicht wiederholen' }));
    const rows = screen.getAllByRole('menuitem').map((r) => r.props.accessibilityLabel ?? '');
    expect(rows).toEqual(['Täglich', 'Jeden Werktag (Mo–Fr)', 'Wöchentlich am Freitag', 'Alle 2 Wochen am Freitag', 'Monatlich am 9.', 'Jährlich am 9. Oktober', 'Jede Woche (ohne festen Tag)', 'Diese Woche täglich', 'Benutzerdefiniert …']);
    await user.press(screen.getByRole('menuitem', { name: 'Täglich' }));
    expect(createRecurrence).toHaveBeenCalledWith(item.id, { unit: 'day', every: 1, from: TODAY });
  });

  it('„Benutzerdefiniert …“: the editor; „Ziel“ only with „Als Routine zählen“; „Fertig“ makes the series', async () => {
    const item = makeItem({ date: TODAY });
    setStore([item]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Wiederholen: nicht wiederholen' }));
    await user.press(screen.getByRole('menuitem', { name: 'Benutzerdefiniert …' }));
    expect(screen.getByLabelText('Alle wie viele (1–12)')).toHaveDisplayValue('1');
    expect(screen.getByRole('button', { name: 'Freitag' })).toBeSelected();
    expect(screen.queryByRole('button', { name: 'Ziel' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Montag' }));
    await user.press(screen.getByRole('button', { name: 'Als Routine zählen' }));
    expect(screen.getByRole('button', { name: 'Ziel' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Fertig' }));
    expect(createRecurrence).toHaveBeenCalledWith(item.id, { unit: 'week', every: 1, weekdays: [1, 5], from: TODAY }, { counts: true, goal: undefined });
  });

  // r14-gf8 (Auftrag runde14-1.0.1 GF8 requirement 7; Überläufe Fund 12): at the touch (Jest runs as iOS) the weekdays stand in
  // one row or as 4 + 3 – „So“ never alone in a second row – from the details' width before onLayout, again after it
  it('r14-gf8: am Touch die Wochentage in eigenen Zeilen – 4 + 3 bei 288 px, eine Zeile bei 358 px; „So“ nie allein', async () => {
    const item = makeItem({ date: TODAY });
    setStore([item]);
    await render(<RepeatSection theme={mockTheme} item={item} touch settled reveal={() => undefined} width={288} />);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Wiederholen: nicht wiederholen' }));
    await user.press(screen.getByRole('menuitem', { name: 'Benutzerdefiniert …' }));
    const group = screen.getByLabelText('Wochentage');
    const rows = () => (group.children as unknown as { children: unknown[] }[]).map((row) => (row.children as { children: { props: { accessibilityLabel?: string } }[] }[]).map((cell) => cell.children[0]?.props.accessibilityLabel ?? '–'));
    expect(rows()).toEqual([
      ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag'],
      ['Freitag', 'Samstag', 'Sonntag', '–'],
    ]);
    // the phone's width holds seven 44-px targets with their gaps: one row
    await act(async () => fireEvent(group, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 358, height: 92 } } }));
    expect(rows()).toEqual([['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']]);
    expect(screen.getByRole('button', { name: 'Sonntag' })).toBeOnTheScreen();
  });

  it('r13-g29 (G29-E1): in the editor the goal’s „bis“ is the date picker, kept in the draft until „Fertig“', async () => {
    const item = makeItem({ date: TODAY });
    setStore([item]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Wiederholen: nicht wiederholen' }));
    await user.press(screen.getByRole('menuitem', { name: 'Benutzerdefiniert …' }));
    await user.press(screen.getByRole('button', { name: 'Als Routine zählen' }));
    await user.press(screen.getByRole('button', { name: 'Ziel' }));
    await user.press(screen.getByRole('button', { name: 'Ziel bis: ohne Datum' }));
    await user.press(screen.getByRole('button', { name: 'In 30 Tagen (Sonntag, 8. November 2026, KW 45)' }));
    expect(screen.getByRole('button', { name: 'Ziel bis: Sonntag, 8. November 2026, KW 45' })).toBeOnTheScreen();
    expect(createRecurrence).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Fertig' }));
    expect(createRecurrence).toHaveBeenCalledWith(item.id, { unit: 'week', every: 1, weekdays: [5], from: TODAY }, { counts: true, goal: { target: 30, atGoal: 'continue', by: '2026-11-08' } });
  });

  it('the editor says why a draft is no rule and makes nothing', async () => {
    const item = makeItem({ date: TODAY });
    setStore([item]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Wiederholen: nicht wiederholen' }));
    await user.press(screen.getByRole('menuitem', { name: 'Benutzerdefiniert …' }));
    await user.press(screen.getByRole('button', { name: 'Freitag' }));
    await user.press(screen.getByRole('button', { name: 'Fertig' }));
    expect(screen.getByText('Mindestens einen Wochentag wählen.')).toBeOnTheScreen();
    expect(createRecurrence).not.toHaveBeenCalled();
  });

  it('a recurrence: its rule in a line, „Als Routine zählen“; „Ändern …“ opens its values, „Fertig“ without a change asks nothing', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1' });
    setStore([item], [rule()]);
    await section(item);
    expect(screen.getByText('Täglich · seit 5.10. · ohne Ende')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Als Routine zählen' })).not.toBeSelected();
    expect(screen.queryByRole('button', { name: 'Ziel' })).toBeNull();
    // r13-g8 (G8-E3): the kind has one place, the switch in the details' head – none in the section
    expect(screen.queryByRole('button', { name: 'Aufgabe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Termin' })).toBeNull();
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Ändern …' }));
    // r13-g26 (V431): the start is the date picker's trigger, not a text field – it names the day
    expect(screen.getByRole('button', { name: 'Beginn: Montag, 5. Oktober 2026, KW 41' })).toHaveTextContent('Mo, 5.10.2026');
    // a recurrence's counting stands in the section, not in its editor
    expect(screen.queryByRole('button', { name: 'Als Routine zählen' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Fertig' }));
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    expect(editRecurrence).not.toHaveBeenCalled();
    expect(screen.getByText('Täglich · seit 5.10. · ohne Ende')).toBeOnTheScreen();
  });

  it('the rule\'s time asks once per edit (R13-W3-B2): Return and the blur after it, a second blur, nothing while the question is open', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1' });
    setStore([item], [rule()]);
    await render(
      <>
        <RepeatSection theme={mockTheme} item={item} touch={false} settled reveal={() => undefined} />
        <RecurrenceAskHost />
      </>,
    );
    const von = screen.getByLabelText('Uhrzeit der Wiederholung von');
    const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await fireEvent.changeText(von, '7');
    // natively Return submits and then blurs the single-line field; the window's own focus change blurs it once more
    await fireEvent(von, 'submitEditing', { nativeEvent: { text: '7' } });
    await fireEvent(von, 'blur');
    await tick();
    await fireEvent(von, 'blur');
    await tick();
    expect(useRecurrenceAsk.getState().seq).toBe(1);
    expect(useRecurrenceAsk.getState().request?.title).toBe('Uhrzeit ändern?');
    expect(von).toHaveDisplayValue('07:00');
    // „Abbrechen“: the field shows the rule again, leaving it asks nothing (untouched)
    await userEvent.setup().press(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(useRecurrenceAsk.getState().request).toBeUndefined();
    expect(von).toHaveDisplayValue('');
    await fireEvent(von, 'blur');
    await tick();
    expect(useRecurrenceAsk.getState().seq).toBe(1);
    expect(editRecurrence).not.toHaveBeenCalled();
  });

  it('a counting routine shows its goal; switching counting is one call without a question', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1' });
    setStore([item], [rule({ counts: true, goal: { target: 30, since: '2026-10-05', atGoal: 'continue' } })]);
    await section(item);
    expect(screen.getByRole('button', { name: 'Ziel' })).toBeSelected();
    expect(screen.getByLabelText('Ziel: wie oft geschafft (1–999)')).toHaveDisplayValue('30');
    await userEvent.setup().press(screen.getByRole('button', { name: 'Als Routine zählen' }));
    expect(setRecurrenceFields).toHaveBeenCalledWith('s1', { counts: false });
    expect(useRecurrenceAsk.getState().seq).toBe(0);
  });

  it('r13-g29 (G29-E1): the goal’s „bis“ is the date picker – a pick writes at once, exactly once; nothing before today or the start', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1' });
    setStore([item], [rule({ counts: true, goal: { target: 30, since: '2026-10-05', atGoal: 'continue' } })]);
    await section(item);
    const user = userEvent.setup();
    expect(screen.queryByLabelText('Ziel bis (Datum, leer = ohne)')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Ziel bis: ohne Datum' }));
    // the series began on 5.10., today is 9.10.: the later of the two is the earliest pick
    expect(screen.getByRole('button', { name: 'Donnerstag, 8. Oktober 2026, KW 41' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Freitag, 9. Oktober 2026, KW 41' })).toBeEnabled();
    await user.press(screen.getByRole('button', { name: /^Bis Jahresende \(/ }));
    expect(setRecurrenceFields).toHaveBeenCalledTimes(1);
    expect(setRecurrenceFields).toHaveBeenCalledWith('s1', { goal: { target: 30, by: '2026-12-31', atGoal: 'continue', since: '2026-10-05' } });
    expect(screen.getByRole('button', { name: 'Ziel bis: Donnerstag, 31. Dezember 2026, KW 53' })).toBeOnTheScreen();
  });

  it('r13-g29: „Ohne Datum“ removes the goal’s day; a start after today is the earliest pick', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1' });
    setStore([item], [rule({ from: '2026-10-20', counts: true, goal: { target: 30, since: '2026-10-20', atGoal: 'end', by: '2026-12-31' } })]);
    await section(item);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Ziel bis: Donnerstag, 31. Dezember 2026, KW 53' }));
    await user.press(screen.getByRole('button', { name: 'Voriger Monat' }));
    await user.press(screen.getByRole('button', { name: 'Voriger Monat' }));
    expect(screen.getByRole('button', { name: 'Montag, 19. Oktober 2026, KW 43' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Dienstag, 20. Oktober 2026, KW 43' })).toBeEnabled();
    await user.press(screen.getByRole('button', { name: 'Ohne Datum' }));
    expect(setRecurrenceFields).toHaveBeenCalledTimes(1);
    expect(setRecurrenceFields).toHaveBeenCalledWith('s1', { goal: { target: 30, by: undefined, atGoal: 'end', since: '2026-10-20' } });
  });
});

describe('the window of W-E6', () => {
  it('a rule change: two ways, „Ab hier“ chosen; „Übernehmen“ runs it', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1', date: TODAY });
    setStore([item], [rule({ unit: 'week', weekdays: [5], counts: true })]);
    await render(<RecurrenceAskHost />);
    await act(async () => askRuleEdit(item.id, { change: { weekdays: [1] } }, 'Wiederholung geändert', { title: 'Wiederholung ändern?' }));
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Ab hier, ab heute', 'Ganze Routine, alle Wochen, auch vergangene']);
    expect(screen.getByText(RECURRENCE_ASK_TEXT)).toBeOnTheScreen();
    expect(radios[0]).toBeChecked();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Übernehmen' }));
    expect(editRecurrence).toHaveBeenCalledWith('s1', 'fromHere', TODAY, { change: { weekdays: [1] } }, 'Wiederholung geändert');
  });

  it('the kind: three ways, „Nur Fr 9.10.“ first; a recurrence that does not count is a „Wiederholung“', async () => {
    const item = makeItem({ id: 's1~2026-W41', recurrenceId: 's1', date: TODAY });
    setStore([item], [rule({ unit: 'week', weekdays: [5] })]);
    await render(<RecurrenceAskHost />);
    await act(async () => askKindChange(item.id, 'event'));
    // r14-bg (E31, N237; L-78: before „nur dieses Kasterl“)
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Nur Fr 9.10., nur dieses Element', 'Ab hier, ab heute', 'Ganze Wiederholung, alle Wochen, auch vergangene']);
    // the deletion's first way of the same series says the same (recurrenceCommands' second place)
    expect(deleteChoices(item.id)?.choices[0]).toMatchObject({ key: 'only', hint: 'nur dieses Element' });
    // „Als Termin“ says that the checks go (R13-W3-B3)
    expect(screen.getByText(RECURRENCE_ASK_TEXT_EVENT)).toBeOnTheScreen();
    expect(screen.getAllByRole('radio')[1]).toBeChecked();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(useRecurrenceAsk.getState().request).toBeUndefined();
    expect(editRecurrence).not.toHaveBeenCalled();
  });
});
