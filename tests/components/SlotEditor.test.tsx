// The kinds of compartments in the editor (r13-u7, U7 requirement 1, 2, 4; r13-u8 requirement 1; r13-g2 G2-E1 to G2-E4; r13-g3
// G3-E2, G3-E3): headed „Fächer“, cards in the order Eigene, Projekt, Wochentage; nothing chosen for a column without compartments. Since r13-g2 what the editor
// shows is stored: a choice for a column without compartments lays out the start of the kind at once (one store action) –
// „Projekt“ Plan · Do · Done, „Wochentage“ Mo–Fr, „Eigene“ one compartment „Neues Fach“ that binds no day; a project's stages are
// renamed, added before the last (2 to 6) and removed; „Wochentage“ has Mo–So as switches in fixed order. Changing the kind of a
// column with compartments asks („Zu „…“ wechseln?“), marks the card asked about and names what happens with compartments and cards;
// „Wochentage“ without a day that comes along begin with Mo–Fr. Removing the last compartment leaves the column without kind.
// The mocked store writes the column as the app does (storedSlotMode); `again()` renders the editor with the stored state.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { daySlot, plainSlot, type SlotModeView, storedSlotMode } from '@/core/domain/slots';
import type { Column, ColumnSlot, Item } from '@/core/domain/types';
import { LAST_STAGE_HINT, NEW_SLOT_LABEL, NEW_STAGE_LABEL, NO_SLOTS_HINT, SLOT_KIND_CARDS, SlotEditor, STAGES_READY, TODAY_KIND_HINT, TODAY_KIND_MORE } from '@/ui/common/SlotEditor';

import { makeItem, makeTheme } from './helpers';

const theme = makeTheme('lite');

/** The column as the store keeps it after setColumnSlots (no compartments = neither field). */
function storedAs(c: Column, slots: ColumnSlot[], mode?: string): Column {
  const { slots: _s, slotMode: _m, ...rest } = c;
  const slotMode = storedSlotMode(mode as SlotModeView | undefined, slots);
  return { ...rest, ...(slots.length > 0 ? { slots } : {}), ...(slotMode ? { slotMode } : {}) };
}

const mockStore = {
  state: {
    settings: { density: 'comfortable', theme: 'lite', hiddenColumnIds: [] as string[] },
    columns: [] as Column[],
    items: {} as Record<string, Item>,
    // r13-g22: the store's day („Heute“ counts with it)
    today: undefined as string | undefined,
    setColumnSlots: jest.fn(async (id: string, slots: ColumnSlot[], _label?: string, mode?: string) => {
      mockStore.state.columns = mockStore.state.columns.map((c) => (c.id === id ? storedAs(c, slots, mode) : c));
      return true;
    }),
    showToast: jest.fn((_t: string, _u?: boolean) => {}),
  },
};

// distinct ids (the app's come from expo-crypto, which the test environment does not provide)
let mockIds = 0;
jest.mock('@/platform/ids', () => ({ newId: () => `id-${++mockIds}` }));

jest.mock('@/ui/state/appStore', () => {
  const useAppStore = (sel: (s: unknown) => unknown) => sel(mockStore.state);
  useAppStore.getState = () => mockStore.state;
  return { useAppStore };
});

const noEscape = () => {};
const column = (over: Partial<Column> = {}): Column => ({ id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1, ...over });
const editor = () => <SlotEditor columnId="c1" theme={theme} useEscape={noEscape} />;

async function show(col: Column) {
  mockStore.state.columns = [col];
  await render(editor());
}
/** The editor again with what the store holds now (the mocked store does not notify). */
const again = () => screen.rerender(editor());
const checked = () => screen.getAllByRole('radio').map((r) => (r.props.accessibilityState?.checked ? r.props.accessibilityLabel : '-'));
const call = (n = 0) => mockStore.state.setColumnSlots.mock.calls[n];
const WED = '2026-10-28';
const THU = '2026-10-29';

