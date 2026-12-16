// r14-gf14 (Auftrag runde14-1.0.1 Paket GF14 requirement 4, Systemanalyse Z-7) as the iOS app shows it (jest-expo, iOS, the real
// store over fake-indexeddb, the root's toast): a write the database refuses twice shows „Nicht gespeichert“ with „Erneut
// versuchen“ (a button of at least 44 pt), the hint stays past the toast's 5 s, comes back after another toast's 5 s (R14-GF14-B3),
// and the button writes the change („Gespeichert“).
// Before, the error went to callers that dropped it and nothing was said. The store's rules: tests/unit/writeRetry.test.ts.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Item } from '@/core/domain/types';
import type { Repository } from '@/core/store/repository';
import { ToastHost } from '@/ui/common/Toast';
import { SAVED_AGAIN_TEXT, setRepositoryForTests, UNSAVED_RETRY, UNSAVED_TEXT, useAppStore, writesSettled } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => ({ usePathname: () => '/calendar' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

/** The writes the database refuses next (true = refused); empty = every write goes through. */
let refusals: boolean[] = [];
function refusing(repo: Repository): Repository {
  const refuse = () => {
    if (refusals.shift()) throw new Error('SQLITE_FULL: database or disk is full');
  };
  return {
    ...repo,
    async applyPatches(patches, undo) {
      refuse();
      await repo.applyPatches(patches, undo);
    },
    async applyChangeSet(cs, undo) {
      refuse();
      await repo.applyChangeSet(cs, undo);
    },
    // r14-sp: the ways outside stageAction (a renamed column, a deleted card) meet the same database
    async putColumns(cols) {
      refuse();
      await repo.putColumns(cols);
    },
    async deleteItems(ids) {
      refuse();
      await repo.deleteItems(ids);
    },
  };
}

let db: Repository;
let item: Item;
let warn: ReturnType<typeof jest.spyOn>;

beforeAll(async () => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  db = createRepository(createDb('unsaved-hint'));
  setRepositoryForTests(refusing(db));
  await act(async () => {
    await useAppStore.getState().init();
    item = await useAppStore.getState().createItem({ title: 'Laufen', columnId: useAppStore.getState().columns[0].id, week: useAppStore.getState().currentWeek });
  });
});
afterAll(() => {
  warn.mockRestore();
});

describe('r14-gf14: a write the database refuses shows the hint (iOS)', () => {
  it('„Nicht gespeichert“ with „Erneut versuchen“ stays past 5 s; the button writes the change', async () => {
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, left: 0, right: 0, bottom: 20 } }}>
        <ToastHost />
      </SafeAreaProvider>,
    );
    refusals = [true, true];
    await act(async () => {
      await useAppStore.getState().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'Laufen' }, after: { title: 'Laufen 5 km' } }]);
    });
    expect(screen.getByText(UNSAVED_TEXT)).toBeTruthy();
    const retry = screen.getByLabelText(UNSAVED_RETRY);
    const box = StyleSheet.flatten(retry.props.style as ViewStyle);
    expect(Number(box.minHeight)).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    // the change stays on screen, the database has the old title
    expect(useAppStore.getState().items[item.id].title).toBe('Laufen 5 km');
    expect((await db.allItems()).find((i) => i.id === item.id)?.title).toBe('Laufen');
    // sticky: the toast's 5-s timer does not take it away
    jest.useFakeTimers();
    await act(async () => {
      jest.advanceTimersByTime(6000);
    });
    expect(screen.getByText(UNSAVED_TEXT)).toBeTruthy();
    // R14-GF14-B3: another toast (a renamed column) stands for its 5 s, then the hint comes back
    await act(async () => {
      useAppStore.getState().showToast('Spalte umbenannt', true);
    });
    expect(screen.getByText('Spalte umbenannt')).toBeTruthy();
    expect(screen.queryByText(UNSAVED_TEXT)).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(5100);
    });
    jest.useRealTimers();
    expect(screen.getByText(UNSAVED_TEXT)).toBeTruthy();
    // the database writes again: the button saves the change
    await fireEvent.press(screen.getByLabelText(UNSAVED_RETRY));
    await act(async () => {
      await writesSettled();
    });
    expect(screen.getByText(SAVED_AGAIN_TEXT)).toBeTruthy();
    expect((await db.allItems()).find((i) => i.id === item.id)?.title).toBe('Laufen 5 km');
    await screen.unmount();
  });
});

// r14-sp (Auftrag runde14-1.0.2-teil-a Paket SP requirement 4 (b)): the ways outside stageAction show the same hint on iOS – renaming
// a column (putColumn, as ColumnHeader and the phone's page do) and deleting a card (deleteItem, the drop on „Löschen“ and the menu).
describe('r14-sp: the same hint on the ways outside stageAction (iOS)', () => {
  const shell = () => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, left: 0, right: 0, bottom: 20 } }}>
      <ToastHost />
    </SafeAreaProvider>
  );

  /** The hint stands with a full-size button; pressing it with a database that writes again saves – „Gespeichert“. */
  async function retryFromHint() {
    expect(screen.getByText(UNSAVED_TEXT)).toBeTruthy();
    const retry = screen.getByLabelText(UNSAVED_RETRY);
    expect(Number(StyleSheet.flatten(retry.props.style as ViewStyle).minHeight)).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
    await fireEvent.press(retry);
    await act(async () => {
      await writesSettled();
    });
    expect(screen.getByText(SAVED_AGAIN_TEXT)).toBeTruthy();
  }

  it('„Spalte umbenennen“: refused twice, the new name stays with the hint; „Erneut versuchen“ writes it', async () => {
    await render(shell());
    const column = useAppStore.getState().columns[0];
    refusals = [true, true];
    await act(async () => {
      await useAppStore.getState().putColumn({ ...column, name: 'Training', updatedAt: Date.now() });
    });
    expect(useAppStore.getState().columns[0].name).toBe('Training');
    expect((await db.loadMeta()).columns.find((c) => c.id === column.id)?.name).toBe(column.name);
    await retryFromHint();
    expect((await db.loadMeta()).columns.find((c) => c.id === column.id)?.name).toBe('Training');
    await screen.unmount();
  });

  it('„Löschen“: refused twice, the card stays gone with the hint; „Erneut versuchen“ removes it from the database', async () => {
    await render(shell());
    refusals = [true, true];
    await act(async () => {
      await useAppStore.getState().deleteItem(item.id);
      await writesSettled();
    });
    expect(useAppStore.getState().items[item.id]).toBeUndefined();
    expect((await db.allItems()).some((i) => i.id === item.id)).toBe(true);
    await retryFromHint();
    expect((await db.allItems()).some((i) => i.id === item.id)).toBe(false);
    await screen.unmount();
  });
});
