// Kategorie und Fach dort anlegen, wo man sie braucht – in the iOS app (r14-kf, Auftrag runde14-1.0.2-teil-c Paket KF Abnahme (b),
// E32, E33; Robin N257: „man muss da Kategorien natürlich, wenn man einen Termin erstellt hat, auch erstellen können dort“; jest-expo,
// iOS, the seed without labels on the real store over fake-indexeddb). The element's page of the app (the route item/[id], the same
// Inspector as the details of board, calendar and pinboard) at the iPhone:
// - an item of a column without categories shows the section „Kategorie“ with „Ohne“ and „+“ (überholt: no section);
// - the field of „+“ makes the category and chooses it with Enter and when it is left; Esc makes nothing;
// - überholt durch r14-kg1 (Auftrag runde14-1.1-marke-2 Paket KG1, ME13, ME15; Robin N314 „nur hinzufügen und auswählen“, N321): the
//   head's links „Kategorien …“ and „Fächer …“ are gone (their windows open from the column head's menu: spaltenkopfMenue.test.tsx);
//   „+ Kategorie“ is a bare „+“ named „Neue Kategorie“ (form E); the field lies beside „+“ or in a row of its own – its place natively
//   from onLayout of „+“, never over a chip.
// What Jest cannot show – the keyboard over the field, the finger – is in the Handliste (docs/nachweise/runde14/los-1.0.2-c, KF).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ItemRoute from '@/app/item/[id]';
import { columnLabels, ownLabels } from '@/core/domain/labels';
import type { Item } from '@/core/domain/types';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { PALETTES } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/loeschenRueckgaengig.test.tsx: the router, the crypto module and the tab layout's scene context replaced
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/',
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };
type Inst = { props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const original = Dimensions.get('window');
const state = () => useAppStore.getState();

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** The element's page of `id` at the iPhone, laid out and armed (the route takes taps after a double tap's time, D12). */
async function showPage(id: string): Promise<void> {
  mockParams = { id };
  Dimensions.set({ window: { ...IPHONE, scale: 3, fontScale: 1 }, screen: { ...IPHONE, scale: 3, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...IPHONE }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <ItemRoute />
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPHONE.width, height: IPHONE.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
  await settle(DOUBLE_TAP_MS + 50);
}

/** An item whose column has no labels yet (the seed has none; the field's test makes some in one column). */
function plainItem(): Item {
  const s = state();
  const it = Object.values(s.items)
    .filter((i) => !i.recurrenceId && columnLabels(s.labels.values(), i.columnId).length === 0)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!it) throw new Error('kein Element in einer Spalte ohne Kategorien');
  return it;
}

/** Opens the field of „+“ (it takes the focus in the next frame). */
async function openField() {
  await fireEvent.press(screen.getByLabelText('Neue Kategorie'));
  await settle();
  return screen.getByLabelText('Name der neuen Kategorie');
}

type TestInst = { props: Record<string, unknown>; parent: TestInst | null };

/** The nearest view above `node` that lays itself out (onLayout), and the one above that. */
function layoutParents(node: TestInst): TestInst[] {
  const found: TestInst[] = [];
  for (let p = node.parent; p && found.length < 3; p = p.parent) if (typeof p.props.onLayout === 'function') found.push(p);
  return found;
}

/** Lays „+“ out at `x` in its row (its own view and its piece), the row `width` wide. */
async function placePlus(x: number, width: number): Promise<void> {
  const [plus, piece, host] = layoutParents(screen.getByLabelText('Neue Kategorie') as unknown as TestInst);
  await act(async () => {
    (host.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width, height: 32 } } });
    (piece.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: x - 100, y: 0, width: 200, height: 32 } } });
    (plus.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 100, y: 0, width: 32, height: 32 } } });
  });
  await settle();
}

async function written(): Promise<void> {
  await act(async () => {
    await writesSettled();
  });
  await settle();
}

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('kategorie-am-ort')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ seed: 42, weeks: 4, cols: 2, perCell: 2 });
  });
});

