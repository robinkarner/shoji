// r12c/p17b (Auftrag runde12-los-c, Paket 17b Anf. 3 and 9 „Jest (Notiz-, Dokument-, Element-Karte in drei Zoomstufen)“): what a
// pinboard card shows at the three levels of the semantic zoom – below 40 % title and colour, 40–90 % title and the preview rows (as
// many lines as the frame holds, 3–8, r12fs/fs10), from 90 % everything (the Markdown reader; in Jest its plain fallback). A collapsed card shows its title row, a card whose target is
// gone the placeholder „Ziel gelöscht“ (its „Entfernen“ lies beside the gesture area, CanvasCardControls – P17C-B1).

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { type StyleProp, StyleSheet, type TextStyle } from 'react-native';

import { type CardDetail, DOCUMENT_WRITE_FIELD_MAX } from '@/core/canvas/autoSize';
import { canvasCardId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { CanvasCard, Id } from '@/core/domain/types';
import { measuredHeight } from '@/ui/canvas/cardHeights';
import { CanvasCardFace } from '@/ui/canvas/CanvasCardFace';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';

import { HIDDEN, makeTheme } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/pinnwand',
  useLocalSearchParams: () => ({}),
}));

const theme = makeTheme('lite');
const s = () => useAppStore.getState();
const NOTE_TEXT = 'Einkauf\nBrot und Milch\nKäse vom Markt\nÄpfel\nFünfte Zeile';
const DOC_TEXT = '# Reiseplan\n\nErster Tag am See.\n\nZweiter Tag in den Bergen.';

let n = 0;
let noteId: Id;
let docId: Id;
let itemId: Id;

