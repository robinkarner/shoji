// Titel direkt im Element (InlineTitle) bei montierten Reitern (Runde 11): ein Feld öffnet nur in der Szene, die die Bearbeitung
// festhält (useTitleEdit.scene, vom ersten Feld gesetzt); der Abbau eines Felds ohne Blur speichert dessen Eingabe auch dann,
// wenn ein zweites Feld die Bearbeitung übernommen hat – verwerfen und beenden darf nur das Feld, das sie hat.
// Vorher kehrte der Abbau eines Nicht-Eigentümers vor dem Speichern zurück (getippter Text weg), und Enter im zweiten Feld
// verwarf danach das frische Element.
// r12s/p10 (N044, N024): an unchanged new item is never discarded any more; every keystroke is mirrored into the details
// (the title session's draft, r14-gl4; imported here under its old name useTitleDraft); an ending field never ends the edit a tap
// has started in another card; a selection asked for from outside
// (the double click's word) is applied when the field mounts.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { Item } from '@/core/domain/types';
import type { ViewKey } from '@/ui/app/views';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { commitInlineTitle, InlineTitle, selectInlineTitle, type TitleZoneTarget } from '@/ui/board/InlineTitle';
import { handTitleToPage, useItemDeleteAsk, useTitleEdit } from '@/ui/state/itemUi';
import { resetTitleSessionForTests, useTitleSession as useTitleDraft } from '@/ui/state/titleSession';

import { makeItem, makeTheme } from './helpers';

interface StoreMock {
  items: Record<string, Item>;
  applyAction: jest.Mock<(label: string, patches: { itemId: string; after: { title?: string } }[]) => Promise<boolean>>;
}

// Der echte Store zöge Repository und Datenbank nach sich; InlineTitle liest nur getState(). applyAction schreibt wie
// applyToMemory sofort in den Speicher (Titel und updatedAt).
jest.mock('@/ui/state/appStore', () => {
  const state = {
    items: {} as Record<string, { title: string; updatedAt: number }>,
    applyAction: jest.fn(async (_label: string, patches: { itemId: string; after: { title?: string } }[]) => {
      for (const p of patches) {
        const cur = state.items[p.itemId];
        if (cur && p.after.title !== undefined) state.items[p.itemId] = { ...cur, title: p.after.title, updatedAt: cur.updatedAt + 1 };
      }
      return true;
    }),
  };
  return { useAppStore: { getState: () => state }, __state: state };
});

// The scene module pulls in router and store; InlineTitle needs only the scene context.
jest.mock('@/ui/app/viewScene', () => ({ ViewKeyContext: jest.requireActual<typeof import('react')>('react').createContext(null) }));

const store = (jest.requireMock('@/ui/state/appStore') as { __state: StoreMock }).__state;
const theme = makeTheme('lite');
const FRESH = 'Neues Element';
const LABEL = 'Titel bearbeiten';
let seq = 0;

/** Neues Element im Speicher (eigene Id je Fall: die Feld-Eigentümer gelten modulweit). */
function addItem(title: string): Item {
  seq += 1;
  const item = makeItem({ id: `it-inline-${seq}`, title });
  store.items[item.id] = item;
  return item;
}

/** Titelfelder für dasselbe Element, je eines pro Eintrag in seiner Szene (eine Wurzel: Weglassen baut ab). */
function Fields({ item, fields }: { item: Item; fields: { key: string; scene: ViewKey | null }[] }) {
  return (
    <>
      {fields.map((f) => (
        <ViewKeyContext.Provider key={f.key} value={f.scene}>
          <InlineTitle item={item} theme={theme} lineHeight={20} onDone={() => useTitleEdit.getState().stop()} />
        </ViewKeyContext.Provider>
      ))}
    </>
  );
}

