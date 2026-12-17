// The title session natively (r14-gl4, Auftrag runde14-1.1-grundlagen Paket GL4, G-E9; N372
// 
// N024). jest-expo renders as iOS, the real store
// over fake-indexeddb, the iPad held across (1366 × 1024), the calendar with the block's detail card and the details' title beside:
// - block and card are on screen together; after every key all places show the same text (the card never steps aside);
// - a tap on the card's title moves the caret there, a tap on the details' title moves it there – nothing is stored, no undo entry;
//   Enter stores once (one undo entry, one toast);
// - the field with the caret gets only its own echo as `value`, never the text of another place (KP-14; TextInput is mocked here,
//   whether the caret jumps is the hand test on the device);
// - the details' title has the native maxLength (KP-14);
// - a tap on a read title (the card's head, the details') sets the caret where it hit – GL2's caretAtPoint on the core's lines,
//   at least the line hit (requirement 7). The board's card and KP-15: titelSitzungBoard.test.tsx.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { addDays, isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import { TITLE_MAX_CHARS } from '@/core/domain/limits';
import type { Column, Item } from '@/core/domain/types';
import { textWidth } from '@/core/layout/textWidth';
import { wrapLines } from '@/core/layout/textWrap';
import { ROOT_TOUCH_PROPS } from '@/ui/board/cardTap';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { caretAtTextPoint } from '@/ui/common/clickToWrite';
import { DragProvider } from '@/ui/drag/DragContext';
import { LiveTitleField } from '@/ui/inspector/Inspector';
import { TitleField } from '@/ui/inspector/TitleField';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { claimTitle, titleSessionOrphaned, typeTitle, useTitleSession } from '@/ui/state/titleSession';
import { LINE, TYPE } from '@/ui/theme/tokens';
import { ThemeProvider, useTheme } from '@/ui/theme/useTheme';

