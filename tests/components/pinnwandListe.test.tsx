// The pinboard's „Liste“ in the iOS app (r14-bf, Auftrag runde14-1.1-marke-1 Paket BF requirement 6, P58): an item's row carries the
// sign of its kind – the task's circle, the appointment's calendar –, never a box with a check (it read as done).

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';

import { DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import { CanvasList } from '@/ui/canvas/CanvasList';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';

import { HIDDEN } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/pinnwand',
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('canvas') };
});

const s = () => useAppStore.getState();

beforeEach(async () => {
  setRepositoryForTests(createRepository(createDb(`canvas-list-${Math.random()}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], toast: undefined });
  await act(async () => {
    await s().init();
  });
});

describe('Pinnwand-Liste: das Zeichen eines Elements (r14-bf, P58)', () => {
  it('eine Aufgabe trägt den Kreis, ein Termin den Kalender, nichts einen Haken', async () => {
    const column = s().columns[0].id;
    await act(async () => {
      const task = await s().createItem({ title: 'Zahnarzt anrufen', columnId: column, week: s().currentWeek });
      const event = await s().createItem({ title: 'Team-Runde', columnId: column, week: s().currentWeek, kind: 'event' });
      const now = Date.now();
      const base = { canvasId: DEFAULT_CANVAS_ID, kind: 'item' as const, width: 220, z: 'a0', collapsed: false, createdAt: now, updatedAt: now };
      useAppStore.setState({
        canvasCards: new Map([
          [
            DEFAULT_CANVAS_ID,
            new Map([
              ['c1', { ...base, id: 'c1', refId: task.id, x: 0, y: 0 }],
              ['c2', { ...base, id: 'c2', refId: event.id, x: 0, y: 100 }],
            ]),
          ],
        ]),
      } as never);
    });
    await render(<CanvasList canvasId={DEFAULT_CANVAS_ID} select={() => undefined} />);
    const iconOf = (label: RegExp) => {
      const row = screen.getByLabelText(label);
      return ['Circle', 'Calendar', 'SquareCheck'].filter((name) => {
        for (const icon of screen.queryAllByTestId(`icon-${name}`, HIDDEN)) {
          let up = icon.parent;
          while (up && up !== row) up = up.parent;
          if (up === row) return true;
        }
        return false;
      });
    };
    expect(iconOf(/Zahnarzt anrufen$/)).toEqual(['Circle']);
    expect(iconOf(/Team-Runde$/)).toEqual(['Calendar']);
    expect(screen.queryAllByTestId('icon-SquareCheck', HIDDEN)).toHaveLength(0);
  });
});
