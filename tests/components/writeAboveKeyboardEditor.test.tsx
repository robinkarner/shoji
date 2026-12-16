// r14-gf16 (Auftrag runde14-1.0.1 Paket GF16 requirement 2 „Editor nativ (DocumentPane.tsx): Einzug für die Tastatur, die
// Schreibstelle bleibt bis zur letzten Zeile sichtbar“, Systemanalyse Z-3): the files' editor natively (jest-expo, iOS) with a
// keyboard over 40 % of the screen – the caret's line is scrolled above the keys when they come, follows the field when it grows
// by a line, and the keys going down give the room back. The real store on fake-indexeddb and the real pane and editor; the layout
// reports the native layout pass would give are fired by the test (the field, the column, the scroll view).

import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard, ScrollView } from 'react-native';

import type { Id } from '@/core/domain/types';
import { KEYBOARD_GAP } from '@/core/layout/keyboardReveal';
import { DocumentPane } from '@/ui/library/DocumentPane';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';
import { LINE } from '@/ui/theme/tokens';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/dateien',
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-enriched-markdown', () => {
  throw new Error('no native Markdown renderer in Jest');
});
// the plain field (its text is the TextInput's value); the styled one draws the same text as pieces
jest.mock('@/ui/markdown/styledField', () => ({ styledFieldOn: () => false, STYLED_FIELD_KEY: 'boardy.schreiben', STYLED_FIELD_ON: 'gestaltet', STYLED_FIELD_OFF: 'textfeld' }));

/** iPad held landscape: the pane's scroll view below the top bar, down to the window's foot; the keyboard 42 % of 820. */
const SCREEN_H = 820;
const SCROLL_TOP = 61;
const VIEW_H = SCREEN_H - SCROLL_TOP;
const KEYS = Math.round(SCREEN_H * 0.42);
/** What can be seen above the keys, the gap kept. */
const ABOVE = VIEW_H - KEYS - KEYBOARD_GAP;
/** The column's place in the content (the pane's 20 px padding above it) and the field's below the head. */
const COLUMN_Y = 20;
const FIELD_Y = 130;
const LINES = 40;
/** The field's height: its lines and 11 px (border and padding) above and below. */
const fieldH = (lines: number) => lines * LINE.input + 22;

let keyboard: Record<string, (e: unknown) => void> = {};
type ScrollCall = { x?: number; y?: number; animated?: boolean };
const scrollTo = (ScrollView.prototype as unknown as { scrollTo: { mock: { calls: [ScrollCall][] }; mockClear: () => void } }).scrollTo;
type Measure = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
let n = 0;

const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) {
      await writesSettled();
      await new Promise<void>((r) => setImmediate(r));
    }
  });
const frames = () => act(async () => new Promise<void>((r) => setTimeout(r, 40)));
const showKeyboard = async () => {
  await act(async () => keyboard.keyboardWillShow?.({ endCoordinates: { height: KEYS, screenY: SCREEN_H - KEYS, screenX: 0, width: 1180 } }));
  await frames();
};
const hideKeyboard = async () => {
  await act(async () => keyboard.keyboardWillHide?.({ endCoordinates: { height: 0, screenY: SCREEN_H, screenX: 0, width: 1180 } }));
  await frames();
};

