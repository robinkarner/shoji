// r14-zz (Auftrag runde14-1.1-marke-1 Paket ZZ, acceptance (c); KE14, KE15; Android emulator NATIV-3: „morgen · 12:… –13:00“ with room to
// spare, „12:30–13:…“ in the calendar): the second line of an element natively (jest-expo, iOS) – the same rule as on the web
// (core/layout/secondLine), with the widths the system draws.
// - the card: its body's width (onLayout) decides what stands; every part whole, no box of a reckoned width, no „…“;
// - a routine's today row: „nächster: morgen“ → „nächster: Fr“ → „Fr“;
// - the calendar's block: the time line takes the circle's column; the whole time or its start, the note's sign goes first.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, PixelRatio, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import { type Column, DEFAULT_SETTINGS, type Item, type Label, type Recurrence, type TimeRange } from '@/core/domain/types';
import { cardBodyReserve } from '@/core/layout/cardCheckbox';
import { routineRowTextRight, routineShapeOf } from '@/core/layout/routineCard';
import { CardView } from '@/ui/board/CardView';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { Calendar } from '@/ui/calendar/Calendar';
import { monoTextWidth, uiTextWidth } from '@/ui/common/measureText';
import { DragProvider } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN, makeItem, makeTheme } from './helpers';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('calendar') };
});
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});

const theme = makeTheme('lite');
const RANGES: TimeRange[] = [
  { id: 'r-vm', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'r-ab', name: 'Abend', from: '12:00', to: '22:00', order: 1 },
];
const LABEL: Label = { id: 'lab-1', name: 'Kunde', icon: 'briefcase', columnId: 'col-test', order: 0, createdAt: 1, updatedAt: 1 };
/** Friday 9 October 2026 is „today“, the 10th „morgen“ (Sa). */
const TODAY = '2026-10-09';

let before: string;
beforeEach(() => {
  before = useAppStore.getState().today;
  // the normal text size (jest-expo's is 2)
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
});
afterEach(async () => {
  await act(async () => useAppStore.setState({ today: before, labels: new Map(), seriesSections: new Map(), seriesDays: new Map(), items: {} }));
  jest.restoreAllMocks();
});

/** The host node above the text that takes the body's layout. */
function layoutHost(text: string) {
  let node = screen.getByText(text).parent;
  while (node && !node.props.onLayout) node = node.parent;
  if (!node) throw new Error('kein gemessenes Feld über dem Text');
  return node;
}

/** The card's text area is `room` wide (the body: the room and the checkbox's reserve). */
async function bodyOf(title: string, room: number): Promise<void> {
  await act(async () => fireEvent(layoutHost(title), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: room + cardBodyReserve(), height: 40 } } }));
}

/** The texts of the line in their order. */
const texts = (all: RegExp) => screen.getAllByText(all, HIDDEN).map((t) => String(t.props.children));

async function card(item: Partial<Item>) {
  await act(async () => useAppStore.setState({ today: TODAY }));
  await render(<CardView item={makeItem({ title: 'Blog-Artikel', ...item })} colorKey="blue" timeRanges={RANGES} theme={theme} density="comfortable" externalCheckbox />);
}

