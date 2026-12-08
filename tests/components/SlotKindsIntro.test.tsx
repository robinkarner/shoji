// The introduction „Möchtest du sehen, wie Fächer funktionieren?“ in the compartments editor (r13-u10, U10 requirements 1–4; Robin
// N061 V355; worded so since r13-g3):
// the remembering – once per device through the repository's flag store (written when the question shows, so „Später“ counts),
// read back in a later session; never where a column already has another kind than „Eigene“ or where the column has compartments;
// an unreadable flag counts as seen. And the answers: „Später“ only closes it, „Ansehen“ shows the cards with their pictures and
// one more sentence each, nothing chosen; a choice is the choice as before (since r13-g2 it lays out the kind's start at once) and
// folds the pictures away; the link shows them again.

import { act, render, screen, userEvent } from '@testing-library/react-native';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { SLOT_KINDS_INTRO_FLAG } from '@/core/domain/slotKindsIntro';
import { daySlot, plainSlot } from '@/core/domain/slots';
import type { Column, ColumnSlot, Item } from '@/core/domain/types';
import { SLOT_KIND_CARDS, SLOT_KINDS_HIDE, SLOT_KINDS_INTRO_QUESTION, SLOT_KINDS_SHOW, SlotEditor } from '@/ui/common/SlotEditor';
import { resetSlotKindsIntroForTests } from '@/ui/state/slotKindsIntro';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');

const mockFlags = new Map<string, string>();
const mockRepo = {
  broken: false,
  readFlag: jest.fn(async (key: string) => {
    if (mockRepo.broken) throw new Error('unreadable');
    return mockFlags.get(key);
  }),
  writeFlag: jest.fn(async (key: string, value: string) => {
    mockFlags.set(key, value);
  }),
};
const mockStore = {
  state: {
    settings: { density: 'comfortable', theme: 'lite', hiddenColumnIds: [] as string[] },
    columns: [] as Column[],
    items: {} as Record<string, Item>,
    currentWeek: '2026-W44',
    setColumnSlots: jest.fn(async (_id: string, _slots: ColumnSlot[], _label?: string, _mode?: string) => true),
    showToast: jest.fn((_t: string, _u?: boolean) => {}),
  },
};

jest.mock('@/ui/state/appStore', () => {
  const useAppStore = (sel: (s: unknown) => unknown) => sel(mockStore.state);
  useAppStore.getState = () => mockStore.state;
  return { useAppStore, getRepository: () => mockRepo, onDatasetRebuilt: () => () => {} };
});

const noEscape = () => {};
const column = (over: Partial<Column> = {}): Column => ({ id: 'c1', name: 'Uni', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1, ...over });

/** The editor of `col` opened (a new opening: a fresh mount), the flag read. */
async function open(col: Column, others: Column[] = []) {
  mockStore.state.columns = [col, ...others];
  const view = await render(<SlotEditor columnId={col.id} theme={theme} useEscape={noEscape} />);
  await act(async () => {});
  return view;
}

const question = () => screen.queryByText(SLOT_KINDS_INTRO_QUESTION);
/** The pictures: the scenes are hidden from assistive technology, their sentences beside them are not. */
const pictures = () => screen.queryAllByText('Einkauf', HIDDEN);

