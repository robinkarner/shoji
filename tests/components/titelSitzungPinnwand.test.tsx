// The title session on the pinboard (Sammelrunde „schluss“ of Los 1.1-GL, R14-GL4-B10; r14-gl4 requirement 2, G-E9; N372
//): an item's card on the
// pinboard and the details' title mounted together – after every key both show the same text, whichever of the two writes; nothing
// is stored before Enter. jest-expo renders as iOS, the real store over fake-indexeddb.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native';
import { View } from 'react-native';

import { canvasCardId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { CanvasCard, Id } from '@/core/domain/types';
import { CanvasCardFace } from '@/ui/canvas/CanvasCardFace';
import { LiveTitleField } from '@/ui/inspector/Inspector';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useTitleSession } from '@/ui/state/titleSession';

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

let n = 0;
let itemId: Id;

beforeEach(async () => {
  setRepositoryForTests(createRepository(createDb(`titel-pinnwand-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], toast: undefined });
  await act(async () => {
    await s().init();
    itemId = (await s().createItem({ title: 'Zahnarzt', columnId: s().columns[0].id, week: s().currentWeek })).id;
    await writesSettled();
  });
});

const itemCard = (): CanvasCard => ({ id: canvasCardId(DEFAULT_CANVAS_ID, 'item', itemId), canvasId: DEFAULT_CANVAS_ID, kind: 'item', refId: itemId, x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 0, updatedAt: 0 });

/** The details' title as the panel has it (its own subscriber), its stored title live from the store. */
function Panel() {
  const title = useAppStore((st) => st.items[itemId]?.title ?? '');
  return <LiveTitleField itemId={itemId} theme={theme} title={title} done={false} touch />;
}

/** The pinboard's item card (`writes`: its own title field open, CanvasItemTitle) and the details' title beside it. */
function Scene({ writes }: { writes: boolean }) {
  const c = itemCard();
  return (
    <View>
      <View testID="pinnwand-karte">
        <CanvasCardFace card={c} detail="full" theme={theme} density="comfortable" whole={false} cut={false} measureKey={`${c.id}|test`} frameHeight={96} editing={writes ? 'title' : undefined} editRequest={0} editCaret={undefined} />
      </View>
      <Panel />
    </View>
  );
}

/** Does the card's face show `text` as its title (its own text, not a field)? */
const cardShows = (text: string) => within(screen.getByTestId('pinnwand-karte', HIDDEN)).queryAllByText(text, HIDDEN).length > 0;

describe('R14-GL4-B10: the pinboard card and the details write one title (G-E9)', () => {
  it('the details’ title writes: the card shows every key; nothing stored before Enter', async () => {
    await render(<Scene writes={false} />);
    expect(cardShows('Zahnarzt')).toBe(true);
    await fireEvent.press(screen.getByLabelText('Titel ändern: Zahnarzt', HIDDEN));
    const panel = () => screen.getByLabelText('Titel', HIDDEN);
    for (const t of ['Zahnarzt K', 'Zahnarzt Ko', 'Zahnarzt Kontrolle']) {
      await fireEvent.changeText(panel(), t);
      expect(panel().props.value).toBe(t);
      expect(cardShows(t)).toBe(true);
    }
    expect(s().items[itemId].title).toBe('Zahnarzt');
    await act(async () => {
      fireEvent(panel(), 'submitEditing');
      await writesSettled();
    });
    expect(s().items[itemId].title).toBe('Zahnarzt Kontrolle');
    expect(useTitleSession.getState().session).toBeUndefined();
    await cleanup();
  });

  it('the card’s title writes: the details show every key; nothing stored before Enter', async () => {
    await render(<Scene writes />);
    const field = () => screen.getByLabelText('Titel', HIDDEN);
    for (const t of ['Zahnarzt A', 'Zahnarzt AB']) {
      await fireEvent.changeText(field(), t);
      expect(screen.getByLabelText(`Titel ändern: ${t}`, HIDDEN)).toBeTruthy();
    }
    expect(s().items[itemId].title).toBe('Zahnarzt');
    await cleanup();
  });
});