beforeEach(async () => {
  setRepositoryForTests(createRepository(createDb(`canvas-face-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], toast: undefined });
  await act(async () => {
    await s().init();
    noteId = (await s().createDocument({ kind: 'note', title: '', markdown: NOTE_TEXT }))!;
    docId = (await s().createDocument({ kind: 'document', title: '', markdown: DOC_TEXT }))!;
    itemId = (await s().createItem({ title: 'Zahnarzt anrufen', columnId: s().columns[0].id, week: s().currentWeek })).id;
  });
});

function card(kind: CanvasCard['kind'], refId: Id, patch: Partial<CanvasCard> = {}): CanvasCard {
  return { id: canvasCardId(DEFAULT_CANVAS_ID, kind, refId), canvasId: DEFAULT_CANVAS_ID, kind, refId, x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 0, updatedAt: 0, ...patch };
}

async function face(c: CanvasCard, detail: CardDetail, frameHeight = 96) {
  await render(<CanvasCardFace card={c} detail={detail} theme={theme} density="comfortable" whole={false} cut={false} measureKey={`${c.id}|test`} frameHeight={frameHeight} editing={undefined} editRequest={0} editCaret={undefined} />);
}

describe('CanvasCardFace: a note at the three levels', () => {
  it('below 40 %: its title only (the first line)', async () => {
    await face(card('note', noteId), 'title');
    expect(screen.getByText('Einkauf')).toBeTruthy();
    expect(screen.queryByText(/Brot und Milch/, HIDDEN)).toBeNull();
  });

  it('40–90 %: its rows one per line, as many as the frame holds (3 in the least frame, more in a higher one)', async () => {
    await face(card('note', noteId), 'preview');
    for (const line of ['Einkauf', 'Brot und Milch', 'Käse vom Markt']) expect(screen.getByText(line).props.numberOfLines).toBe(1);
    expect(screen.queryByText('Äpfel', HIDDEN)).toBeNull();
    await face(card('note', noteId), 'preview', 160);
    expect(screen.getByText('Fünfte Zeile')).toBeTruthy();
  });

  it('from 90 %: the whole text (read from the document)', async () => {
    await face(card('note', noteId), 'full');
    expect(await screen.findByText(/Fünfte Zeile/, HIDDEN)).toBeTruthy();
  });
});

describe('CanvasCardFace: a document at the three levels', () => {
  it('below 40 %: eyebrow and title, no text', async () => {
    await face(card('document', docId), 'title');
    expect(screen.getByText('DOKUMENT')).toBeTruthy();
    expect(screen.getByText('Reiseplan')).toBeTruthy();
    expect(screen.queryByText(/Erster Tag/, HIDDEN)).toBeNull();
  });

  it('40–90 %: title once and the rows after it in serif', async () => {
    await face(card('document', docId), 'preview', 200);
    expect(screen.getByText('Erster Tag am See.')).toBeTruthy();
    expect(screen.getByText('Zweiter Tag in den Bergen.')).toBeTruthy();
    expect(screen.getAllByText('Reiseplan', HIDDEN)).toHaveLength(1);
  });

  it('from 90 %: the whole text, its first heading not twice', async () => {
    await face(card('document', docId), 'full');
    expect(await screen.findByText(/Zweiter Tag in den Bergen/, HIDDEN)).toBeTruthy();
    expect(screen.getAllByText('Reiseplan', HIDDEN)).toHaveLength(1);
  });

  it('from 90 %: a long first line (its title cut with „…“) goes on where the title stopped – its start not twice', async () => {
    const long = 'Was am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fällt weg, ohne schlechtes Gewissen.';
    let id = '' as Id;
    await act(async () => {
      id = (await s().createDocument({ kind: 'document', title: '', markdown: `${long}\n\nZweiter Absatz.` }))!;
    });
    await face(card('document', id), 'full');
    expect(await screen.findByText(/Zweiter Absatz/, HIDDEN)).toBeTruthy();
    expect(screen.getAllByText(/Was am Montag/, HIDDEN)).toHaveLength(1);
    expect(screen.getByText(/llt weg, ohne schlechtes Gewissen/, HIDDEN)).toBeTruthy();
  });
});

// r13-u3 (U-E4, requirement 2): a document is written in its card like a note – at every level, its field capped at
// DOCUMENT_WRITE_FIELD_MAX (then it scrolls inside); an own title stands above the field, a title from the first line is that line.
describe('CanvasCardFace: a document written in its card (r13-u3)', () => {
  type HostNode = { type: string; props: Record<string, unknown>; children: (HostNode | string)[] | null };
  /** The text the field shows: its value or, styled natively, its Text pieces joined. */
  const fieldText = () => {
    const input = screen.getByLabelText('Dokument') as unknown as HostNode;
    if (typeof input.props.value === 'string') return input.props.value;
    let out = '';
    const walk = (node: HostNode | string) => {
      if (typeof node === 'string') out += node;
      else (node.children ?? []).forEach(walk);
    };
    (input.children ?? []).forEach(walk);
    return out;
  };
  const writing = (c: CanvasCard, detail: CardDetail) =>
    render(<CanvasCardFace card={c} detail={detail} theme={theme} density="comfortable" whole={false} cut={false} measureKey={`${c.id}|writing`} frameHeight={detail === 'preview' ? 200 : 0} editing="doc" editRequest={1} editCaret={undefined} />);

  it('eyebrow and the field with the whole text (its title line in it, not twice) – at the preview level too; the field stops at its maximum', async () => {
    for (const detail of ['preview', 'full'] as const) {
      await writing(card('document', docId), detail);
      expect(screen.getByText('DOKUMENT')).toBeTruthy();
      await waitFor(() => expect(fieldText()).toBe(DOC_TEXT));
      // the title once: as the field's first line (a styled piece), no title row above it
      expect(screen.getAllByText('Reiseplan', HIDDEN)).toHaveLength(1);
      const style = StyleSheet.flatten(screen.getByLabelText('Dokument').props.style as StyleProp<TextStyle>);
      expect(style.maxHeight).toBe(DOCUMENT_WRITE_FIELD_MAX);
    }
  });

  it('an own title (not in the text) stands above the field', async () => {
    let id = '' as Id;
    await act(async () => {
      id = (await s().createDocument({ kind: 'document', title: 'Packliste', markdown: 'Zelt und Schlafsack' }))!;
    });
    await writing(card('document', id), 'full');
    expect(screen.getByText('Packliste')).toBeTruthy();
    await waitFor(() => expect(fieldText()).toBe('Zelt und Schlafsack'));
  });

  it('R13-U3-B4: an own title that is the text\'s first heading stands once – as the field\'s first line, not above it', async () => {
    let id = '' as Id;
    await act(async () => {
      id = (await s().createDocument({ kind: 'document', title: 'Jahresziele', markdown: '# Jahresziele\n\nZehn Kilometer laufen' }))!;
    });
    await writing(card('document', id), 'full');
    await waitFor(() => expect(fieldText()).toBe('# Jahresziele\n\nZehn Kilometer laufen'));
    // the field's own piece only (its styled heading), no title row in the head
    expect(screen.queryAllByText('Jahresziele', HIDDEN)).toHaveLength(1);
  });
});

describe('CanvasCardFace: an item card, collapsed cards and placeholders', () => {
  it('an item is the board card (title live from the store) at every level', async () => {
    for (const detail of ['title', 'preview', 'full'] as const) {
      await face(card('item', itemId, { width: 220 }), detail);
      expect(screen.getByText('Zahnarzt anrufen')).toBeTruthy();
    }
    await act(async () => {
      await s().applyAction('Titel geändert', [{ itemId, before: { title: 'Zahnarzt anrufen' }, after: { title: 'Zahnarzt verschoben' } }]);
    });
    expect(screen.getByText('Zahnarzt verschoben')).toBeTruthy();
  });

  // r14-bf (P11, P12): in Lite the card's tone lay 1.02:1 on the table; its text stood 7 px above its symbol
  it('lite: the notes’ shadow around the card and a whole edge in a tone of 1.9:1; its text between two growing rooms', async () => {
    await face(card('item', itemId, { width: 220 }), 'full');
    const body = screen.getByText('Zahnarzt anrufen').parent!;
    const rooms = body.children.filter((c) => typeof c !== 'string' && StyleSheet.flatten(c.props.style as StyleProp<TextStyle>)?.flexGrow === 1);
    expect(rooms).toHaveLength(2);
    const cardBox = StyleSheet.flatten(body.parent!.props.style as StyleProp<TextStyle>) as Record<string, unknown>;
    expect(cardBox.borderColor).toBe(theme.c.weekLine);
    expect(cardBox.borderWidth).toBe(1);
    // the frame (it clips its content, not its own shadow)
    let frame = body.parent!.parent;
    while (frame && (StyleSheet.flatten(frame.props.style as StyleProp<TextStyle>) as Record<string, unknown> | undefined)?.overflow !== 'hidden') frame = frame.parent;
    expect((StyleSheet.flatten(frame!.props.style as StyleProp<TextStyle>) as Record<string, unknown>).boxShadow).toBe(theme.c.shadow1);
  });

  it('collapsed: the title row only', async () => {
    await face(card('note', noteId, { collapsed: true }), 'full');
    expect(screen.getByText('Einkauf')).toBeTruthy();
    expect(screen.queryByText(/Fünfte Zeile/, HIDDEN)).toBeNull();
  });

  it('a card whose target is gone: „Ziel gelöscht“ – no button in the face (a tap there is the card’s, P17C-B1)', async () => {
    await face(card('note', 'gone-note'), 'full');
    expect(screen.getByText('Ziel gelöscht')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karte ohne Ziel entfernen' })).toBeNull();
  });
});

// FS10-PINNWAND-B3/B4: the face reports its height once its text shows and its reader has content – the reader of the web parses
// after it mounts and draws nothing until then; the layout of the moment it turns active may bring no event of its own.
describe('CanvasCardFace: the height measurement (FS10-PINNWAND-B4)', () => {
  const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 238, height } } });
  type JsonNode = { props: Record<string, unknown>; children: (JsonNode | string)[] | null };
  /**
   * The layout handlers of the views that report one: the measured content first, then the reader's box (tree order). r14-gl6
   * (G-E15, N378): natively the face's frame reports its own height before them (noteCaret judges a tap's point in the card by it) –
   * the outermost handler, left out here.
   */
  const measuring = (): ((e: unknown) => void)[] => {
    const out: ((e: unknown) => void)[] = [];
    const walk = (n: JsonNode | JsonNode[] | string | null) => {
      if (!n || typeof n === 'string') return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (typeof n.props.onLayout === 'function') out.push(n.props.onLayout as (e: unknown) => void);
      (n.children ?? []).forEach(walk);
    };
    const root = screen.toJSON() as unknown as JsonNode;
    // the face frame reports its height (natively)
    expect(typeof root.props.onLayout).toBe('function');
    walk(root);
    return out.slice(1);
  };
  const fire = (handler: ((e: unknown) => void) | undefined, height: number) => act(() => handler?.(layout(height)));
  const tick = () => act(async () => await new Promise((r) => setTimeout(r, 5)));
  let k = 0;

  async function renderFace(c: CanvasCard, detail: CardDetail, key: string) {
    const el = (d: CardDetail) => <CanvasCardFace card={c} detail={d} theme={theme} density="comfortable" whole={false} cut={false} measureKey={key} frameHeight={96} editing={undefined} editRequest={0} editCaret={undefined} />;
    const r = await render(el(detail));
    return (d: CardDetail) => act(async () => r.rerender(el(d)));
  }

  it('the preview level reports nothing; at the full level the empty reader neither; its content reports the laid-out height and the border', async () => {
    const key = `b4-a-${k++}`;
    const show = await renderFace(card('note', noteId), 'preview', key);
    await fire(measuring()[0], 122);
    expect(measuredHeight(key)).toBeUndefined();
    await show('full');
    await screen.findByText(/Fünfte Zeile/, HIDDEN);
    const [content, readerBox] = measuring();
    expect(readerBox).toBeTruthy();
    // the reader has not drawn yet: the face without it is not the note's height
    await fire(readerBox, 0);
    await fire(content, 22);
    await tick();
    expect(measuredHeight(key)).toBeUndefined();
    await fire(content, 122);
    await fire(readerBox, 100);
    await tick();
    expect(measuredHeight(key)).toBe(124);
  });

  it('a reader as high as the preview rows before it: no layout of the content comes, its height is reported all the same', async () => {
    const key = `b4-b-${k++}`;
    const show = await renderFace(card('note', noteId), 'preview', key);
    // the preview rows' layout – the full level's text is exactly as high
    await fire(measuring()[0], 42);
    await show('full');
    await screen.findByText(/Fünfte Zeile/, HIDDEN);
    await fire(measuring()[1], 20);
    await tick();
    expect(measuredHeight(key)).toBe(44);
  });
});
