// r14-gl6 (Paket GL6 · Pinnwand: Formatieren, Schreibmarke, Größe; N378), native (iOS preset):
// - Teil T (G-E14): every toolbar button runs the same core function as its key – with a selection it frames or switches it, never
//   replaces it; without one bold gives „****“, list and checkbox switch the line, the table comes after it, code a fence with
//   „code“ marked. At the pinboard card (the field without its own toolbar, the handle's runTool) and the details field (its toolbar).
//   The expectations are derived from the input (projekt-lehren: never only that a placeholder is there).
// - G-E15: a tap below a note's drawn text puts the caret at its end (noteHitAt with the reader's box), never „exact“.
// - PW-11, PW-7: a grip's pull that the system cancels writes nothing; a release without a net change neither.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef, useMemo } from 'react';
import { Gesture, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { useSharedValue } from 'react-native-reanimated';

import { canvasCardId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { CanvasCard, Id } from '@/core/domain/types';
import { CanvasCardControls } from '@/ui/canvas/CanvasCardControls';
import { noteHitAt, noteReaderBox } from '@/ui/canvas/noteCaret';
import { MarkdownField, type MarkdownFieldHandle } from '@/ui/markdown/MarkdownField';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';

import { makeTheme } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/pinnwand',
  useLocalSearchParams: () => ({}),
}));
// the reader module is imported for its measures only; its native renderer is not needed here
jest.mock('react-native-enriched-markdown', () => {
  throw new Error('no native Markdown renderer in Jest');
});
jest.mock('@/ui/markdown/styledField', () => ({ styledFieldOn: () => false, STYLED_FIELD_KEY: 'boardy.schreiben', STYLED_FIELD_ON: 'gestaltet', STYLED_FIELD_OFF: 'textfeld' }));

const NOOP = () => {};
const BEFORE = 'Milch, Brot, Kaffee';
const WORD = 'Brot';
const TABLE = '| A | B |\n| --- | --- |\n| 1 | 2 |';

/** What each button does with the word marked, and with the caret at the end – derived from BEFORE. */
const CASES: { key: string; label: string; marked: string; caret: string }[] = [
  { key: 'bold', label: 'Fett einfügen', marked: BEFORE.replace(WORD, `**${WORD}**`), caret: `${BEFORE}****` },
  { key: 'list', label: 'Liste einfügen', marked: `- ${BEFORE}`, caret: `- ${BEFORE}` },
  { key: 'task', label: 'Checkbox einfügen', marked: `- [ ] ${BEFORE}`, caret: `- [ ] ${BEFORE}` },
  { key: 'table', label: 'Tabelle einfügen', marked: `${BEFORE}\n\n${TABLE}`, caret: `${BEFORE}\n\n${TABLE}` },
  { key: 'code', label: 'Code einfügen', marked: BEFORE.replace(WORD, `\`${WORD}\``), caret: `${BEFORE}\n\`\`\`\ncode\n\`\`\`` },
];

async function select(start: number, end: number) {
  await fireEvent(screen.getByLabelText('Dokument'), 'selectionChange', { nativeEvent: { selection: { start, end } } });
}

describe('the toolbar natively (r14-gl6, G-E14): the same core function as the key, a selection kept', () => {
  const at = BEFORE.indexOf(WORD);

  it.each(CASES)('the pinboard card (the handle’s runTool): $key with the word marked and with the caret at the end', async ({ key, marked, caret }) => {
    const changed = jest.fn<(v: string) => void>();
    const handle = createRef<MarkdownFieldHandle>();
    await render(<MarkdownField ref={handle} value={BEFORE} onChangeText={changed} minHeight={120} width={360} images={false} bare toolbar="none" reader="card" family="ui" onModeKey={NOOP} onFocus={NOOP} onBlur={NOOP} onEscape={NOOP} />);
    await select(at, at + WORD.length);
    await act(async () => handle.current?.runTool?.(key));
    expect(changed).toHaveBeenLastCalledWith(marked);
    await select(BEFORE.length, BEFORE.length);
    await act(async () => handle.current?.runTool?.(key));
    expect(changed).toHaveBeenLastCalledWith(caret);
  });

  it.each(CASES)('the details field (its own toolbar): $label with the word marked and with the caret at the end', async ({ label, marked, caret }) => {
    const changed = jest.fn<(v: string) => void>();
    await render(<MarkdownField value={BEFORE} onChangeText={changed} minHeight={120} width={360} images={false} onModeKey={NOOP} onFocus={NOOP} onBlur={NOOP} onEscape={NOOP} />);
    await select(at, at + WORD.length);
    await fireEvent.press(screen.getByLabelText(label));
    expect(changed).toHaveBeenLastCalledWith(marked);
    await select(BEFORE.length, BEFORE.length);
    await fireEvent.press(screen.getByLabelText(label));
    expect(changed).toHaveBeenLastCalledWith(caret);
  });
});

const s = () => useAppStore.getState();
let n = 0;