/** Aufgeschobenen Abbau (setTimeout 0) laufen lassen. */
async function flushTeardown(): Promise<void> {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  store.applyAction.mockClear();
  useTitleEdit.setState({ editingId: undefined, freshId: undefined, writingId: undefined, panelId: undefined, scene: undefined });
  useItemDeleteAsk.setState({ ask: undefined });
  resetTitleSessionForTests();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('InlineTitle: Szene der Bearbeitung', () => {
  it('das erste Feld hält seine Szene fest; ein Feld im anderen Reiter zeigt nur den Titel (lazy montiertes Board)', async () => {
    const item = addItem(FRESH);
    useTitleEdit.getState().start(item.id, true);
    await render(<Fields item={item} fields={[{ key: 'cal', scene: 'calendar' }]} />);
    expect(useTitleEdit.getState().scene).toBe('calendar');
    expect(screen.getAllByLabelText(LABEL)).toHaveLength(1);
    // Reiterwechsel ohne Blur: das Kalender-Feld baut ab, im selben Commit montiert das Board erstmals
    await screen.rerender(<Fields item={item} fields={[{ key: 'board', scene: 'board' }]} />);
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    expect(screen.getByText(FRESH)).toBeOnTheScreen();
    // der Abbau des Kalender-Felds (Eigentümer) beendet die Bearbeitung; the unchanged new item stays (r12s/p10), nothing is written
    await flushTeardown();
    expect(store.applyAction).not.toHaveBeenCalled();
    expect(store.items[item.id].title).toBe(FRESH);
    expect(useTitleEdit.getState().editingId).toBeUndefined();
  });

  it('Szene schon festgehalten: das Feld in einer anderen Szene öffnet nicht und setzt keine eigene', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    useTitleEdit.getState().claimScene(item.id, 'board');
    await render(<Fields item={item} fields={[{ key: 'cal', scene: 'calendar' }]} />);
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    expect(screen.getByText('Konzert')).toBeOnTheScreen();
    expect(useTitleEdit.getState().scene).toBe('board');
  });
});

describe('InlineTitle: Abbau ohne Blur', () => {
  it('als Eigentümer: getippten Titel speichern und die Bearbeitung beenden', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Konzert Wien');
    await screen.rerender(<Fields item={item} fields={[]} />);
    await flushTeardown();
    expect(store.applyAction).toHaveBeenCalledWith('Titel geändert', [{ itemId: item.id, before: { title: 'Konzert' }, after: { title: 'Konzert Wien' } }]);
    expect(useTitleEdit.getState().editingId).toBeUndefined();
  });

  // R14-FO-G4 (r14-fo, AS-47): the window turned to the phone's operation while the title was typed – the edit went to the item's
  // page (handTitleToPage) and the card's field, leaving with the wide form, saves without a toast; the page's title goes on
  it('nach der Übergabe an die Seite (Formatwechsel): gespeichert ohne Toast, die Bearbeitung steht im Titel der Seite', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Konzert Wien');
    await act(async () => handTitleToPage(item.id));
    await screen.rerender(<Fields item={item} fields={[]} />);
    await flushTeardown();
    expect(store.applyAction).toHaveBeenCalledWith('Titel geändert', [{ itemId: item.id, before: { title: 'Konzert' }, after: { title: 'Konzert Wien' } }], false);
    expect(useTitleEdit.getState().panelId).toBe(item.id);
    expect(useTitleEdit.getState().editingId).toBeUndefined();
  });

  it('a new, unchanged item stays as it is when its field goes (r12s/p10, N044 – before, D6, it was discarded)', async () => {
    const item = addItem(FRESH);
    useTitleEdit.getState().start(item.id, true);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    await fireEvent(screen.getByLabelText(LABEL), 'focus');
    await screen.rerender(<Fields item={item} fields={[]} />);
    await flushTeardown();
    expect(store.applyAction).not.toHaveBeenCalled();
    expect(store.items[item.id].title).toBe(FRESH);
    expect(useTitleEdit.getState().editingId).toBeUndefined();
  });

  // r14-gl4 (G-E9, N372): a second field taking over is a move of the caret – the first field's input goes with the title
  // session into the second (before: saved at the first field's teardown, one undo entry of its own); Enter there saves it once
  it('ein zweites Feld hat übernommen: die Eingabe des ersten steht im zweiten, Enter dort speichert sie einmal', async () => {
    const item = addItem(FRESH);
    useTitleEdit.getState().start(item.id, true);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const inputA = screen.getByLabelText(LABEL);
    await fireEvent(inputA, 'focus');
    await fireEvent.changeText(inputA, 'Lazy1');
    // zweites Feld für dasselbe Element in derselben Szene (Neumontage): holt sich per Fokus die Bearbeitung
    const both = [
      { key: 'a', scene: 'board' as const },
      { key: 'b', scene: 'board' as const },
    ];
    await screen.rerender(<Fields item={item} fields={both} />);
    const inputB = screen.getAllByLabelText(LABEL)[1];
    await fireEvent(inputB, 'focus');

    await screen.rerender(<Fields item={item} fields={[{ key: 'b', scene: 'board' }]} />);
    await flushTeardown();
    // the move saved nothing (one session, one undo entry); „Lazy1“ stands in the second field
    expect(store.applyAction).not.toHaveBeenCalled();
    expect(screen.getByLabelText(LABEL).props.value).toBe('Lazy1');
    // die Bearbeitung gehört dem zweiten Feld: sie läuft weiter
    expect(useTitleEdit.getState().editingId).toBe(item.id);

    // vorher: Enter im zweiten (unveränderten, frisch geöffneten) Feld verwarf das Element samt Titel
    await fireEvent(screen.getByLabelText(LABEL), 'submitEditing');
    expect(store.applyAction).toHaveBeenCalledTimes(1);
    expect(store.applyAction).toHaveBeenCalledWith('Titel geändert', [{ itemId: item.id, before: { title: FRESH }, after: { title: 'Lazy1' } }]);
    expect(store.items[item.id].title).toBe('Lazy1');
    expect(useTitleEdit.getState().editingId).toBeUndefined();
  });
});