describe('SlotEditor: kinds of compartments („Fächer“)', () => {
  beforeEach(() => {
    mockStore.state.items = {};
    mockStore.state.setColumnSlots.mockClear();
  });

  it('G3-E3: cards in the order Eigene, Projekt, Wochentage, Heute under the heading „Fächer“; nothing chosen for a fresh column, the hint says what to do', async () => {
    // r13-g22 (G22-E1): the card „Heute“ is shown at the end (hidden from r13-g17 until G22) – four radios
    expect(SLOT_KIND_CARDS.map((k) => k.title)).toEqual(['Eigene', 'Projekt', 'Wochentage', 'Heute']);
    expect(SLOT_KIND_CARDS.filter((k) => !k.ready).map((k) => k.mode)).toEqual([]);
    expect(STAGES_READY).toBe(true);
    // r14-bg (E31, N237; L-78: before „Kasterl“): the kinds' sentences and the hint of a fresh column name the item
    expect(SLOT_KIND_CARDS.find((k) => k.mode === 'stages')?.more).toBe('Der Pfeil am Element schiebt es eine Stufe weiter, in der letzten ist es erledigt.');
    expect(SLOT_KIND_CARDS.find((k) => k.mode === 'weekdays')?.more).toBe('Ein Element im Fach eines Tages bekommt das Datum dieses Tages.');
    expect(NO_SLOTS_HINT).toBe('Noch keine Fächer. Wähle, wie diese Spalte ihre Elemente ordnet.');
    await show(column());
    expect(screen.getByText('FÄCHER')).toBeOnTheScreen();
    expect(screen.queryByText(/FÄCHER-ARTEN/)).toBeNull();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Eigene', 'Projekt', 'Wochentage', 'Heute']);
    expect(radios[3].props.accessibilityHint).toBe(TODAY_KIND_HINT);
    for (const r of radios) expect(r.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText(NO_SLOTS_HINT)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Montag' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fach anlegen' })).toBeNull();
  });

  it('G2-E1: „Wochentage“ on a fresh column lays out Mo–Fr at once (one store action); the switches show them', async () => {
    const user = userEvent.setup();
    await show(column());
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    const [id, slots, label, mode] = call();
    expect(id).toBe('c1');
    expect(slots.map((s) => [s.label, s.weekday])).toEqual([
      ['Mo', 1],
      ['Di', 2],
      ['Mi', 3],
      ['Do', 4],
      ['Fr', 5],
    ]);
    expect(label).toBe('Fächer: Wochentage');
    expect(mode).toBe('weekdays');
    await again();
    expect(checked()).toEqual(['-', '-', 'Wochentage', '-']);
    const days = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'].map((d) => screen.getByRole('button', { name: d }).props.accessibilityState?.selected === true);
    expect(days).toEqual([true, true, true, true, true, false, false]);
    expect(screen.queryByText(NO_SLOTS_HINT)).toBeNull();
    // a day switch adds its compartment, the kind stays
    await user.press(screen.getByRole('button', { name: 'Samstag' }));
    expect(call(1)[1].map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']);
    expect(call(1)[2]).toBe('Fach „Sa“ angelegt');
    expect(call(1)[3]).toBe('weekdays');
  });

  it('a „Wochentage“ column shows its days switched on and no name fields', async () => {
    await show(column({ slots: [daySlot('mo', 1), daySlot('fr', 5)], slotMode: 'weekdays' }));
    expect(screen.getByRole('radio', { name: 'Wochentage' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('button', { name: 'Montag' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('G2-E1: „Eigene“ on a fresh column lays out one compartment „Neues Fach“ that binds no day; „+ Fach“ adds the next', async () => {
    const user = userEvent.setup();
    await show(column());
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    const [, slots, label, mode] = call();
    expect(slots).toEqual([expect.objectContaining({ label: NEW_SLOT_LABEL })]);
    expect('weekday' in slots[0]).toBe(false);
    expect(label).toBe('Fächer: Eigene');
    expect(mode).toBe('free');
    await again();
    expect(checked()).toEqual(['Eigene', '-', '-', '-']);
    expect(screen.getByLabelText(`Name des Fachs „${NEW_SLOT_LABEL}“`)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Fach anlegen' }));
    expect(call(1)[1].map((s) => s.label)).toEqual([NEW_SLOT_LABEL, NEW_SLOT_LABEL]);
    expect(call(1)[3]).toBe('free');
    // Sammelrunde 1.1-M (R14-KG2-B4, ME17): natively too the plus is the app's sign before „Fach“, never a typed „+“; the word and
    // the spoken name stay
    expect(screen.getAllByText('Fach').length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/^\+ ?\S/)).toHaveLength(0);
  });

  it('„Projekt“ on a fresh column lays out „Plan · Do · Done“ at once (one store action)', async () => {
    const user = userEvent.setup();
    await show(column());
    await user.press(screen.getByRole('radio', { name: 'Projekt' }));
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    const [, slots, label, mode] = call();
    expect(slots.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    expect(label).toBe('Fächer: Projekt');
    expect(mode).toBe('stages');
  });

  it('a project: stages renamed in place, „+ Stufe“ before the last, the last fixed and „erledigt“, at least two', async () => {
    const user = userEvent.setup();
    const stages = [plainSlot('s1', 'Plan'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')];
    await show(column({ slots: stages, slotMode: 'stages' }));
    expect(screen.getByRole('radio', { name: 'Projekt' }).props.accessibilityState).toMatchObject({ checked: true });
    for (const name of ['Plan', 'Do', 'Done']) expect(screen.getByLabelText(`Name der Stufe „${name}“`)).toBeOnTheScreen();
    expect(screen.getByText(LAST_STAGE_HINT)).toBeOnTheScreen();
    // r14-bg (E31, N237; L-78: before „Der Pfeil am Kasterl“): the hint under the stages names the item
    expect(screen.getByText('Neues landet in „Plan“. Der Pfeil am Element schiebt eine Stufe weiter, in „Done“ ist es erledigt.')).toBeOnTheScreen();
    // the last stage: neither moved nor removed; the one before it not moved down past it
    expect(screen.getByRole('button', { name: 'Stufe „Done“ entfernen' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Stufe „Done“ nach oben' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Stufe „Do“ nach unten' }).props.accessibilityState).toMatchObject({ disabled: true });
    await user.press(screen.getByRole('button', { name: 'Stufe anlegen' }));
    const [, added, addLabel, addMode] = call();
    expect(added.map((s) => s.label)).toEqual(['Plan', 'Do', NEW_STAGE_LABEL, 'Done']);
    expect(addLabel).toBe('Stufe angelegt');
    expect(addMode).toBe('stages');
    // removing an empty stage at once (the editor shows the new stage already: its focus rendered the stored list)
    await user.press(screen.getByRole('button', { name: 'Stufe „Do“ entfernen' }));
    expect(call(1)[1].map((s) => s.label)).toEqual(['Plan', NEW_STAGE_LABEL, 'Done']);
  });

  it('a project with two stages removes none; a stage with cards asks first', async () => {
    const user = userEvent.setup();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', slotId: 's2' }) };
    await show(column({ slots: [plainSlot('s1', 'Plan'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')], slotMode: 'stages' }));
    await user.press(screen.getByRole('button', { name: 'Stufe „Do“ entfernen' }));
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
    expect(screen.getByText('Stufe „Do“ entfernen? 1 Element kommt nach „Plan“.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Entfernen' }));
    expect(call()[2]).toBe('Stufe „Do“ entfernt');
  });

  it('a project of two stages cannot lose one', async () => {
    await show(column({ slots: [plainSlot('s1', 'Offen'), plainSlot('s2', 'Fertig')], slotMode: 'stages' }));
    expect(screen.getByRole('button', { name: 'Stufe „Offen“ entfernen' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('to a project from compartments: asks („Zu „Projekt“ wechseln?“), marks the card asked about, names the stages and where the cards go', async () => {
    const user = userEvent.setup();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', slotId: 'hoch' }), b: makeItem({ id: 'b', columnId: 'c1', doneAt: 5 }) };
    await show(column({ slots: [plainSlot('hoch', 'Hoch')] }));
    await user.press(screen.getByRole('radio', { name: 'Projekt' }));
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
    expect(screen.getByText('Zu „Projekt“ wechseln? Das Fach „Hoch“ geht, neu sind die Stufen Plan · Do · Done. 1 Element kommt nach „Plan“. 1 erledigtes kommt nach „Done“. Datum und Zeit bleiben.')).toBeOnTheScreen();
    // G2-E2: the stored kind stays chosen, the card asked about wears a dashed accent frame
    expect(checked()).toEqual(['Eigene', '-', '-', '-']);
    const projekt = StyleSheet.flatten(screen.getByRole('radio', { name: 'Projekt' }).props.style);
    expect(projekt).toMatchObject({ borderStyle: 'dashed', borderColor: theme.c.accent });
    expect(StyleSheet.flatten(screen.getByRole('radio', { name: 'Wochentage' }).props.style)).toMatchObject({ borderStyle: 'solid' });
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    const [, slots, label, mode] = call();
    expect(slots.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    expect(label).toBe('Fächer: Projekt');
    expect(mode).toBe('stages');
  });

  it('„Abbrechen“ closes the question and the mark; nothing is stored', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [plainSlot('hoch', 'Hoch')] }));
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(StyleSheet.flatten(screen.getByRole('radio', { name: 'Wochentage' }).props.style)).toMatchObject({ borderStyle: 'dashed' });
    await user.press(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByText(/^Zu „Wochentage“ wechseln\?/)).toBeNull();
    expect(StyleSheet.flatten(screen.getByRole('radio', { name: 'Wochentage' }).props.style)).toMatchObject({ borderStyle: 'solid' });
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
  });

  it('a compartment that names a day stays as that day; the others go (G2-E4 wording)', async () => {
    const user = userEvent.setup();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', slotId: 'hoch' }) };
    await show(column({ slots: [plainSlot('hoch', 'Hoch'), plainSlot('mo', 'Mo')] }));
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
    expect(screen.getByText('Zu „Wochentage“ wechseln? Das Fach „Hoch“ geht, „Mo“ hängt dann an seinem Tag. 1 Element kommt nach „Allgemein“. Datum und Zeit bleiben.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    const [, slots, label, mode] = call();
    expect(slots).toEqual([daySlot('mo', 1)]);
    expect(label).toBe('Fächer: Wochentage');
    expect(mode).toBe('weekdays');
  });

  it('G2-E2: „Eigene“ without a day name → „Wochentage“ begin with Mo–Fr, and the question says so', async () => {
    const user = userEvent.setup();
    mockStore.state.items = {
      a: makeItem({ id: 'a', columnId: 'c1', slotId: 'uni' }), // in „Uni“, undated → „Allgemein“
      b: makeItem({ id: 'b', columnId: 'c1', slotId: 'arbeit', date: WED, start: '09:00' }), // in „Arbeit“ on Wednesday → „Mi“
      c: makeItem({ id: 'c', columnId: 'c1', date: THU }), // in „Allgemein“ on Thursday → „Do“
    };
    await show(column({ slots: [plainSlot('uni', 'Uni'), plainSlot('arbeit', 'Arbeit')] }));
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(screen.getByText('Zu „Wochentage“ wechseln? Die Fächer „Uni“ und „Arbeit“ gehen, neu sind Mo bis Fr. 1 Element kommt nach „Allgemein“, 2 in das Fach ihres Tages. Datum und Zeit bleiben.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    const [, slots, , mode] = call();
    expect(slots.map((s) => [s.label, s.weekday])).toEqual([
      ['Mo', 1],
      ['Di', 2],
      ['Mi', 3],
      ['Do', 4],
      ['Fr', 5],
    ]);
    expect(mode).toBe('weekdays');
    await again();
    expect(checked()).toEqual(['-', '-', 'Wochentage', '-']);
  });

  // r13-g10 (R13-G2-B2): the first stage renamed – the project is the user's work, so the change asks (untouched it would not)
  it('a project → „Wochentage“ begin with Mo–Fr; a project → „Eigene“ keeps the stages as compartments', async () => {
    const user = userEvent.setup();
    const project = column({ slots: [plainSlot('s1', 'Idee'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')], slotMode: 'stages' });
    await show(project);
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    // no cards: nothing said about them
    expect(screen.getByText('Zu „Wochentage“ wechseln? Die Stufen „Idee“, „Do“ und „Done“ gehen, neu sind Mo bis Fr.')).toBeOnTheScreen();
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(screen.getByText('Zu „Eigene“ wechseln? Die Stufen werden Fächer mit denselben Namen.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    expect(call()[1]).toEqual([plainSlot('s1', 'Idee'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')]);
    expect(call()[3]).toBe('free');
  });

  it('R13-G2-B2: the untouched start of a kind without cards changes at once to the next kind’s start (one store action, no question)', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [plainSlot('s1', 'Plan'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')], slotMode: 'stages' }));
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(screen.queryByText(/^Zu „Wochentage“ wechseln\?/)).toBeNull();
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    const [, slots, label, mode] = call();
    expect(slots.map((s) => [s.label, s.weekday])).toEqual([
      ['Mo', 1],
      ['Di', 2],
      ['Mi', 3],
      ['Do', 4],
      ['Fr', 5],
    ]);
    expect(label).toBe('Fächer: Wochentage');
    expect(mode).toBe('weekdays');
    // a card in the column: the same start asks
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1' }) };
    mockStore.state.setColumnSlots.mockClear();
    mockStore.state.columns = [column({ slots: [plainSlot('s1', 'Plan'), plainSlot('s2', 'Do'), plainSlot('s3', 'Done')], slotMode: 'stages' })];
    await again();
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(screen.getByText(/^Zu „Eigene“ wechseln\?/)).toBeOnTheScreen();
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
  });

  it('„Wochentage“ → „Eigene“: the names stay, no day; every card stays where it is', async () => {
    const user = userEvent.setup();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', date: WED }), b: makeItem({ id: 'b', columnId: 'c1' }) };
    await show(column({ slots: [daySlot('mo', 1), daySlot('mi', 3)], slotMode: 'weekdays' }));
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(screen.getByText('Zu „Eigene“ wechseln? Die Fächer behalten ihre Namen und hängen an keinem Tag mehr. Alle Elemente bleiben, wo sie sind. Datum und Zeit bleiben.')).toBeOnTheScreen();
  });

  it('G2-E3: the last compartment – empty goes at once, the column has no kind; with cards it asks as „Alle entfernen“', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [plainSlot('uni', 'Uni')] }));
    await user.press(screen.getByRole('button', { name: 'Fach „Uni“ entfernen' }));
    expect(call()[1]).toEqual([]);
    expect(call()[2]).toBe('Fach „Uni“ entfernt');
    await again();
    expect(checked()).toEqual(['-', '-', '-', '-']);
    expect(screen.getByText(NO_SLOTS_HINT)).toBeOnTheScreen();
    expect(mockStore.state.columns[0]).not.toHaveProperty('slots');
    expect(mockStore.state.columns[0]).not.toHaveProperty('slotMode');

    mockStore.state.setColumnSlots.mockClear();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', slotId: 'uni' }) };
    mockStore.state.columns = [column({ slots: [plainSlot('uni', 'Uni')] })];
    await again();
    await user.press(screen.getByRole('button', { name: 'Fach „Uni“ entfernen' }));
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
    expect(screen.getByText('Das Fach „Uni“ entfernen? 1 Element kommt nach „Allgemein“, Datum und Zeit bleiben.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Entfernen' }));
    expect(call()[1]).toEqual([]);
    expect(call()[2]).toBe('Fach „Uni“ entfernt · 1 Element in „Allgemein“');
  });

  it('G2-E5: the template that is set shows pressed; the chosen card answers an open change with „keep it“', async () => {
    const user = userEvent.setup();
    // a card in the column: the change of the untouched Mo–Fr asks (R13-G2-B2)
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1' }) };
    await show(column({ slots: [1, 2, 3, 4, 5].map((wd) => daySlot(`d${wd}`, wd as 1 | 2 | 3 | 4 | 5)), slotMode: 'weekdays' }));
    expect(screen.getByRole('button', { name: 'Vorlage Mo–Fr' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('button', { name: 'Vorlage Mo–So' }).props.accessibilityState).toMatchObject({ selected: false });
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(screen.getByText(/^Zu „Eigene“ wechseln\?/)).toBeOnTheScreen();
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(screen.queryByText(/^Zu „Eigene“ wechseln\?/)).toBeNull();
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
  });

  it('G2-E3: the last day switched off – no compartments, no kind, no switch chosen', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [daySlot('mi', 3)], slotMode: 'weekdays' }));
    await user.press(screen.getByRole('button', { name: 'Mittwoch' }));
    expect(call()[1]).toEqual([]);
    await again();
    expect(checked()).toEqual(['-', '-', '-', '-']);
    expect(screen.queryByRole('button', { name: 'Mittwoch' })).toBeNull();
    expect(screen.getByText(NO_SLOTS_HINT)).toBeOnTheScreen();
  });
});

// r13-g22 (G22-E1; Robin V390 „sonder fächer typ: heute“): the card „Heute“ at the end; on a fresh column its one compartment at
// once, from another kind a question that names what happens, and back. The store's day (`today`) counts the cards in „Heute“.
describe('SlotEditor: the kind „Heute“ (r13-g22)', () => {
  beforeEach(() => {
    mockStore.state.items = {};
    mockStore.state.today = WED;
    mockStore.state.setColumnSlots.mockClear();
  });

  it('on a fresh column: one compartment „Heute“ without a day at once (one store action); chosen, it says what it does', async () => {
    const user = userEvent.setup();
    await show(column());
    await user.press(screen.getByRole('radio', { name: 'Heute' }));
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    const [id, slots, label, mode] = call();
    expect(id).toBe('c1');
    expect(slots).toEqual([expect.objectContaining({ label: 'Heute' })]);
    expect('weekday' in slots[0]).toBe(false);
    expect(label).toBe('Fächer: Heute');
    expect(mode).toBe('today');
    await again();
    expect(checked()).toEqual(['-', '-', '-', 'Heute']);
    expect(screen.getByText(TODAY_KIND_MORE)).toBeOnTheScreen();
    // nothing to name or add (no field, no „+ Fach“); in the settings „Alle entfernen“ stays
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fach anlegen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Alle Fächer entfernen' })).toBeOnTheScreen();
  });

  it('„Eigene“ → „Heute“ asks with the words of G22-E1; „Wechseln“ stores the one compartment with the kind', async () => {
    const user = userEvent.setup();
    mockStore.state.items = { a: makeItem({ id: 'a', columnId: 'c1', week: '2026-W44', slotId: 'uni' }), b: makeItem({ id: 'b', columnId: 'c1', week: '2026-W44', date: WED }) };
    await show(column({ slots: [plainSlot('uni', 'Uni'), plainSlot('arbeit', 'Arbeit')] }));
    await user.press(screen.getByRole('radio', { name: 'Heute' }));
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Zu „Heute“ wechseln? Die Fächer „Uni“ und „Arbeit“ gehen, neu ist das Fach „Heute“ in der aktuellen Woche. Was das heutige Datum trägt oder seit einem früheren Tag dieser Woche offen ist, steht dort. Datum und Zeit bleiben.',
      ),
    ).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    const [, slots, label, mode] = call();
    expect(slots).toEqual([expect.objectContaining({ label: 'Heute' })]);
    expect(label).toBe('Fächer: Heute');
    expect(mode).toBe('today');
  });

  it('„Heute“ → „Eigene“: its compartment goes, „Neues Fach“ comes, what stood in „Heute“ (by today’s date) comes to „Allgemein“', async () => {
    const user = userEvent.setup();
    // Wednesday in „Heute“, Thursday and an undated card in „Allgemein“ already
    mockStore.state.items = {
      a: makeItem({ id: 'a', columnId: 'c1', week: '2026-W44', date: WED }),
      b: makeItem({ id: 'b', columnId: 'c1', week: '2026-W44', date: THU }),
      c: makeItem({ id: 'c', columnId: 'c1', week: '2026-W44' }),
    };
    await show(column({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' }));
    expect(checked()).toEqual(['-', '-', '-', 'Heute']);
    await user.press(screen.getByRole('radio', { name: 'Eigene' }));
    expect(screen.getByText('Zu „Eigene“ wechseln? Das Fach „Heute“ geht, neu ist das Fach „Neues Fach“. 1 Element kommt nach „Allgemein“. Datum und Zeit bleiben.')).toBeOnTheScreen();
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(screen.getByText('Zu „Wochentage“ wechseln? Das Fach „Heute“ geht, neu sind Mo bis Fr. 2 Elemente kommen in das Fach ihres Tages. Datum und Zeit bleiben.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Wechseln' }));
    expect(call()[1].map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect(call()[3]).toBe('weekdays');
  });

  it('R13-G22-B1: „Heute“ chosen and the pictures open – its sentence stands once (beside the picture), closed again once (under the cards)', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' }));
    expect(screen.getAllByText(TODAY_KIND_MORE)).toHaveLength(1);
    await user.press(screen.getByRole('button', { name: 'Wie funktionieren Fächer?' }));
    expect(screen.getByRole('button', { name: 'Bilder ausblenden' })).toBeOnTheScreen();
    expect(screen.getAllByText(TODAY_KIND_MORE)).toHaveLength(1);
    await user.press(screen.getByRole('button', { name: 'Bilder ausblenden' }));
    expect(screen.getAllByText(TODAY_KIND_MORE)).toHaveLength(1);
  });

  it('a „Heute“ column without cards is its untouched start: another kind at once, no question', async () => {
    const user = userEvent.setup();
    await show(column({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' }));
    await user.press(screen.getByRole('radio', { name: 'Projekt' }));
    expect(screen.queryByText(/wechseln\?/)).toBeNull();
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    expect(call()[1].map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    expect(call()[3]).toBe('stages');
  });
});