import { HIDDEN, makeTheme } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('calendar'), switchView: () => undefined, goToItem: () => undefined };
});
jest.mock('@/ui/common/keyboardInset', () => ({ useKeyboardInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});

const TODAY = todayLocal(new Date());
const WEEK = isoWeekOf(TODAY);
const original = Dimensions.get('window');
const state = () => useAppStore.getState();
/** The card's and the block's field (InlineTitle) and the details' title field (TitleField). */
const ITEM_FIELD = 'Titel bearbeiten';
const PANEL_FIELD = 'Titel';

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

let column: Column;

beforeAll(async () => {
  Dimensions.set({ window: { width: 1366, height: 1024, scale: 2, fontScale: 1 }, screen: { width: 1366, height: 1024, scale: 2, fontScale: 1 } });
  jest.spyOn(View.prototype as unknown as { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void }, 'measureInWindow').mockImplementation((cb) => cb(0, 120, 360, 600));
  setRepositoryForTests(createRepository(createDb('titel-sitzung')));
  await act(async () => {
    await state().init();
    await state().loadSeed({ seed: 42, weeks: 2, cols: 4, perCell: 1 });
    await writesSettled();
  });
  column = [...state().columns].sort((a, b) => a.order - b.order)[1];
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

/** The details' title as the panel has it (its own small subscriber, LiveTitleField). */
function Panel({ id }: { id: string }) {
  const theme = useTheme();
  const title = useAppStore((s) => s.items[id]?.title ?? '');
  return <LiveTitleField itemId={id} theme={theme} title={title} done={false} touch />;
}

/** The calendar with `item`'s card open and the details' title beside it. */
async function scene(item: Item): Promise<void> {
  calendarMemory.chosen = undefined;
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DragProvider>
        <ThemeProvider>
          <Calendar onSelect={() => undefined} startView="3day" areaWidth={1366} areaTargetWidth={1366} />
          <Panel id={item.id} />
        </ThemeProvider>
      </DragProvider>
    </GestureHandlerRootView>,
  );
  await act(async () => state().select(item.id));
  await settle();
}

async function make(title: string): Promise<Item> {
  let made: Item | undefined;
  await act(async () => {
    made = await state().createItem({ week: WEEK, date: addDays(TODAY, 0), columnId: column.id, title, start: '10:00', end: '12:00' });
    await writesSettled();
  });
  return made!;
}

const theCard = () => screen.getByLabelText(/^Details: /, HIDDEN);
/** The card's reading title (it writes there on a tap). */
const cardTitle = () => within(theCard()).getByHintText('Titel hier bearbeiten', HIDDEN);
/** The open fields of the item's places. */
const itemFields = () => screen.queryAllByLabelText(ITEM_FIELD, HIDDEN);
/** Does the block of the item stored as `stored` show `text` (its own text, not a field)? */
const blockShows = (stored: string, text: string) => within(screen.getAllByLabelText(new RegExp(`^${stored}, `), HIDDEN)[0]).queryAllByText(text, HIDDEN).length > 0;

describe('r14-gl4: one draft, every place live (G-E9)', () => {
  it('block and card together: the same text after every key; moves store nothing; Enter stores once', async () => {
    const item = await make('Zahnarzt');
    await scene(item);
    const apply = jest.spyOn(state(), 'applyAction');
    // the first tap's start: the block's field opens, the card keeps its reading title
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    expect(itemFields()).toHaveLength(1);
    expect(String(cardTitle().props.children)).toBe('Zahnarzt');

    // keys in the block: the card and the details show each one
    for (const t of ['Zahnarzt A', 'Zahnarzt AB']) {
      await fireEvent.changeText(itemFields()[0], t);
      expect(itemFields()[0].props.value).toBe(t);
      expect(String(cardTitle().props.children)).toBe(t);
      expect(screen.getByLabelText(`Titel ändern: ${t}`, HIDDEN)).toBeTruthy();
    }

    // a tap on the card's title: the caret goes there, the block shows the draft – nothing stored
    await fireEvent.press(cardTitle());
    await settle();
    expect(itemFields()).toHaveLength(1);
    expect(within(theCard()).getByLabelText(ITEM_FIELD, HIDDEN).props.value).toBe('Zahnarzt AB');
    expect(blockShows('Zahnarzt', 'Zahnarzt AB')).toBe(true);
    expect(apply).not.toHaveBeenCalled();

    // keys in the card: the block and the details show them
    await fireEvent.changeText(itemFields()[0], 'Zahnarzt ABC');
    expect(itemFields()[0].props.value).toBe('Zahnarzt ABC');
    expect(screen.getByLabelText(`Titel ändern: Zahnarzt ABC`, HIDDEN)).toBeTruthy();
    expect(blockShows('Zahnarzt', 'Zahnarzt ABC')).toBe(true);

    // a tap on the details' title: the caret goes there, the item's field goes – nothing stored
    await fireEvent.press(screen.getByLabelText('Titel ändern: Zahnarzt ABC', HIDDEN));
    await settle();
    expect(itemFields()).toHaveLength(0);
    const panel = screen.getByLabelText(PANEL_FIELD, HIDDEN);
    expect(panel.props.value).toBe('Zahnarzt ABC');
    expect(String(cardTitle().props.children)).toBe('Zahnarzt ABC');
    expect(apply).not.toHaveBeenCalled();
    await fireEvent.changeText(panel, 'Zahnarzt ABCD');
    expect(String(cardTitle().props.children)).toBe('Zahnarzt ABCD');
    expect(blockShows('Zahnarzt', 'Zahnarzt ABCD')).toBe(true);
    expect(state().items[item.id].title).toBe('Zahnarzt');

    // Enter: one undo entry with its toast, the title stored
    await fireEvent(screen.getByLabelText(PANEL_FIELD, HIDDEN), 'submitEditing');
    await settle();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0]).toBe('Titel geändert');
    expect(apply.mock.calls[0][2]).toBeUndefined();
    expect(state().items[item.id].title).toBe('Zahnarzt ABCD');
    expect(useTitleSession.getState().session).toBeUndefined();
    apply.mockRestore();
    await cleanup();
  });

  it('the field with the caret gets only its own echo – never the text another place has typed (KP-14)', async () => {
    const item = await make('Friseur');
    await scene(item);
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    const field = () => itemFields()[0];
    await fireEvent.changeText(field(), 'Friseur A');
    // another place writes into the session meanwhile (the details' draft): the field keeps its own text, the card shows the draft
    await act(async () => typeTitle(item.id, 'Friseur von woanders', 'panel'));
    expect(field().props.value).toBe('Friseur A');
    expect(String(cardTitle().props.children)).toBe('Friseur von woanders');
    // its next key is its own echo again
    await fireEvent.changeText(field(), 'Friseur AB');
    expect(field().props.value).toBe('Friseur AB');
    await fireEvent(field(), 'keyPress', { nativeEvent: { key: 'Escape' } });
    await settle();
    expect(useTitleSession.getState().session).toBeUndefined();
    await cleanup();
  });

  it('R14-GL4-B10: with the caret in the details’ title, its field shows its own keys and the block and card show each one', async () => {
    const item = await make('Bäcker');
    await scene(item);
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    // the caret moves to the details' title: its field opens, the item's field goes
    await fireEvent.press(screen.getByLabelText('Titel ändern: Bäcker', HIDDEN));
    await settle();
    expect(itemFields()).toHaveLength(0);
    const panel = () => screen.getByLabelText(PANEL_FIELD, HIDDEN);
    for (const t of ['Bäcker B', 'Bäcker Br', 'Bäcker Brot']) {
      await fireEvent.changeText(panel(), t);
      expect(panel().props.value).toBe(t);
      expect(String(cardTitle().props.children)).toBe(t);
      expect(blockShows('Bäcker', t)).toBe(true);
    }
    expect(state().items[item.id].title).toBe('Bäcker');
    await fireEvent(panel(), 'keyPress', { nativeEvent: { key: 'Escape' } });
    await settle();
    await cleanup();
  });

  it('Esc after moves gives the start back and stores nothing', async () => {
    const item = await make('Steuer');
    await scene(item);
    const apply = jest.spyOn(state(), 'applyAction');
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    await fireEvent.changeText(itemFields()[0], 'Steuer X');
    await fireEvent.press(cardTitle());
    await settle();
    await fireEvent.changeText(itemFields()[0], 'Steuer XY');
    await fireEvent(itemFields()[0], 'keyPress', { nativeEvent: { key: 'Escape' } });
    await settle();
    expect(apply).not.toHaveBeenCalled();
    expect(state().items[item.id].title).toBe('Steuer');
    expect(String(cardTitle().props.children)).toBe('Steuer');
    apply.mockRestore();
    await cleanup();
  });

  it('R14-GL4-B1: a session no field writes any more is taken at the next touch at the root – keys never go nowhere', async () => {
    const item = await make('Ablesen');
    const apply = jest.spyOn(state(), 'applyAction');
    // the caret moved to a place that then opened no field (the details' title of a closed panel): nobody writes the session
    await act(async () => {
      claimTitle(item.id, 'panel');
      typeTitle(item.id, 'Ablesen Gas', 'panel');
    });
    expect(titleSessionOrphaned(item.id)).toBe(true);
    await act(async () => (ROOT_TOUCH_PROPS as { onTouchStartCapture: () => void }).onTouchStartCapture());
    await settle();
    expect(useTitleSession.getState().session).toBeUndefined();
    // one entry with the draft (asserted on the action: the spies of the cases before stay copied into the store's state object)
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0]).toBe('Titel geändert');
    expect(apply.mock.calls[0][1]).toEqual([{ itemId: item.id, before: { title: 'Ablesen' }, after: { title: 'Ablesen Gas' } }]);
    apply.mockRestore();
  });

  it('a tap on the card’s read title puts the caret where it hit (requirement 7: caretAtPoint natively)', async () => {
    const item = await make('Wäsche beim Nachbarn abholen');
    await scene(item);
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    await fireEvent(cardTitle(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: LINE.h3 } } });
    // at the title's first letter: the caret before it, not at the end as before GL4
    await fireEvent.press(cardTitle(), { nativeEvent: { locationX: 0, locationY: 2 } });
    await settle();
    const field = within(theCard()).getByLabelText(ITEM_FIELD, HIDDEN);
    expect(field.props.selection).toEqual({ start: 0, end: 0 });
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' } });
    await settle();
    await cleanup();
  });
});