describe('InlineTitle: one tap edits (r12s/p10)', () => {
  it('mirrors every keystroke for the details and ends the mirror with the field', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Konzert W');
    expect(useTitleDraft.getState()).toMatchObject({ id: item.id, text: 'Konzert W' });
    await fireEvent.changeText(input, 'Konzert Wien');
    expect(useTitleDraft.getState().text).toBe('Konzert Wien');
    await fireEvent(input, 'submitEditing');
    expect(useTitleDraft.getState()).toMatchObject({ id: undefined, text: '' });
    expect(store.items[item.id].title).toBe('Konzert Wien');
  });

  it('Esc writes nothing, ends the edit and the mirror', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Konz');
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Escape' }, stopPropagation: () => undefined });
    expect(store.applyAction).not.toHaveBeenCalled();
    expect(useTitleEdit.getState().editingId).toBeUndefined();
    expect(useTitleDraft.getState().id).toBeUndefined();
  });

  it('an ending field leaves the edit a tap has started in another card running', async () => {
    const a = addItem('Konzert');
    const b = addItem('Radtour');
    useTitleEdit.getState().start(a.id);
    await render(<Fields item={a} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    // the tap on the other card starts its edit before this field reports its end (in one batch: no render in between)
    await act(async () => {
      useTitleEdit.getState().start(b.id);
      fireEvent(input, 'submitEditing');
    });
    expect(useTitleEdit.getState().editingId).toBe(b.id);
  });

  // r13-u4 (U-E8): selected until the user writes. N421 (Robin, iPad: the keyboard's delete key in the open title asked for the
  // element's deletion – „Das ist Bullshit“): the Rücktaste is the text's in the open title – it deletes a letter and writes
  it('selected: the Rücktaste deletes a letter and the title writes – no question (N421); typing writes too', async () => {
    const item = addItem('Konzert');
    useTitleEdit.getState().start(item.id);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    expect(useTitleEdit.getState().writingId).toBeUndefined();
    // onKeyPress comes before onChangeText (React Native): the key writes, the change it brings stays
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Backspace' } });
    expect(useItemDeleteAsk.getState().ask).toBeUndefined();
    expect(useTitleEdit.getState().writingId).toBe(item.id);
    await fireEvent.changeText(input, 'Konzer');
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    expect(screen.getByLabelText(LABEL).props.value).toBe('Konzer');
    // down to the empty title and once more: never a question
    for (const next of ['Konze', 'Konz', 'Kon', 'Ko', 'K', '']) {
      await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Backspace' } });
      await fireEvent.changeText(input, next);
    }
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Backspace' } });
    expect(useItemDeleteAsk.getState().ask).toBeUndefined();
    expect(screen.getByLabelText(LABEL).props.value).toBe('');
    // a character typed: writing goes on
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'x' } });
    await fireEvent.changeText(input, 'x');
    expect(useTitleEdit.getState().writingId).toBe(item.id);
    expect(screen.getByLabelText(LABEL).props.value).toBe('x');
  });

  // R13-U4-B3: natively the question stands at the card or block – the host measures its window rectangle (TitleZoneTarget.anchor).
  // N421: only Entf asks from the open title (V331); the Rücktaste deletes a letter there
  it('natively the Entf question is anchored at the host’s rectangle', async () => {
    const item = addItem('Zahnarzt');
    useTitleEdit.getState().start(item.id);
    const zone: TitleZoneTarget = {
      shared: { value: null } as unknown as TitleZoneTarget['shared'],
      native: () => ({ left: 11, top: 6, width: 160, height: 20 }),
      anchor: (done) => done({ x: 40, y: 300, width: 218, height: 52 }),
    };
    await render(
      <ViewKeyContext.Provider value="board">
        <InlineTitle item={item} theme={theme} lineHeight={20} onDone={() => useTitleEdit.getState().stop()} zone={zone} />
      </ViewKeyContext.Provider>,
    );
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent(input, 'keyPress', { nativeEvent: { key: 'Delete' } });
    expect(useItemDeleteAsk.getState().ask).toMatchObject({ itemId: item.id, byKey: true, anchor: { x: 40, y: 300, width: 218, height: 52 } });
  });

  // R13-U4-B1: the calendar's lift saves the typed title at once and keeps the field open; its end then writes nothing twice
  it('commitInlineTitle saves what was typed (one undo step) and the field stays; ending it afterwards writes nothing more', async () => {
    const item = addItem(FRESH);
    useTitleEdit.getState().start(item.id, true);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'calendar' }]} />);
    const input = screen.getByLabelText(LABEL);
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'Zahnarzt');
    commitInlineTitle(item.id);
    expect(store.applyAction).toHaveBeenCalledTimes(1);
    expect(store.items[item.id].title).toBe('Zahnarzt');
    expect(screen.getByLabelText(LABEL)).toBeTruthy();
    expect(useTitleEdit.getState().editingId).toBe(item.id);
    // a second commit with nothing new typed: nothing
    commitInlineTitle(item.id);
    expect(store.applyAction).toHaveBeenCalledTimes(1);
    // the drop ends the edit: the field goes and saves – nothing new
    await act(async () => {
      useTitleEdit.getState().stopIf(item.id);
    });
    await flushTeardown();
    expect(store.applyAction).toHaveBeenCalledTimes(1);
    expect(store.items[item.id].title).toBe('Zahnarzt');
  });

  it('a new item (fresh) and a double tap write from the start; a plain start is only selected', () => {
    const a = addItem('A');
    useTitleEdit.getState().start(a.id, true);
    expect(useTitleEdit.getState().writingId).toBe(a.id);
    useTitleEdit.getState().start(a.id);
    expect(useTitleEdit.getState().writingId).toBeUndefined();
    useTitleEdit.getState().start(a.id, false, true);
    expect(useTitleEdit.getState().writingId).toBe(a.id);
    useTitleEdit.getState().stop();
    expect(useTitleEdit.getState().writingId).toBeUndefined();
    // write() only for the item being edited
    useTitleEdit.getState().start(a.id);
    useTitleEdit.getState().write('other');
    expect(useTitleEdit.getState().writingId).toBeUndefined();
  });

  it('a selection asked for before the mount is the field’s first selection (natively the selection prop)', async () => {
    const item = addItem('Fotos sortieren');
    useTitleEdit.getState().start(item.id);
    selectInlineTitle(item.id, 6, 15);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    expect(screen.getByLabelText(LABEL).props.selection).toEqual({ start: 6, end: 15 });
    expect(screen.getByLabelText(LABEL).props.selectTextOnFocus).toBe(false);
  });

  // r14-gf5 (requirement 4, N215-4
  //): natively a new item's title is focused (the keyboard comes) and marks itself whole on the focus – UIKit's selectAll
  // (selectTextOnFocus, the pattern of CanvasEdgeChoice); a selection set before the focus was lost and the first letter appended
  it('natively a new item’s title takes the focus and marks itself whole on it; the first letter uses that up; an old title does not mark', async () => {
    const item = addItem('Neue Aufgabe');
    useTitleEdit.getState().start(item.id, true);
    await render(<Fields item={item} fields={[{ key: 'a', scene: 'board' }]} />);
    const field = screen.getByLabelText(LABEL);
    expect(field.props.selectTextOnFocus).toBe(true);
    // no controlled selection before the focus any more
    expect(field.props.selection).toBeUndefined();
    await fireEvent.changeText(field, 'K');
    expect(screen.getByLabelText(LABEL).props.selectTextOnFocus).toBe(false);
    const old = addItem('Fotos sortieren');
    useTitleEdit.getState().start(old.id);
    await render(<Fields item={old} fields={[{ key: 'b', scene: 'board' }]} />);
    expect(screen.getByLabelText(LABEL).props.selectTextOnFocus).toBe(false);
  });
});
