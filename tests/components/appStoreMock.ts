// Ersatz für useAppStore in Komponententests: Chip und Segmented lesen über useTouchTarget → useDensity nur die Dichte.
// Der echte Store zöge Repository, Seed und Datenbank-Adapter nach sich. Einsatz im Test:
//   jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
// r12c/p16b1: the card reads its number of documents (docCountByItem) – none here.
// r13-u8: the card's control reads its item and column (stageView: the arrow of a project) – none here, so no arrow.
// r13-u11: the card and the column's label editor read the labels – none here.

import { type Column, DEFAULT_SETTINGS, type Item, type Label, type Settings } from '@/core/domain/types';

interface MockState {
  settings: Settings;
  docCountByItem: ReadonlyMap<string, number>;
  items: Record<string, Item>;
  columns: Column[];
  labels: ReadonlyMap<string, Label>;
}

/** Komfortabel = Touch-Ziel 44 px (Plan §7.2), damit die Tests nicht von Fensterbreite und Zeigerart abhängen. */
const state: MockState = { settings: { ...DEFAULT_SETTINGS, density: 'comfortable', theme: 'lite' }, docCountByItem: new Map(), items: {}, columns: [], labels: new Map() };

export function useAppStore<T>(selector: (s: MockState) => T): T {
  return selector(state);
}