describe('noteHitAt natively (r14-gl6, G-E15): the reader’s box decides, not the card’s height', () => {
  const TEXT = 'Einkauf\nBrot und Milch';
  let noteId: Id;
  const cardId = canvasCardId(DEFAULT_CANVAS_ID, 'note', 'n');

  beforeEach(async () => {
    setRepositoryForTests(createRepository(createDb(`gl6-caret-${n++}`)));
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], toast: undefined });
    await act(async () => {
      await s().init();
      noteId = (await s().createDocument({ kind: 'note', title: '', markdown: TEXT }))!;
    });
    // a high note (320): its reader 12 in, two lines of 20 (40 high), 216 wide
    noteReaderBox(cardId, { top: 12, height: 40, width: 216, face: 320 });
  });

  it('a tap below the text (90 % of the card): the caret at the end, nothing marked (PW-2, PW-3)', () => {
    expect(noteHitAt(cardId, noteId, Number.NaN, Number.NaN, 0.9)).toEqual({ caret: TEXT.length, exact: false });
  });

  it('a tap on the first line: the end of that line (before: the paragraph’s start)', () => {
    // y = 0.06 × 320 = 19.2 – 7.2 into the reader's 40: the first line (its 2 of 4 units)
    expect(noteHitAt(cardId, noteId, Number.NaN, Number.NaN, 0.06).caret).toBe('Einkauf'.length);
  });

  it('a tap above the text (the card’s top padding): its start', () => {
    expect(noteHitAt(cardId, noteId, Number.NaN, Number.NaN, 0.01).caret).toBe(0);
  });

  it('without the reader’s box (not laid out yet): the share of the card’s height, at the bottom the end', () => {
    noteReaderBox(cardId, null);
    expect(noteHitAt(cardId, noteId, Number.NaN, Number.NaN, 1).caret).toBe(TEXT.length);
    expect(noteHitAt(cardId, noteId, Number.NaN, Number.NaN, 0.2).caret).toBe('Einkauf'.length);
  });
});

// ---------------------------------------------------------------------------------------------------------------- the grips

const theme = makeTheme('deep');

function noteCard(patch: Partial<CanvasCard> = {}): CanvasCard {
  return { id: canvasCardId(DEFAULT_CANVAS_ID, 'note', 'g1'), canvasId: DEFAULT_CANVAS_ID, kind: 'note', refId: 'g1', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 0, updatedAt: 0, ...patch };
}

function Chosen({ c, onResize }: { c: CanvasCard; onResize: (id: Id, size: { width?: number; height?: number | null }) => void }) {
  const px = useSharedValue(0);
  const py = useSharedValue(0);
  const w = useSharedValue(c.width);
  const h = useSharedValue(120);
  const phase = useSharedValue(0);
  const resizing = useSharedValue(0);
  const zoom = useSharedValue(1);
  const surface = useMemo(() => ({ pan: Gesture.Pan(), tap: Gesture.Tap(), marquee: Gesture.Pan() }), []);
  return (
    <CanvasCardControls
      card={c}
      theme={theme}
      density="comfortable"
      px={px}
      py={py}
      w={w}
      h={h}
      phase={phase}
      resizing={resizing}
      zoom={zoom}
      selected
      primary
      grips
      arrows={0}
      touch
      editing={undefined}
      cut={false}
      surfacePan={surface.pan}
      surfaceTap={surface.tap}
      surfaceMarquee={surface.marquee}
      onResize={onResize}
      onMenu={jest.fn()}
    />
  );
}

describe('the grips natively (r14-gl6, PW-11, PW-7)', () => {
  it('a pull of the bottom grip the system cancels writes nothing; one that ends writes its height once', async () => {
    const resize = jest.fn<(id: Id, size: { width?: number; height?: number | null }) => void>();
    await render(<Chosen c={noteCard()} onResize={resize} />);
    // the first ACTIVE event starts the pull, the next one moves it (onUpdate)
    await act(async () => fireGestureHandler(getByGestureTestId('grip-height-a'), [{ state: State.BEGAN, absoluteY: 100 }, { state: State.ACTIVE, absoluteY: 100 }, { state: State.ACTIVE, absoluteY: 140 }, { state: State.CANCELLED, absoluteY: 140 }]));
    expect(resize).not.toHaveBeenCalled();
    await act(async () => fireGestureHandler(getByGestureTestId('grip-height-a'), [{ state: State.BEGAN, absoluteY: 100 }, { state: State.ACTIVE, absoluteY: 100 }, { state: State.ACTIVE, absoluteY: 140 }, { state: State.END, absoluteY: 140 }]));
    expect(resize).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenLastCalledWith(noteCard().id, { height: 160 });
  });

  it('a pull of the right grip there and back (the same grid width) writes nothing', async () => {
    const resize = jest.fn<(id: Id, size: { width?: number; height?: number | null }) => void>();
    await render(<Chosen c={noteCard()} onResize={resize} />);
    await act(async () => fireGestureHandler(getByGestureTestId('grip-width-a'), [{ state: State.BEGAN, absoluteX: 300 }, { state: State.ACTIVE, absoluteX: 300 }, { state: State.ACTIVE, absoluteX: 320 }, { state: State.ACTIVE, absoluteX: 302 }, { state: State.END, absoluteX: 302 }]));
    expect(resize).not.toHaveBeenCalled();
    await act(async () => fireGestureHandler(getByGestureTestId('grip-width-a'), [{ state: State.BEGAN, absoluteX: 300 }, { state: State.ACTIVE, absoluteX: 300 }, { state: State.ACTIVE, absoluteX: 340 }, { state: State.END, absoluteX: 340 }]));
    expect(resize).toHaveBeenLastCalledWith(noteCard().id, { width: 280 });
  });
});