describe('r14-gl4: the details’ title natively (KP-14)', () => {
  it('has the native maxLength of a title', async () => {
    await render(<TitleField theme={makeTheme('lite')} value="Titel" done={false} onChange={() => undefined} onCommit={() => undefined} onCancel={() => undefined} autoEdit="end" />);
    expect(screen.getByLabelText(PANEL_FIELD).props.maxLength).toBe(TITLE_MAX_CHARS);
    await cleanup();
  });

  it('a tap on the read title sets the caret where it hit, at least in the line hit (requirement 7, GL2’s caretAtPoint)', async () => {
    const title = 'Anruf beim Zahnarzt wegen Termin morgen früh';
    const width = 120;
    await render(<TitleField theme={makeTheme('lite')} value={title} done={false} onChange={() => undefined} onCommit={() => undefined} onCancel={() => undefined} />);
    const text = screen.getByText(title);
    await fireEvent(text, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 3 * LINE.h3 } } });
    // the lines as the core wraps them at that width (Inter, semibold): a tap at the start of the second line
    const measure = (s: string) => textWidth(s, 'semibold', TYPE.h3);
    const lines = wrapLines(title, width, measure);
    expect(lines.length).toBeGreaterThan(1);
    const second = title.indexOf(lines[1].trim());
    await fireEvent.press(text, { nativeEvent: { locationX: 0, locationY: LINE.h3 * 1.5 } });
    const field = screen.getByLabelText(PANEL_FIELD);
    expect(field.props.selection).toEqual({ start: second, end: second });
    // the same as the shared rule says (no second reckoning)
    expect(caretAtTextPoint(title, width, 0, LINE.h3 * 1.5, { weight: 'semibold', size: TYPE.h3, lineHeight: LINE.h3 })).toBe(second);
    await cleanup();
  });
});
