// Zeitbereiche bearbeiten mit Undo (Design-Runde 7, Konzept §5 „flexibel“, Plan §5.2 I7): der Store prüft den ganzen Satz,
// setzt den Stand sofort, schreibt einen Undo-Eintrag (auch über einen Neustart) und stellt beim Undo den alten Bereich her.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TimeRange } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { deserializeUndoPayload, serializeUndoPayload } from '../../src/core/store/undo';
import { setRepositoryForTests, useAppStore, writesSettled } from '../../src/ui/state/appStore';
import { addTimeRange } from '../../src/ui/state/itemCommands';
import { rangePick } from '../../src/ui/state/itemPicks';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const state = () => useAppStore.getState();

async function freshStore(): Promise<Repository> {
  const repo = createRepository(createDb(`ranges-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const byName = (name: string): TimeRange => {
  const r = state().timeRanges.find((t) => t.name === name);
  if (!r) throw new Error(`kein Zeitbereich ${name}`);
  return r;
};

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('updateTimeRanges', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('ändert Von/Bis sofort, schreibt einen Undo-Eintrag; Undo und Redo setzen den Bereich zurück bzw. wieder', async () => {
    const before = byName('Nachmittagsschicht');
    const ok = await state().updateTimeRanges([{ ...before, to: '17:30' }], 'Zeitbereich geändert');
    expect(ok).toBe(true);
    expect(byName('Nachmittagsschicht').to).toBe('17:30');
    expect(state().toast?.text).toBe('Zeitbereich geändert');
    await state().undo();
    expect(byName('Nachmittagsschicht')).toEqual(before);
    await state().redo();
    expect(byName('Nachmittagsschicht').to).toBe('17:30');
  });

  it('lehnt Überschneidungen ab (I7): nichts geändert, kein Undo-Eintrag, Grund als Toast', async () => {
    const vor = byName('Vormittag');
    const ok = await state().updateTimeRanges([{ ...vor, to: '13:30' }], 'Zeitbereich geändert'); // in die Nachmittagsschicht hinein
    expect(ok).toBe(false);
    expect(byName('Vormittag').to).toBe(vor.to);
    expect(state().canUndo).toBe(false);
    expect(state().toast?.text).toMatch(/überschneid/i);
  });

  it('legt einen neuen Bereich an; Undo entfernt ihn wieder', async () => {
    const neu: TimeRange = { id: 'tr-neu', name: 'Spätabend', from: '22:00', to: '23:30', order: 9 };
    expect(await state().updateTimeRanges([neu], 'Zeitbereich angelegt')).toBe(true);
    expect(state().timeRanges.some((t) => t.id === 'tr-neu')).toBe(true);
    await state().undo();
    expect(state().timeRanges.some((t) => t.id === 'tr-neu')).toBe(false);
  });

  it('Undo überlebt einen Neustart (Eintrag im Log serialisiert)', async () => {
    const repo = await freshStore();
    const before = byName('Vormittag');
    await state().updateTimeRanges([{ ...before, name: 'Morgen', from: '07:30' }], 'Zeitbereich geändert');
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, toast: undefined });
    await state().init();
    expect(state().timeRanges.find((t) => t.id === before.id)?.name).toBe('Morgen');
    await state().undo();
    expect(state().timeRanges.find((t) => t.id === before.id)).toEqual(before);
  });

  it('unverändert: kein Eintrag', async () => {
    expect(await state().updateTimeRanges([byName('Vormittag')], 'Zeitbereich geändert')).toBe(true);
    expect(state().canUndo).toBe(false);
  });
});

describe('Undo-Nutzlast mit Zeitbereich-Bearbeitung', () => {
  it('rangeEdits gehen durch Serialisieren und Lesen unverändert', () => {
    const after: TimeRange = { id: 'a', name: 'A', from: '08:00', to: '09:00', order: 0 };
    const json = serializeUndoPayload({ id: 'e', at: 1, label: 'x', patches: [], rangeEdits: [{ before: null, after }] });
    expect(deserializeUndoPayload(json).rangeEdits).toEqual([{ before: null, after }]);
  });
});

describe('Undo von Zeitbereich-Bearbeitungen prüft den Satz (Review Runde 7)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  // r14-ko (KE4): the „+“ beside „Zeitbereich“ – the range and the item that takes it are two steps of ↶, the pick first
  it('addTimeRange quiet: a range in the first gap, no toast of its own; the pick and then the range are taken back', async () => {
    const columnId = state().columns[0].id;
    const vor = byName('Vormittag');
    const item = await state().createItem({ title: 'Lesen', columnId, week: '2026-W41', date: '2026-10-09', timeRangeId: vor.id });
    await writesSettled();
    useAppStore.setState({ toast: undefined });
    const seen: (string | undefined)[] = [];
    const off = useAppStore.subscribe((s) => void (s.toast && seen.push(s.toast.text)));
    const made = addTimeRange(false);
    expect(made).toMatchObject({ name: 'Neuer Bereich', from: '12:00', to: '13:00' });
    const pick = rangePick(state().items[item.id], made!.id)!;
    void state().applyAction(pick.label, [{ itemId: item.id, before: { timeRangeId: vor.id }, after: pick.after }], false);
    await writesSettled();
    off();
    expect(seen).toEqual([]);
    expect(state().items[item.id].timeRangeId).toBe(made!.id);
    await state().undo();
    expect(state().items[item.id].timeRangeId).toBe(vor.id);
    expect(state().timeRanges.some((t) => t.id === made!.id)).toBe(true);
    await state().undo();
    expect(state().timeRanges.some((t) => t.id === made!.id)).toBe(false);
  });

  it('addTimeRange with no gap left: nothing made, the toast says why; with a toast it says „Zeitbereich angelegt“', async () => {
    expect(addTimeRange()).toBeDefined();
    await writesSettled();
    expect(state().toast).toMatchObject({ text: 'Zeitbereich angelegt', canUndo: true });
    useAppStore.setState({ timeRanges: [{ id: 'all', name: 'Alles', from: '00:00', to: '23:59', order: 0 }], toast: undefined });
    expect(addTimeRange(false)).toBeUndefined();
    expect(state().timeRanges).toHaveLength(1);
    expect(state().toast?.text).toMatch(/^Kein Platz für einen weiteren Zeitbereich/);
  });

  it('Undo, das nach einem Abgleich überschneiden würde, wird verworfen statt geschrieben', async () => {
    const vor = byName('Vormittag'); // 08:00–12:00
    await state().updateTimeRanges([{ ...vor, to: '10:00' }], 'Zeitbereich geändert');
    // per Abgleich kommt ein Bereich 10:00–11:30 dazu (direkt in den Zustand, wie ein Sync-Diff)
    useAppStore.setState({ timeRanges: [...state().timeRanges, { id: 'sync', name: 'Später Vormittag', from: '10:00', to: '11:30', order: 8 }] });
    await state().undo();
    expect(byName('Vormittag').to).toBe('10:00');
    expect(state().toast?.text).toMatch(/^Rückgängig nicht möglich: .*Schritt verworfen$/);
  });

  it('Undo eines Anlegens, in dem inzwischen Elemente liegen, wird verworfen', async () => {
    const neu: TimeRange = { id: 'tr-neu', name: 'Spätabend', from: '22:00', to: '23:30', order: 9 };
    await state().updateTimeRanges([neu], 'Zeitbereich angelegt');
    // per Abgleich liegt inzwischen ein Element in diesem Bereich
    const columnId = state().columns[0].id;
    const now = Date.now();
    useAppStore.setState({ items: { ...state().items, 'it-sync': { id: 'it-sync', title: 'Lesen', columnId, week: '2026-W41', date: '2026-10-09', timeRangeId: 'tr-neu', sortKey: 'a0', createdAt: now, updatedAt: now } } });
    await state().undo();
    expect(state().timeRanges.some((t) => t.id === 'tr-neu')).toBe(true);
    expect(state().toast?.text).toMatch(/Elemente liegen inzwischen in diesem Zeitbereich/);
  });

  it('erfolgreiches Undo meldet sich mit „Rückgängig: …“', async () => {
    const nach = byName('Nachmittagsschicht');
    await state().updateTimeRanges([{ ...nach, to: '17:30' }], 'Ende des Zeitbereichs geändert');
    await state().undo();
    expect(state().toast?.text).toBe('Rückgängig: Ende des Zeitbereichs geändert');
  });
});
