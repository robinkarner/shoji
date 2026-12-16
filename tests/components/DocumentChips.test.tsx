// r12c/p16b1 (Auftrag runde12-los-c, Paket 16b Anf. 1, 2, 4 and 6 „Jest (Chip-Leiste)“): the chip row of the details' section
// „Dokumente“ – one chip per document in its order, the active one selected; a press activates (the mouse at the press-in, touch at
// the release), the active chip's „⋯“ opens its menu, „Umbenennen“ turns the chip into a field, a long press at touch opens „An
// Aufgabe hängen …“; before the panel stands open only a row of the same height. r13-g10 (G10-E1): „Neues Dokument“ and „Aus
// Dateien …“ are two symbols beside the heading (DocumentSectionActions), no longer in the row; without documents no row. The
// card's paperclip: number in the meta line, also without a date.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { Id } from '@/core/domain/types';
import { CardView } from '@/ui/board/CardView';
import { DOC_ACTION_SIZE, DOC_CHIP_HOLD_MS, DocumentChips, DocumentSectionActions, singleChipMax } from '@/ui/inspector/DocumentChips';
import { useDocumentDialogs } from '@/ui/library/libraryActions';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';

import { HIDDEN, makeItem, makeTheme } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

const theme = makeTheme('lite');
const s = () => useAppStore.getState();

let n = 0;
let itemId: Id;
let docA: Id;
let docB: Id;