afterEach(() => cleanup());

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('Kategorie am Ort in the iOS app (r14-kf, E32, E33; r14-kg1, ME13)', () => {
  it('a column without categories: the section „Kategorie“ with „Ohne“ and „+“ (named „Neue Kategorie“), no links', async () => {
    const item = plainItem();
    const column = state().columns.find((c) => c.id === item.columnId)!;
    await showPage(item.id);
    // the heading over the whole width (Section, its eyebrow in capitals)
    expect(screen.getByText('KATEGORIE')).toBeOnTheScreen();
    expect(screen.getByLabelText('Kategorie: Ohne')).toBeOnTheScreen();
    expect(screen.getByLabelText('Neue Kategorie')).toBeOnTheScreen();
    // r14-kg1 (N314): the links „Fächer …“ and „Kategorien …“ are gone from the details
    expect(screen.queryByLabelText(`Kategorien von „${column.name}“ bearbeiten`)).toBeNull();
    expect(screen.queryByLabelText(`Fächer von „${column.name}“ bearbeiten`)).toBeNull();
  });

  it('the field natively from onLayout: beside „+“ where 100 px are left, else in a row of its own – never over a chip', async () => {
    const item = plainItem();
    await showPage(item.id);
    // „+“ at 120 of 358: the field beside it, from the face of „+“ (its 44-px target reaches 6 px into the gap before it) to the
    // row's end (at most 224), „+“ hidden under it
    await placePlus(120, 358);
    await openField();
    const beside = screen.getByTestId('choice-field-beside');
    const style = Object.assign({}, ...[beside.props.style].flat(3).filter(Boolean)) as { left?: number };
    expect(style.left).toBe(126);
    expect(screen.queryByTestId('choice-field-row')).toBeNull();
    await fireEvent(screen.getByLabelText('Name der neuen Kategorie'), 'keyPress', { nativeEvent: { key: 'Escape' } });
    await settle();
    // „+“ at 290 of 358: 68 px left – a row of its own under the chips; „+“ stays in sight
    await placePlus(290, 358);
    await openField();
    expect(screen.getByTestId('choice-field-row')).toBeOnTheScreen();
    expect(screen.queryByTestId('choice-field-beside')).toBeNull();
    expect(screen.getByLabelText('Neue Kategorie')).toBeOnTheScreen();
    // a press on „+“ closes it (after the blur its press caused)
    await fireEvent.press(screen.getByLabelText('Neue Kategorie'));
    await settle();
    expect(screen.queryByLabelText('Name der neuen Kategorie')).toBeNull();
  });

  it('the field: Enter makes the category and chooses it; leaving it with a name too; Esc makes nothing', async () => {
    const item = plainItem();
    const columnId = item.columnId;
    await showPage(item.id);

    // Enter
    let field = await openField();
    await fireEvent.changeText(field, 'Lesen');
    await fireEvent(field, 'submitEditing');
    await written();
    let own = ownLabels(state().labels.values(), columnId);
    expect(own.map((l) => l.name)).toEqual(['Lesen']);
    expect(state().items[item.id].labelId).toBe(own[0].id);
    expect(screen.queryByLabelText('Name der neuen Kategorie')).toBeNull();
    expect(screen.getByLabelText('Kategorie: Lesen')).toBeOnTheScreen();

    // Esc: nothing
    field = await openField();
    await fireEvent.changeText(field, 'Verworfen');
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' } });
    await written();
    expect(ownLabels(state().labels.values(), columnId).map((l) => l.name)).toEqual(['Lesen']);
    expect(screen.queryByLabelText('Name der neuen Kategorie')).toBeNull();

    // leaving the field with a name
    field = await openField();
    await fireEvent.changeText(field, 'Sport');
    await fireEvent(field, 'blur');
    await written();
    own = ownLabels(state().labels.values(), columnId);
    expect(own.map((l) => l.name)).toEqual(['Lesen', 'Sport']);
    expect(state().items[item.id].labelId).toBe(own[1].id);

    // leaving it empty: nothing
    field = await openField();
    await fireEvent(field, 'blur');
    await written();
    expect(ownLabels(state().labels.values(), columnId)).toHaveLength(2);
  });

  it('the names said: each chip „Kategorie: <Name>“ with its state, the group „Kategorie“, at 12 „+“ shut with the reason', async () => {
    const item = plainItem();
    const columnId = item.columnId;
    await act(async () => {
      for (let i = 0; i < 12; i++) await state().createItemLabel(item.id, `Kat ${i + 1}`);
    });
    await written();
    await showPage(item.id);
    expect(screen.getByLabelText('Kategorie')).toBeOnTheScreen();
    const chosen = ownLabels(state().labels.values(), columnId).find((l) => l.id === state().items[item.id].labelId)!;
    expect(screen.getByLabelText(`Kategorie: ${chosen.name}`).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Kategorie: Ohne').props.accessibilityState).toMatchObject({ selected: false });
    // r14-fa (ME4, Robin N292 „Bengara ruhig“): the chosen category is an outline in accent on the button's own face – no wash
    const face = (name: string) => {
      const button = screen.getByLabelText(`Kategorie: ${name}`) as unknown as { children: { props: { style?: unknown } }[] };
      return StyleSheet.flatten(button.children[0].props.style as ViewStyle);
    };
    const chosenFace = face(chosen.name);
    const palette = Object.values(PALETTES).find((p) => p.accent === chosenFace.borderColor);
    // the chosen edge is a theme's accent
    expect(palette).toBeDefined();
    expect(chosenFace.backgroundColor).toBe(palette!.controlBg);
    expect(face('Ohne').borderColor).not.toBe(palette!.accent);
    const plus = screen.getByLabelText('Neue Kategorie – Höchstens 12 Kategorien je Spalte');
    expect(plus.props.accessibilityState).toMatchObject({ disabled: true });
  });
});