describe('SlotEditor: introduction „Möchtest du sehen, wie Fächer funktionieren?“', () => {
  beforeEach(() => {
    mockFlags.clear();
    mockRepo.broken = false;
    mockRepo.readFlag.mockClear();
    mockRepo.writeFlag.mockClear();
    mockStore.state.setColumnSlots.mockClear();
    resetSlotKindsIntroForTests();
  });

  it('a fresh device asks at a column without compartments and writes the flag when it shows; „Später“ closes it, the link stays', async () => {
    const user = userEvent.setup();
    await open(column());
    expect(question()).toBeOnTheScreen();
    expect(mockRepo.writeFlag).toHaveBeenCalledWith(SLOT_KINDS_INTRO_FLAG, expect.stringMatching(/^\d+$/));
    // the choice is unchanged below it: three cards, nothing chosen; no link while the question asks the same
    for (const r of screen.getAllByRole('radio')) expect(r.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByRole('button', { name: SLOT_KINDS_SHOW })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Später' }));
    expect(question()).toBeNull();
    expect(pictures()).toHaveLength(0);
    expect(screen.getByRole('button', { name: SLOT_KINDS_SHOW })).toBeOnTheScreen();
    expect(mockStore.state.setColumnSlots).not.toHaveBeenCalled();
  });

  it('once per device: the next opening does not ask – in this session (memory) and in a later one (the flag store)', async () => {
    const first = await open(column());
    expect(question()).toBeOnTheScreen();
    await first.unmount();
    await open(column({ id: 'c2', name: 'Sport' }));
    expect(question()).toBeNull();
    await screen.unmount();
    // a later session: memory forgotten, the flag read back from the store
    resetSlotKindsIntroForTests();
    mockRepo.readFlag.mockClear();
    await open(column({ id: 'c3', name: 'Freunde' }));
    expect(mockRepo.readFlag).toHaveBeenCalledWith(SLOT_KINDS_INTRO_FLAG);
    expect(question()).toBeNull();
  });

  it('never where the kinds are known (another column is a project or weekdays, an old all-days column too) and never at a column with compartments', async () => {
    await open(column(), [column({ id: 'p', name: 'Projekt', slots: [plainSlot('a', 'Plan'), plainSlot('b', 'Done')], slotMode: 'stages' })]);
    expect(question()).toBeNull();
    expect(screen.getByRole('button', { name: SLOT_KINDS_SHOW })).toBeOnTheScreen();
    await screen.unmount();
    await open(column(), [column({ id: 'old', name: 'Alt', slots: [daySlot('mo', 1), daySlot('di', 2)] })]);
    expect(question()).toBeNull();
    await screen.unmount();
    await open(column({ slots: [plainSlot('x', 'Lesen')] }));
    expect(question()).toBeNull();
    // nothing was shown, so nothing is remembered: a fresh column still gets its question
    expect(mockRepo.writeFlag).not.toHaveBeenCalled();
    await screen.unmount();
    await open(column());
    expect(question()).toBeOnTheScreen();
  });

  it('an unreadable flag counts as seen (never asked at every opening)', async () => {
    mockRepo.broken = true;
    await open(column());
    expect(question()).toBeNull();
  });

  it('„Ansehen“: the three cards with a picture and one more sentence each, nothing chosen; a choice folds them away, the link shows them again', async () => {
    const user = userEvent.setup();
    await open(column());
    await user.press(screen.getByRole('button', { name: 'Ansehen' }));
    expect(question()).toBeNull();
    // only the cards that are built (r13-g17: „Heute“ was hidden until G22; r13-g22 shows all four – its picture still until G23)
    expect(SLOT_KIND_CARDS.every((k) => k.ready)).toBe(true);
    for (const k of SLOT_KIND_CARDS) {
      if (k.ready) expect(screen.getByText(k.more)).toBeOnTheScreen();
      else expect(screen.queryByText(k.more)).toBeNull();
    }
    expect(pictures()).toHaveLength(1);
    // the pictures name what they show (hidden from assistive technology): the stages, this week's Wednesday, own names
    expect(screen.getByText('Done', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('Mi 28.', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('Ideen', HIDDEN)).toBeOnTheScreen();
    for (const r of screen.getAllByRole('radio')) expect(r.props.accessibilityState).toMatchObject({ checked: false });
    await user.press(screen.getByRole('button', { name: SLOT_KINDS_HIDE }));
    expect(pictures()).toHaveLength(0);
    await user.press(screen.getByRole('button', { name: SLOT_KINDS_SHOW }));
    expect(pictures()).toHaveLength(1);
    // the choice as before, and the pictures fold away; since r13-g2 (G2-E1) „Wochentage“ lays out Mo–Fr at once (one store action)
    await user.press(screen.getByRole('radio', { name: 'Wochentage' }));
    expect(pictures()).toHaveLength(0);
    expect(mockStore.state.setColumnSlots).toHaveBeenCalledTimes(1);
    expect(mockStore.state.setColumnSlots.mock.calls[0][1].map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect(mockStore.state.setColumnSlots.mock.calls[0][3]).toBe('weekdays');
  });
});