beforeEach(async () => {
  setRepositoryForTests(createRepository(createDb(`chips-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  useDocumentDialogs.setState({ menu: undefined, picker: undefined, docPicker: undefined, renameChip: undefined });
  await act(async () => {
    await s().init();
    const item = await s().createItem({ title: 'Wandern', columnId: s().columns[0].id, week: s().currentWeek });
    itemId = item.id;
    docA = (await s().createDocument({ kind: 'document', title: 'Packliste', markdown: 'a', linkTo: itemId }))!;
    docB = (await s().createDocument({ kind: 'note', title: 'Route', markdown: 'b', linkTo: itemId }))!;
  });
});

async function chips(props: Partial<Parameters<typeof DocumentChips>[0]> = {}) {
  const onActivate = jest.fn();
  await render(<DocumentChips itemId={itemId} theme={theme} touch={false} ready activeId={docA} onActivate={onActivate} {...props} />);
  return { onActivate };
}

describe('DocumentChips', () => {
  it('one chip per document in its order, the active one selected', async () => {
    await chips();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.props.accessibilityLabel)).toEqual(['Dokument: Packliste', 'Notiz: Route']);
    expect(screen.getByRole('tab', { name: 'Dokument: Packliste' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Notiz: Route' })).not.toBeSelected();
    // the order follows reorderItemDocuments
    await act(async () => {
      await s().reorderItemDocuments(itemId, [docB, docA]);
    });
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Notiz: Route', 'Dokument: Packliste']);
  });

  it('the mouse activates at the press itself (P16B1-B2); the row holds the chips only (r13-g10)', async () => {
    const { onActivate } = await chips();
    // a save on the press may widen the chip before it – the release would miss this one, so the press-in counts
    await fireEvent(screen.getByRole('tab', { name: 'Notiz: Route' }), 'pressIn');
    expect(onActivate).toHaveBeenCalledWith(docB);
    // the tab list holds the chips only (P16B1-B5); „Neues Dokument“ and „Vorhandenes Dokument …“ (r13-gk3, before „Aus Dateien …“)
    // stand beside the heading (G10-E1)
    // (a scroll view is no accessibility element for getByRole – found by its name, its role checked on the props)
    const list = screen.getByLabelText('Dokumente');
    expect(list.props.role).toBe('tablist');
    expect(within(list).getAllByRole('tab')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Neues Dokument' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Vorhandenes Dokument …' })).toBeNull();
    // a single document takes the whole row (no buttons beside it any more)
    expect(singleChipMax(288)).toBe(288);
  });

  it('r14-gf8 Nachbesserung (R14-GF8-G3, N222): the chips wrap into lines – no sideways scroll box, every chip at most the row’s width', async () => {
    await chips();
    const list = screen.getByLabelText('Dokumente');
    expect(StyleSheet.flatten(list.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    // no scroll box in the row (RN's ScrollView renders an RCTScrollView host)
    expect(JSON.stringify(screen.toJSON())).not.toContain('RCTScrollView');
    expect(within(list).getAllByRole('tab')).toHaveLength(2);
  });

  it('without documents: no row (r13-g10)', async () => {
    let other: Id = '';
    await act(async () => {
      other = (await s().createItem({ title: 'Leer', columnId: s().columns[0].id, week: s().currentWeek })).id;
    });
    await chips({ itemId: other, activeId: undefined });
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByText('Neu')).toBeNull();
    expect(screen.queryByText('Vorhandenes Dokument …')).toBeNull();
    expect(screen.toJSON()).toBeNull();
  });

  it('before the panel stands open: no chips, a row of the same height', async () => {
    await chips({ ready: false });
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByLabelText('Dokumente')).toBeNull();
  });

  it('r13-g10 (G10-E1), r13-gk3: „Neues Dokument“ and „Vorhandenes Dokument …“ as two named symbols, 28 px with the mouse, 44 px at touch', async () => {
    const onNew = jest.fn();
    await render(<DocumentSectionActions itemId={itemId} theme={theme} onNew={onNew} />);
    const plus = screen.getByRole('button', { name: 'Neues Dokument' });
    const files = screen.getByRole('button', { name: 'Vorhandenes Dokument …' });
    expect(screen.getByTestId('icon-FilePlus', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('icon-Files', HIDDEN)).toBeTruthy();
    expect(DOC_ACTION_SIZE).toBe(28);
    await fireEvent.press(plus);
    expect(onNew).toHaveBeenCalledTimes(1);
    await fireEvent.press(files);
    expect(useDocumentDialogs.getState().docPicker).toEqual({ itemId });
  });

  it('the active chip offers its menu; „Umbenennen“ turns it into a field that saves on Enter', async () => {
    await chips();
    expect(screen.queryByRole('button', { name: 'Menü: Route' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Menü: Packliste' }));
    expect(useDocumentDialogs.getState().menu).toMatchObject({ docId: docA, itemId });
    await act(async () => {
      useDocumentDialogs.getState().setRenameChip({ itemId, docId: docA });
    });
    const field = screen.getByLabelText('Dokument umbenennen');
    await fireEvent.changeText(field, 'Packliste Herbst');
    await act(async () => {
      fireEvent(field, 'submitEditing');
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(s().docIndex.get(docA)?.title).toBe('Packliste Herbst');
    expect(useDocumentDialogs.getState().renameChip).toBeUndefined();
    expect(screen.getByRole('tab', { name: 'Dokument: Packliste Herbst' })).toBeTruthy();
  });

  it('touch: the release activates, never the touch-down (a swipe through the row only scrolls)', async () => {
    const { onActivate } = await chips({ touch: true });
    const chip = screen.getByRole('tab', { name: 'Notiz: Route' });
    await fireEvent(chip, 'pressIn');
    expect(onActivate).not.toHaveBeenCalled();
    await fireEvent.press(chip);
    expect(onActivate).toHaveBeenCalledWith(docB);
  });

  it('touch: a long press (250 ms) opens „An Aufgabe hängen …“ for that document', async () => {
    await chips({ touch: true });
    const chip = screen.getByRole('tab', { name: 'Notiz: Route' });
    expect(DOC_CHIP_HOLD_MS).toBe(250);
    await fireEvent(chip, 'longPress');
    expect(useDocumentDialogs.getState().picker).toEqual({ docId: docB });
  });
});

describe('paperclip of the card', () => {
  it('number in the meta line, also without a date; none without documents', async () => {
    const item = makeItem({ id: 'it-clip', date: undefined });
    useAppStore.setState({ docCountByItem: new Map([['it-clip', 2]]) });
    await render(<CardView item={item} colorKey="blue" timeRanges={[]} theme={theme} density="comfortable" />);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByTestId('icon-Paperclip', HIDDEN)).toBeTruthy();
    await act(async () => {
      useAppStore.setState({ docCountByItem: new Map() });
    });
    expect(screen.queryByTestId('icon-Paperclip', HIDDEN)).toBeNull();
  });
});