describe('the card natively (KE15, NATIV-3)', () => {
  it('„morgen · 12:30–13:00“ whole where it fits – each part as wide as its text; narrower the end, then „Sa“ for „morgen“', async () => {
    await card({ date: '2026-10-10', start: '12:30', end: '13:00' });
    await bodyOf('Blog-Artikel', 270);
    expect(screen.getByText('morgen ·')).toBeTruthy();
    for (const t of ['12:30', '–13:00']) {
      const part = screen.getByText(t);
      const s = StyleSheet.flatten(part.props.style) as Record<string, unknown>;
      expect(s.width).toBeUndefined();
      expect(s.flexShrink).toBe(0);
      expect(part.props.ellipsizeMode).toBe('clip');
    }
    await bodyOf('Blog-Artikel', 115);
    expect(screen.getByText('12:30')).toBeTruthy();
    expect(screen.queryByText('–13:00')).toBeNull();
    expect(screen.getByText('morgen ·')).toBeTruthy();
    await bodyOf('Blog-Artikel', 80);
    expect(screen.queryByText('morgen ·')).toBeNull();
    expect(screen.getByText('Sa')).toBeTruthy();
    expect(screen.getByText('12:30')).toBeTruthy();
    // wider again: everything comes back
    await bodyOf('Blog-Artikel', 270);
    expect(screen.getByText('–13:00')).toBeTruthy();
  });

  it('the estimate goes first, then the range – whole; „heute“ turns into „Fr“; the label and the note keep their place', async () => {
    await act(async () => useAppStore.setState({ labels: new Map([[LABEL.id, LABEL]]) }));
    await card({ date: TODAY, timeRangeId: 'r-ab', durationMin: 120, labelId: LABEL.id, note: 'Liste' });
    await bodyOf('Blog-Artikel', 270);
    expect(screen.getByText('heute · Abend')).toBeTruthy();
    expect(screen.getByText(/^~2/, HIDDEN)).toBeTruthy();
    await bodyOf('Blog-Artikel', 150);
    expect(screen.getByText('heute · Abend')).toBeTruthy();
    expect(screen.queryByText(/^~2/, HIDDEN)).toBeNull();
    await bodyOf('Blog-Artikel', 110);
    expect(screen.getByText('heute')).toBeTruthy();
    await bodyOf('Blog-Artikel', 70);
    expect(screen.getByText('Fr')).toBeTruthy();
    expect(screen.getByTestId('icon-TextAlignStart', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('icon-Briefcase', HIDDEN)).toBeTruthy();
    await bodyOf('Blog-Artikel', 40);
    expect(screen.getByText('Fr')).toBeTruthy();
    expect(screen.queryByTestId('icon-TextAlignStart', HIDDEN)).toBeNull();
  });

  it('„~2 h“: the space between number and unit stands in the UI font, narrow', async () => {
    await card({ durationMin: 120 });
    const space = screen.getByText(' ', { ...HIDDEN, normalizer: (s: string) => s });
    expect((StyleSheet.flatten(space.props.style) as { fontFamily?: string }).fontFamily).toMatch(/Inter/);
  });

  it('the widths are those the system draws: Android’s whole-pixel font size, the system’s text size', () => {
    expect(monoTextWidth('12:30', 13)).toBeCloseTo(39, 5);
    const scale = (PixelRatio.getFontScale as unknown as jest.Mock<() => number>).mockReturnValue(1.5);
    // capped at 1.2 (MAX_FONT_SCALE)
    expect(monoTextWidth('12:30', 13)).toBeCloseTo(39 * 1.2, 5);
    scale.mockReturnValue(1);
    const os = Platform.OS;
    try {
      (Platform as { OS: string }).OS = 'android';
      jest.spyOn(PixelRatio, 'get').mockReturnValue(2.625);
      expect(monoTextWidth('12:30', 13)).toBeCloseTo(40, 5);
      expect(uiTextWidth('morgen', 13)).toBeGreaterThan(46);
    } finally {
      (Platform as { OS: string }).OS = os;
    }
  });
});

describe('a routine’s today row natively („nächster: m…“)', () => {
  const RULE: Recurrence = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'col-test', counts: true, unit: 'week', every: 1, weekdays: [1, 3, 6], from: '2026-09-28', createdAt: 0, updatedAt: 0 };

  it('„nächster: morgen“ → „nächster: Sa“ → „Sa“, the day never cut', async () => {
    await act(async () => useAppStore.setState({ today: TODAY, currentWeek: '2026-W41', seriesSections: new Map([['s1', [RULE]]]), seriesDays: new Map() }));
    const shape = routineShapeOf([RULE], '2026-W41', '2026-W41')!;
    await render(<CardView item={makeItem({ id: 's1~2026-W41', title: 'Laufen', recurrenceId: 's1' })} colorKey="blue" timeRanges={RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W41', shape }} />);
    const head = () => texts(/nächster|^Sa$/)[0];
    expect(head()).toBe('nächster: morgen');
    const rows = async (room: number) => act(async () => fireEvent(layoutHost(head()), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: room + routineRowTextRight() - 1, height: 34 } } }));
    await rows(200);
    expect(head()).toBe('nächster: morgen');
    await rows(85);
    expect(head()).toBe('nächster: Sa');
    await rows(40);
    expect(head()).toBe('Sa');
    expect(screen.getByText('Sa').props.ellipsizeMode).toBe('clip');
  });
});

describe('the calendar’s block natively (KE14)', () => {
  const column: Column = { id: 'col-test', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  const today = todayLocal(new Date());
  const block = (patch: Partial<Item> = {}): Item => ({ id: 'blk', title: 'Laufen', columnId: 'col-test', week: isoWeekOf(today), date: today, start: '18:30', end: '19:30', labelId: LABEL.id, note: 'Runde', sortKey: 'a0', createdAt: 1, updatedAt: 1, ...patch });

  async function show(view: '3day' | 'week', width: number) {
    Dimensions.set({ window: { width, height: 844, scale: 3, fontScale: 1 }, screen: { width, height: 844, scale: 3, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    await act(async () => useAppStore.setState({ columns: [column], items: { blk: block() }, labels: new Map([[LABEL.id, LABEL]]), timeRanges: RANGES, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } }));
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView={view} areaWidth={width} areaTargetWidth={width} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
  }

  it('wide: the whole time with category and note; in the iPad’s week the time alone, in its own row over the circle’s column', async () => {
    await show('3day', 600);
    expect(texts(/^18:30/)[0]).toBe('18:30–19:30');
    expect(screen.getAllByTestId('icon-TextAlignStart', HIDDEN).length).toBeGreaterThan(0);
    const time = screen.getAllByText('18:30–19:30', HIDDEN)[0];
    expect((StyleSheet.flatten(time.props.style) as { flexShrink?: number }).flexShrink).toBe(0);
    expect(time.props.ellipsizeMode).toBe('clip');
    // the row reaches over the circle's column (the circle stands beside the title's first line only) and as far as its last sign may:
    // 5 px of the padding, 4 px before the block's edge (R14-ZZ-G3)
    expect((StyleSheet.flatten(time.parent!.props.style) as { marginRight?: number }).marginRight).toBe(-(18 + 5));
  });

  it('three days at 390: the whole time, no sign half at the edge', async () => {
    await show('3day', 390);
    expect(texts(/^18:30/)[0]).toBe('18:30–19:30');
    expect(screen.queryAllByTestId('icon-TextAlignStart', HIDDEN)).toHaveLength(0);
  });

  it('three days at 340: the start alone – never „18:30–19:…“ – and no sign', async () => {
    await show('3day', 340);
    expect(texts(/^18:30/)[0]).toBe('18:30');
    expect(screen.queryAllByTestId('icon-TextAlignStart', HIDDEN)).toHaveLength(0);
    expect(screen.queryAllByTestId('icon-Briefcase', HIDDEN)).toHaveLength(0);
  });
});
