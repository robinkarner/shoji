// r14-mf (Auftrag runde14-1.0.2-teil-c Paket MF requirement 1 and 4 (b), E23): the rows an element card adds to the pinboard's card
// menu under the head „Element“ – before r14-mf the submenu „Element …“ – in the same order: „Erledigt“ (tasks only), „Als Termin“
// / „Als Aufgabe“, „Kategorie“, „Verschieben nach …“, „Wiederholen …“ / „Wiederholung bearbeiten …“, a routine's rows
// (routineMenuRows), „Duplizieren“. The web spec kartenmenue-pinnwand checks the menu itself.
// r14-kf (E32; Robin N257): „Kategorie ›“ also in a column without categories – „Ohne“ and its last row „Neue Kategorie …“, which
// opens the card's details with the field ready (überholt: „Kategorie“ only where the column has categories).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { DEFAULT_SETTINGS, type Item, type Label, type Recurrence } from '@/core/domain/types';
import { elementMenuRows } from '@/ui/canvas/elementMenuRows';
import { useAppStore } from '@/ui/state/appStore';
import { useLabelFieldRequest, useMoveSheet } from '@/ui/state/itemUi';

import { makeItem } from './helpers';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/pinnwand',
  useLocalSearchParams: () => ({}),
}));

const TODAY = '2026-10-09';
const rule: Recurrence = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'col-test', unit: 'day', every: 1, from: '2026-09-28', counts: true, createdAt: 1, updatedAt: 1 };
const label: Label = { id: 'lab-1', name: 'Prüfung', icon: 'flag', columnId: 'col-test', order: 0, createdAt: 1, updatedAt: 1 };

function setStore(items: Item[], labels: Label[] = []) {
  useAppStore.setState({
    today: TODAY,
    currentWeek: '2026-W41',
    items: Object.fromEntries(items.map((i) => [i.id, i])),
    seriesSections: new Map([['s1', [rule]]]),
    seriesDays: new Map([['s1', []]]),
    labels: new Map(labels.map((l) => [l.id, l])),
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable' },
  });
}

const place = { anchor: { element: { x: 100, y: 100, width: 200, height: 80 } } };
const names = (item: Item) => elementMenuRows(item, () => place, () => undefined).map((r) => r.label);

describe('elementMenuRows (r14-mf: the rows of the former „Element …“, flat in the card menu)', () => {
  beforeEach(() => setStore([]));

  it('a task without repetition in a column with categories: the rows in the order of the former submenu', () => {
    const task = makeItem();
    setStore([task], [label]);
    expect(names(task)).toEqual(['Erledigt', 'Als Termin', 'Kategorie', 'Verschieben nach …', 'Wiederholen …', 'Duplizieren']);
  });

  it('an appointment in a column without categories: no „Erledigt“; r14-kf (N257): „Kategorie“ with „Ohne“ and „Neue Kategorie …“', () => {
    const event = makeItem({ kind: 'event' });
    setStore([event]);
    expect(names(event)).toEqual(['Als Aufgabe', 'Kategorie', 'Verschieben nach …', 'Wiederholen …', 'Duplizieren']);
    const row = elementMenuRows(event, () => place, () => undefined).find((r) => r.label === 'Kategorie')!;
    expect(row.submenu?.map((r) => r.label)).toEqual(['Ohne', 'Neue Kategorie …']);
  });

  it('r14-kf: „Neue Kategorie …“ is the last row also beside categories – it asks for the field and opens the card’s details', () => {
    const task = makeItem();
    setStore([task], [label]);
    const openCard = jest.fn();
    const row = elementMenuRows(task, () => place, openCard).find((r) => r.label === 'Kategorie')!;
    expect(row.submenu?.map((r) => r.label)).toEqual(['Ohne', 'Prüfung', 'Neue Kategorie …']);
    row.submenu?.at(-1)?.onPress?.();
    expect(useLabelFieldRequest.getState().itemId).toBe(task.id);
    expect(openCard).toHaveBeenCalledTimes(1);
    useLabelFieldRequest.getState().clear(task.id);
  });

  it('a routine: its rows (routineMenuRows) after „Wiederholung bearbeiten …“, before „Duplizieren“', () => {
    const week = makeItem({ id: 's1~2026-W41', recurrenceId: 's1', title: 'Laufen' });
    setStore([week]);
    expect(names(week)).toEqual(['Erledigt', 'Als Termin', 'Kategorie', 'Verschieben nach …', 'Wiederholung bearbeiten …', 'Diesen Tag auslassen', 'Pausieren …', 'Duplizieren']);
  });

  // r14-mw (E23, E25): „Verschieben nach …“ has no submenu – its press asks for the sheet at the card
  it('r14-mw: „Verschieben nach …“ opens the sheet at the card, no submenu', () => {
    const task = makeItem();
    setStore([task]);
    const row = elementMenuRows(task, () => place, () => undefined).find((r) => r.label === 'Verschieben nach …')!;
    expect(row.submenu).toBeUndefined();
    row.onPress?.();
    expect(useMoveSheet.getState().request).toMatchObject({ itemId: task.id, anchor: place.anchor });
    useMoveSheet.getState().close();
  });
});