beforeEach(async () => {
  keyboard = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    keyboard[name] = fn;
    return { remove: () => undefined };
  }) as never);
  jest.spyOn(ScrollView.prototype as unknown as Measure, 'measureInWindow').mockImplementation((cb) => cb(0, SCROLL_TOP, 1180, VIEW_H));
  scrollTo.mockClear();
  setRepositoryForTests(createRepository(createDb(`pane-keys-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().updateSettings({ density: 'comfortable', theme: 'lite' });
  });
});
afterEach(() => {
  jest.restoreAllMocks();
});

type Host = { type: string; props: Record<string, unknown> };
const hosts = (p: (h: Host) => boolean) => (screen as unknown as { container: { queryAll(p: (h: Host) => boolean): Host[] } }).container.queryAll(p);
const layoutOf = (h: Host, layout: { y: number; height: number }) => act(async () => (h.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, width: 760, ...layout } } }));

/**
 * A document of `LINES` lines opened for writing in the pane, laid out as the native pass would; returns the field and its text.
 * `doc`: another text drawn in `rows` rows, and the editor's wrap laid out 760 wide (its caret estimate wraps at that width).
 */
async function openWriting(doc?: { text: string; rows: number }): Promise<{ field: Host; text: string; scroll: Host }> {
  const text = doc?.text ?? Array.from({ length: LINES }, (_, i) => `Zeile ${i + 1} des Dokuments`).join('\n');
  const rows = doc?.rows ?? LINES;
  let id: Id | undefined;
  await act(async () => {
    id = await useAppStore.getState().createDocument({ kind: 'document', title: 'Langes Dokument', markdown: text });
  });
  await settle();
  // the library's request: open in writing with the caret at the end of the text
  useLibraryUi.getState().askEditor(id!, 'write');
  await render(<DocumentPane docId={id!} place="view" />);
  await settle();
  const scroll = hosts((h) => h.type === 'RCTScrollView')[0];
  expect(scroll).toBeTruthy();
  const field = screen.getByLabelText('Dokument') as unknown as Host;
  const column = hosts((h) => typeof h.props.onLayout === 'function' && (h.props.style as { maxWidth?: number } | undefined)?.maxWidth === 760)[0];
  expect(column).toBeTruthy();
  await layoutOf(scroll, { y: 0, height: VIEW_H });
  if (doc) {
    // the views between the field and the column (the editor's wrap among them): 760 wide, at their parent's top
    for (let p = (field as unknown as { parent: (Host & { parent: unknown }) | null }).parent; p && p !== column; p = p.parent as typeof p) {
      if (typeof p.props.onLayout === 'function') await layoutOf(p, { y: 0, height: fieldH(rows) });
    }
  }
  await layoutOf(field, { y: FIELD_Y, height: fieldH(rows) });
  await layoutOf(column, { y: COLUMN_Y, height: FIELD_Y + fieldH(rows) + 56 });
  await act(async () => fireEvent(field as never, 'focus'));
  await act(async () => fireEvent(field as never, 'selectionChange', { nativeEvent: { selection: { start: text.length, end: text.length } } }));
  return { field, text, scroll };
}

const lastY = () =>
  scrollTo.mock.calls
    .map((c) => c[0])
    .filter((c) => typeof c.y === 'number')
    .at(-1)?.y;
/** The field's bottom edge in the scroll content. */
const fieldBottom = (lines: number) => COLUMN_Y + FIELD_Y + fieldH(lines);

describe('files’ editor natively: the place being written stays above the keyboard (requirement 2)', () => {
  it('writing at the end of a long document: the keys come, the last line goes above them', async () => {
    await openWriting();
    // without the keys the last line lies far below the view
    expect(fieldBottom(LINES)).toBeGreaterThan(VIEW_H);
    scrollTo.mockClear();
    await showKeyboard();
    const y = lastY();
    expect(y).toBeDefined();
    // the field's bottom (its last line and its padding) the gap above the keys
    expect(fieldBottom(LINES) - (y ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
    expect(fieldBottom(LINES) - (y ?? 0)).toBeGreaterThan(ABOVE - LINE.input);
    expect(scrollTo.mock.calls.at(-1)?.[0].animated).toBe(true);
  });

  it('a new line at the end: the field grows, the pane follows it – down to the last line', async () => {
    const { field, scroll } = await openWriting();
    await showKeyboard();
    const y = lastY() ?? 0;
    // natively the scroll view reports where it stands
    await act(async () => fireEvent.scroll(scroll as never, { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 760, height: 3000 }, layoutMeasurement: { width: 760, height: VIEW_H } } }));
    scrollTo.mockClear();
    await layoutOf(field, { y: FIELD_Y, height: fieldH(LINES + 1) });
    const next = lastY();
    expect(next).toBeDefined();
    expect(next).toBeCloseTo(y + LINE.input, 0);
    expect(fieldBottom(LINES + 1) - (next ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
  });

  it('a caret in the middle that shows already moves nothing; one under the keys comes up', async () => {
    const { field, text, scroll } = await openWriting();
    // the caret on line 5: seen above the keys from the top of the document
    const line5 = text.indexOf('Zeile 5 ');
    await act(async () => fireEvent(field as never, 'selectionChange', { nativeEvent: { selection: { start: line5, end: line5 } } }));
    scrollTo.mockClear();
    await showKeyboard();
    expect(lastY()).toBeUndefined();
    await hideKeyboard();
    // the caret on line 14: under the keys from the top – it comes up, its line above them
    const line14 = text.indexOf('Zeile 14 ');
    await act(async () => fireEvent(field as never, 'selectionChange', { nativeEvent: { selection: { start: line14, end: line14 } } }));
    await act(async () => fireEvent.scroll(scroll as never, { nativeEvent: { contentOffset: { x: 0, y: 0 }, contentSize: { width: 760, height: 3000 }, layoutMeasurement: { width: 760, height: VIEW_H } } }));
    scrollTo.mockClear();
    await showKeyboard();
    const y = lastY();
    expect(y).toBeDefined();
    const caretBottom = COLUMN_Y + FIELD_Y + 11 + 14 * LINE.input;
    expect(caretBottom - (y ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
    expect(caretBottom - (y ?? 0)).toBeGreaterThan(0);
  });

  // Sammelrunde Los 1.0.1 (R14-GF16-B1): a Markdown paragraph is one logical line of many rows – counted as one, two paragraphs
  // above the caret put the band 13 rows too high, and the caret stayed under the keys
  it('two wrapped paragraphs above the caret: its row comes up above the keys (each line counts by the rows it wraps into)', async () => {
    const para = 'Ein langer Absatz '.repeat(30).trim();
    const points = Array.from({ length: 20 }, (_, i) => `- Punkt ${i + 1}`);
    const text = ['# Titel', para, para, ...points].join('\n');
    // at 760 px, the field's 13-px insets and Inter's average glyph: 91 characters a row – a paragraph of 539 wraps into 6 rows
    const { field, scroll } = await openWriting({ text, rows: 1 + 6 + 6 + points.length });
    const caret = text.indexOf('- Punkt 3') + '- Punkt 3'.length;
    await act(async () => fireEvent(field as never, 'selectionChange', { nativeEvent: { selection: { start: caret, end: caret } } }));
    await act(async () => fireEvent.scroll(scroll as never, { nativeEvent: { contentOffset: { x: 0, y: 0 }, contentSize: { width: 760, height: 3000 }, layoutMeasurement: { width: 760, height: VIEW_H } } }));
    scrollTo.mockClear();
    await showKeyboard();
    const y = lastY();
    expect(y).toBeDefined();
    // the caret's row: the title, two paragraphs of 6 rows, three points – its bottom above the keys, not under them
    const caretBottom = COLUMN_Y + FIELD_Y + 11 + (1 + 6 + 6 + 3) * LINE.input;
    expect(caretBottom - (y ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
    expect(caretBottom - (y ?? 0)).toBeGreaterThan(LINE.input);
  });

  it('the keys going down: a scroll in their room comes back to the end of the content; the title field has no writing place', async () => {
    const { field, scroll } = await openWriting();
    await showKeyboard();
    // scrolled to the very end of the content with the room (the field's foot above the keys and the tail below it)
    const end = COLUMN_Y + FIELD_Y + fieldH(LINES) + 56 + 64 + KEYS - VIEW_H;
    await act(async () => fireEvent.scroll(scroll as never, { nativeEvent: { contentOffset: { x: 0, y: end }, contentSize: { width: 760, height: 3000 }, layoutMeasurement: { width: 760, height: VIEW_H } } }));
    scrollTo.mockClear();
    await hideKeyboard();
    expect(lastY()).toBe(end - KEYS);
    // the body loses the focus (the title takes it): the keys coming again move nothing
    await act(async () => fireEvent(field as never, 'blur', { nativeEvent: {} }));
    await act(async () => fireEvent.scroll(scroll as never, { nativeEvent: { contentOffset: { x: 0, y: 0 }, contentSize: { width: 760, height: 3000 }, layoutMeasurement: { width: 760, height: VIEW_H } } }));
    scrollTo.mockClear();
    await showKeyboard();
    expect(lastY()).toBeUndefined();
  });
});
