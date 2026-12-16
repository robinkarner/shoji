// Tastatur (Plan §3.1 Tastatur-Zeile, §6.7 Nr. 4, §5.6 Tastatur): Belegung (keyboardCommand), Schrittregeln
// (keyboardLiftStep) und der Tastatur-Drag im Store – Heben mit Hinweis, Vorschau nur im Speicher (kein Schreiben, kein
// Undo-Eintrag je Schritt), Ablegen mit EINEM Undo-Eintrag Ursprung → Ziel und einem Toast, Abbruch stellt den Ursprung
// her, jede andere schreibende Aktion beendet das Heben zuerst; Schlüssel gegen die volle Zelle (boardInsertKey: ausgeblendete
// Erledigte zählen mit); dazu das direkte Verschieben mit Strg/Cmd+Shift+Pfeil und seine Sperre bei ausgeblendeter Quellspalte.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { cellItems } from '../../src/core/domain/sortKeys';
import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import {
  boardInsertKey,
  type CellSpot,
  getRepository,
  KEYBOARD_LIFT_HINT,
  keyboardCommand,
  keyboardLiftMoved,
  keyboardLiftStep,
  type KeyLike,
  setRepositoryForTests,
  useAppStore,
} from '../../src/ui/state/appStore';

// vi.mock wird von Vitest vor die Importe gehoben
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const TODAY = '2026-10-09'; // Freitag in KW 41
const W40 = '2026-W40';
const W41 = isoWeekOf(TODAY);
const W42 = '2026-W42';
const state = () => useAppStore.getState();

let n = 0;

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function freshStore(): Promise<Repository> {
  const repo = createRepository(createDb(`keyboard-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await useAppStore.getState().init();
  return repo;
}

const order = (week: string, columnId: string) => cellItems(state().items, week, columnId).map((i) => i.title);
const undoLabels = async () => (await getRepository().undo.all()).map((e) => e.label);

function key(k: string, mods: Partial<KeyLike> = {}): KeyLike {
  return { key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods };
}

describe('keyboardCommand: Belegung', () => {
  it('ohne Heben: Undo/Redo, Esc, Enter, Leertaste hebt, Strg/Cmd+Shift+Pfeile verschieben, D erledigt, H blendet aus, Entf löscht', () => {
    expect(keyboardCommand(key('z', { ctrlKey: true }), false)).toEqual({ kind: 'undo' });
    expect(keyboardCommand(key('Z', { metaKey: true, shiftKey: true }), false)).toEqual({ kind: 'redo' });
    expect(keyboardCommand(key('Escape'), false)).toEqual({ kind: 'escape' });
    expect(keyboardCommand(key('Enter'), false)).toEqual({ kind: 'open' });
    expect(keyboardCommand(key(' '), false)).toEqual({ kind: 'lift' });
    expect(keyboardCommand(key(' ', { repeat: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('ArrowDown', { ctrlKey: true, shiftKey: true }), false)).toEqual({ kind: 'nudge', dir: 'weekDown' });
    expect(keyboardCommand(key('ArrowUp', { metaKey: true, shiftKey: true }), false)).toEqual({ kind: 'nudge', dir: 'weekUp' });
    expect(keyboardCommand(key('ArrowRight', { ctrlKey: true, shiftKey: true }), false)).toEqual({ kind: 'nudge', dir: 'right' });
    expect(keyboardCommand(key('d'), false)).toEqual({ kind: 'done' });
    expect(keyboardCommand(key('D'), false)).toEqual({ kind: 'done' }); // Feststelltaste
    expect(keyboardCommand(key('h'), false)).toEqual({ kind: 'hide' });
    expect(keyboardCommand(key('Delete'), false)).toEqual({ kind: 'delete' });
    expect(keyboardCommand(key('Backspace'), false)).toEqual({ kind: 'delete' }); // Mac: die Löschtaste heißt Backspace
  });

  it('ohne Heben ohne Wirkung: Pfeile allein, Strg+Pfeil, Alt+Pfeil (Browser zurück/vor), Strg+H, Strg+Shift+D', () => {
    expect(keyboardCommand(key('ArrowDown'), false)).toBeUndefined();
    expect(keyboardCommand(key('ArrowDown', { ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('ArrowLeft', { altKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('ArrowLeft', { altKey: true, ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('h', { ctrlKey: true }), false)).toBeUndefined();
    // Shift+D is „in die nächste Woche duplizieren“ since r12c/p18; with Strg/Cmd as well it means nothing
    expect(keyboardCommand(key('D', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('n', { ctrlKey: true }), false)).toBeUndefined();
    // Umschalt+N creates an appointment since r13-g11 (G11-E6; tests/unit/itemKindStore.test.ts); with Strg/Cmd as well nothing
    expect(keyboardCommand(key('N', { shiftKey: true, ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('Delete', { ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('x'), false)).toBeUndefined();
  });

  it('r12c/p18: N legt an, Strg/Cmd+D dupliziert in die Zelle, Umschalt+D in die nächste Woche – gehalten wiederholt nichts', () => {
    expect(keyboardCommand(key('n'), false)).toEqual({ kind: 'create' });
    expect(keyboardCommand(key('N'), false)).toEqual({ kind: 'create' }); // Feststelltaste
    expect(keyboardCommand(key('n', { repeat: true }), false)).toEqual({ kind: 'swallow' });
    expect(keyboardCommand(key('d', { ctrlKey: true }), false)).toEqual({ kind: 'duplicate', where: 'cell' });
    expect(keyboardCommand(key('d', { metaKey: true }), false)).toEqual({ kind: 'duplicate', where: 'cell' });
    expect(keyboardCommand(key('D', { shiftKey: true }), false)).toEqual({ kind: 'duplicate', where: 'nextWeek' });
    expect(keyboardCommand(key('d', { ctrlKey: true, repeat: true }), false)).toEqual({ kind: 'swallow' });
    // plain D stays „erledigt“, and while lifting none of these acts
    expect(keyboardCommand(key('d'), false)).toEqual({ kind: 'done' });
    for (const k of [key('n'), key('d', { ctrlKey: true }), key('D', { shiftKey: true })]) expect(keyboardCommand(k, true)).toBeUndefined();
  });

  it('r13-u2: I opens the details panel for the selection – not with Ctrl/Cmd (italic in the editor), not while lifting, held once', () => {
    expect(keyboardCommand(key('i'), false)).toEqual({ kind: 'details' });
    expect(keyboardCommand(key('I'), false)).toEqual({ kind: 'details' }); // caps lock
    expect(keyboardCommand(key('i', { repeat: true }), false)).toEqual({ kind: 'swallow' });
    expect(keyboardCommand(key('i', { ctrlKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('I', { shiftKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('i'), true)).toBeUndefined();
  });

  it('r12c/p18: Alt+1…7 setzt den Wochentag, Alt+0 entfernt ihn – gelesen aus code, nie aus key (Option+Ziffer tippt am Mac Sonderzeichen)', () => {
    for (const day of [1, 2, 3, 4, 5, 6, 7] as const) {
      expect(keyboardCommand(key('¡', { altKey: true, code: `Digit${day}` }), false)).toEqual({ kind: 'weekday', day });
    }
    expect(keyboardCommand(key('º', { altKey: true, code: 'Digit0' }), false)).toEqual({ kind: 'weekday', day: 0 });
    // with the character in `key` and no code nothing happens; neither with Shift, Strg/Cmd, digit 8/9, a letter code, or while lifting
    expect(keyboardCommand(key('4', { altKey: true }), false)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, shiftKey: true, code: 'Digit4' }), false)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, ctrlKey: true, code: 'Digit4' }), false)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, metaKey: true, code: 'Digit4' }), false)).toBeUndefined();
    expect(keyboardCommand(key('8', { altKey: true, code: 'Digit8' }), false)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, code: 'Numpad4' }), false)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, code: 'Digit4' }), true)).toBeUndefined();
    expect(keyboardCommand(key('4', { altKey: true, code: 'Digit4', repeat: true }), false)).toEqual({ kind: 'swallow' });
    // the digits without Alt are the calendar's, not this map's
    expect(keyboardCommand(key('4', { code: 'Digit4' }), false)).toBeUndefined();
  });

  it('während des Hebens: Leertaste/Enter legt ab, Pfeile und Strg/Cmd+Shift+Pfeile verschieben, gehaltene Taste wiederholt nichts', () => {
    expect(keyboardCommand(key(' '), true)).toEqual({ kind: 'drop' });
    expect(keyboardCommand(key('Enter'), true)).toEqual({ kind: 'drop' });
    expect(keyboardCommand(key(' ', { repeat: true }), true)).toEqual({ kind: 'swallow' });
    expect(keyboardCommand(key('ArrowUp'), true)).toEqual({ kind: 'liftMove', dir: 'up' });
    expect(keyboardCommand(key('ArrowDown', { shiftKey: true }), true)).toEqual({ kind: 'liftMove', dir: 'down' });
    expect(keyboardCommand(key('ArrowLeft'), true)).toEqual({ kind: 'liftMove', dir: 'left' });
    expect(keyboardCommand(key('ArrowUp', { ctrlKey: true, shiftKey: true }), true)).toEqual({ kind: 'liftMove', dir: 'weekUp' });
    expect(keyboardCommand(key('ArrowRight', { metaKey: true, shiftKey: true }), true)).toEqual({ kind: 'liftMove', dir: 'right' });
    expect(keyboardCommand(key('ArrowUp', { ctrlKey: true }), true)).toBeUndefined();
    expect(keyboardCommand(key('Escape'), true)).toEqual({ kind: 'escape' });
    expect(keyboardCommand(key('z', { ctrlKey: true }), true)).toEqual({ kind: 'undo' });
    expect(keyboardCommand(key('d'), true)).toBeUndefined();
    expect(keyboardCommand(key('h'), true)).toBeUndefined();
    expect(keyboardCommand(key('Delete'), true)).toBeUndefined();
  });

  it('Leertaste und Enter nur ohne Strg/Cmd/Shift: Shift+Leertaste (Seite hoch) und Strg/Cmd+Leertaste (System) bleiben frei', () => {
    for (const mods of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }]) {
      for (const lifted of [false, true]) {
        expect(keyboardCommand(key(' ', mods), lifted)).toBeUndefined();
        expect(keyboardCommand(key(' ', { ...mods, repeat: true }), lifted)).toBeUndefined();
        expect(keyboardCommand(key('Enter', mods), lifted)).toBeUndefined();
      }
    }
  });
});

describe('keyboardLiftMoved: Vorschau gegenüber dem Ursprung', () => {
  const origin: CellSpot = { week: W41, columnId: 'c1', index: 1 };
  const lift = (target: CellSpot) => ({ itemId: 'x', origin, target, hintSeq: 1 });

  it('nur eine Vorschau abseits des Ursprungs zählt (Woche, Spalte oder Index)', () => {
    expect(keyboardLiftMoved(undefined)).toBe(false);
    expect(keyboardLiftMoved(lift(origin))).toBe(false);
    expect(keyboardLiftMoved(lift({ ...origin }))).toBe(false);
    expect(keyboardLiftMoved(lift({ ...origin, index: 0 }))).toBe(true);
    expect(keyboardLiftMoved(lift({ ...origin, columnId: 'c2' }))).toBe(true);
    expect(keyboardLiftMoved(lift({ ...origin, week: W42 }))).toBe(true);
  });
});

describe('keyboardLiftStep: Schrittregeln', () => {
  const cols = ['c1', 'c2', 'c3'];
  const lengths: Record<string, number> = { [`${W40}|c1`]: 3, [`${W41}|c1`]: 2, [`${W42}|c1`]: 1, [`${W41}|c3`]: 5 };
  const len = (week: string, columnId: string) => lengths[`${week}|${columnId}`] ?? 0;
  const bounds = { from: W40, to: W42 };
  const at = (week: string, columnId: string, index: number): CellSpot => ({ week, columnId, index });
  const step = (from: CellSpot, dir: Parameters<typeof keyboardLiftStep>[1]) => keyboardLiftStep(from, dir, cols, len, bounds);

  it('↑/↓ wandern in der Zelle (Index ohne das Element, 0 … Länge) und am Rand in die Nachbarwoche', () => {
    expect(step(at(W41, 'c1', 1), 'up')).toEqual(at(W41, 'c1', 0));
    expect(step(at(W41, 'c1', 0), 'up')).toEqual(at(W40, 'c1', 3)); // ans Ende der Vorwoche
    expect(step(at(W41, 'c1', 1), 'down')).toEqual(at(W41, 'c1', 2));
    expect(step(at(W41, 'c1', 2), 'down')).toEqual(at(W42, 'c1', 0)); // an den Anfang der Folgewoche
  });

  it('Woche ±1 behält den Index (geklemmt); das Board-Fenster begrenzt', () => {
    expect(step(at(W41, 'c1', 1), 'weekUp')).toEqual(at(W40, 'c1', 1));
    expect(step(at(W41, 'c1', 2), 'weekDown')).toEqual(at(W42, 'c1', 1));
    expect(step(at(W40, 'c1', 0), 'up')).toBeUndefined();
    expect(step(at(W40, 'c1', 0), 'weekUp')).toBeUndefined();
    expect(step(at(W42, 'c1', 1), 'down')).toBeUndefined();
    expect(step(at(W42, 'c1', 0), 'weekDown')).toBeUndefined();
  });

  it('←/→ in die sichtbare Nachbarspalte (Index geklemmt); am Rand und aus einer ausgeblendeten Spalte nichts', () => {
    expect(step(at(W41, 'c1', 1), 'right')).toEqual(at(W41, 'c2', 0));
    expect(step(at(W41, 'c2', 4), 'right')).toEqual(at(W41, 'c3', 4));
    expect(step(at(W41, 'c3', 4), 'left')).toEqual(at(W41, 'c2', 0));
    expect(step(at(W41, 'c1', 0), 'left')).toBeUndefined();
    expect(step(at(W41, 'c3', 0), 'right')).toBeUndefined();
    for (const dir of ['up', 'down', 'left', 'right', 'weekUp', 'weekDown'] as const) expect(step(at(W41, 'c4', 1), dir)).toBeUndefined();
  });
});

describe('boardInsertKey: Board-Index → Schlüssel gegen die volle Zelle', () => {
  const it0 = (id: string, sortKey: string, doneAt?: number): Item => ({
    id,
    title: id,
    columnId: 'c',
    week: W41,
    sortKey,
    createdAt: 1,
    updatedAt: 1,
    ...(doneAt ? { doneAt } : {}),
  });
  const items = Object.fromEntries([it0('a', 'a0'), it0('b', 'a1', 5), it0('c', 'a2'), it0('x', 'a5')].map((i) => [i.id, i]));
  const keyAt = (hideDone: boolean, index: number) => boardInsertKey(items, hideDone, W41, 'c', 'x', index);

  it('ohne Ausblenden wie keyForInsert; mit Ausblenden direkt vor dem sichtbaren Nachfolger bzw. am Zellende', () => {
    expect(keyAt(false, 1).sortKey > 'a0' && keyAt(false, 1).sortKey < 'a1').toBe(true);
    const between = keyAt(true, 1).sortKey; // sichtbar [a, c]: vor c, also hinter dem ausgeblendeten b
    expect(between > 'a1' && between < 'a2').toBe(true);
    expect(keyAt(true, 0).sortKey < 'a0').toBe(true);
    expect(keyAt(true, 2).sortKey > 'a2').toBe(true);
    expect(keyAt(true, 9).sortKey > 'a2').toBe(true); // geklemmt
    expect(keyAt(true, 1).rekey).toEqual([]);
  });

  it('Dubletten in der Zelle: neu nummeriert wird die volle Zelle, auch das ausgeblendete Erledigte', () => {
    const dup = { ...items, c: { ...items.c, sortKey: 'a1' } }; // b (erledigt) und c teilen a1
    const { sortKey, rekey } = boardInsertKey(dup, true, W41, 'c', 'x', 1);
    const keys = new Map(Object.values(dup).map((i) => [i.id, i.sortKey]));
    for (const p of rekey) keys.set(p.itemId, p.after.sortKey as string);
    keys.set('x', sortKey);
    const sorted = [...keys.entries()].sort((l, r) => (l[1] < r[1] ? -1 : 1)).map(([id]) => id);
    expect(new Set(keys.values()).size).toBe(4);
    expect(sorted).toEqual(['a', 'b', 'x', 'c']);
  });
});

describe('Tastatur-Drag im Store', () => {
  let c1: string;
  let c2: string;
  let a: Item;
  let b: Item;
  let c: Item;
  let d: Item;

  beforeEach(async () => {
    await freshStore();
    [c1, c2] = state().columns.map((col) => col.id);
    a = await state().createItem({ title: 'A', columnId: c1, week: W41 });
    b = await state().createItem({ title: 'B', columnId: c1, week: W41, date: TODAY });
    c = await state().createItem({ title: 'C', columnId: c1, week: W41 });
    d = await state().createItem({ title: 'D', columnId: c2, week: W41 });
    state().dismissToast();
  });

  it('Heben → Schritte nur im Speicher → Ablegen mit EINEM Undo-Eintrag und einem Toast; Undo stellt den Ursprung her', async () => {
    const undoBefore = await undoLabels();
    expect(state().liftKeyboard(b.id)).toBe(true);
    expect(state().keyboardLift).toMatchObject({ itemId: b.id, origin: { week: W41, columnId: c1, index: 1 }, target: { week: W41, columnId: c1, index: 1 } });
    expect(state().toast?.text).toBe(KEYBOARD_LIFT_HINT);
    expect(state().liftKeyboard(a.id)).toBe(false); // ein Heben zur Zeit

    expect(state().moveKeyboardLift('up')).toBe(true);
    expect(order(W41, c1)).toEqual(['B', 'A', 'C']);
    expect(state().moveKeyboardLift('right')).toBe(true);
    expect(order(W41, c1)).toEqual(['A', 'C']);
    expect(order(W41, c2)).toEqual(['B', 'D']);
    expect(state().moveKeyboardLift('weekDown')).toBe(true);
    expect(state().items[b.id]).toMatchObject({ week: W42, columnId: c2, date: '2026-10-16' }); // Datum wandert um 7 Tage mit
    // nichts geschrieben, kein Undo-Eintrag, Hinweis steht noch
    const stored = (await getRepository().allItems()).find((i) => i.id === b.id);
    expect(stored).toMatchObject({ week: W41, columnId: c1, sortKey: b.sortKey, date: TODAY });
    expect(await undoLabels()).toEqual(undoBefore);
    expect(state().toast?.text).toBe(KEYBOARD_LIFT_HINT);

    expect(await state().dropKeyboardLift()).toBe(true);
    expect(state().keyboardLift).toBeUndefined();
    expect(await undoLabels()).toEqual([...undoBefore, 'In KW 42 verschoben']);
    expect(state().toast).toMatchObject({ text: 'In KW 42 verschoben', canUndo: true });
    expect((await getRepository().allItems()).find((i) => i.id === b.id)).toMatchObject({ week: W42, columnId: c2, date: '2026-10-16' });

    await state().undo();
    expect(state().items[b.id]).toMatchObject({ week: W41, columnId: c1, sortKey: b.sortKey, date: TODAY });
    expect(order(W41, c1)).toEqual(['A', 'B', 'C']);
  });

  it('r12fs/fs2 (V294, W14): the limit is the board’s first row (r14-gf15: 52 weeks back) – ↑ and week ↑ stop there, one week later they still go up', async () => {
    expect(state().loadedFrom).toBe('2025-W41');
    const first = await state().createItem({ title: 'Erste', columnId: c1, week: '2025-W41' });
    const second = await state().createItem({ title: 'Zweite', columnId: c1, week: '2025-W42' });
    state().dismissToast();
    expect(state().liftKeyboard(first.id)).toBe(true);
    expect(state().moveKeyboardLift('up')).toBe(false);
    expect(state().moveKeyboardLift('weekUp')).toBe(false);
    expect(state().keyboardLift?.target).toMatchObject({ week: '2025-W41', columnId: c1, index: 0 });
    state().cancelKeyboardLift();
    expect(state().liftKeyboard(second.id)).toBe(true);
    expect(state().moveKeyboardLift('weekUp')).toBe(true);
    expect(state().keyboardLift?.target).toMatchObject({ week: '2025-W41', columnId: c1 });
    expect(state().moveKeyboardLift('weekUp')).toBe(false);
    state().cancelKeyboardLift();
  });

  it('Umsortieren in der Zelle heißt „Umsortiert“, Spaltenwechsel „Umkategorisiert“', async () => {
    state().liftKeyboard(a.id);
    state().moveKeyboardLift('down');
    state().moveKeyboardLift('down');
    expect(order(W41, c1)).toEqual(['B', 'C', 'A']);
    expect(await state().dropKeyboardLift()).toBe(true);
    expect(state().toast?.text).toBe('Umsortiert');
    expect(order(W41, c1)).toEqual(['B', 'C', 'A']);
    // C steht jetzt an Index 1 (ohne C: B, A); in der Nachbarspalte bleibt der Index, geklemmt auf deren Länge → hinter D
    state().liftKeyboard(c.id);
    expect(state().keyboardLift?.origin.index).toBe(1);
    state().moveKeyboardLift('right');
    expect(await state().dropKeyboardLift()).toBe(true);
    expect(state().toast?.text).toBe('Umkategorisiert');
    expect(order(W41, c2)).toEqual(['D', 'C']);
    expect(order(W41, c1)).toEqual(['B', 'A']);
  });

  it('Abbruch stellt den Ursprung im Speicher her, schreibt nichts und nimmt den Hinweis weg', async () => {
    const before = state().items;
    const undoBefore = await undoLabels();
    state().liftKeyboard(b.id);
    state().moveKeyboardLift('down');
    state().moveKeyboardLift('weekUp');
    expect(state().items[b.id].week).toBe(W40);
    state().cancelKeyboardLift();
    expect(state().keyboardLift).toBeUndefined();
    expect(state().items).toEqual(before);
    expect(state().toast).toBeUndefined();
    expect(await undoLabels()).toEqual(undoBefore);
    expect((await getRepository().allItems()).find((i) => i.id === b.id)).toEqual(b);
  });

  it('an der Ausgangsstelle ablegen: kein Patch, kein Undo-Eintrag, kein Toast', async () => {
    const undoBefore = await undoLabels();
    state().liftKeyboard(b.id);
    state().moveKeyboardLift('up');
    state().moveKeyboardLift('down');
    expect(await state().dropKeyboardLift()).toBe(false);
    expect(state().items[b.id]).toEqual(b);
    expect(await undoLabels()).toEqual(undoBefore);
    expect(state().toast).toBeUndefined();
  });

  it('ein anderes Element wählen, Undo oder eine andere Aktion beenden das Heben zuerst (Ursprung zurück)', async () => {
    state().liftKeyboard(b.id);
    state().moveKeyboardLift('right');
    state().select(b.id); // dasselbe Element: Heben bleibt
    expect(state().keyboardLift?.itemId).toBe(b.id);
    state().select(a.id);
    expect(state().keyboardLift).toBeUndefined();
    expect(state().items[b.id]).toEqual(b);

    state().liftKeyboard(b.id);
    state().moveKeyboardLift('right');
    await state().applyAction('Titel geändert', [{ itemId: d.id, before: { title: 'D' }, after: { title: 'D2' } }]);
    expect(state().keyboardLift).toBeUndefined();
    expect(state().items[b.id]).toEqual(b);
    expect(state().items[d.id].title).toBe('D2');
  });

  it('nicht heben, was das Board nicht zeigt: unbekannt, ausgeblendete Spalte, ausgeblendetes Erledigtes', async () => {
    expect(state().liftKeyboard('gibt-es-nicht')).toBe(false);
    await state().toggleHiddenColumn(c2);
    expect(state().liftKeyboard(d.id)).toBe(false);
    await state().applyAction('Erledigt', [{ itemId: a.id, before: { doneAt: undefined }, after: { doneAt: 5 } }]);
    await state().updateSettings({ hideDone: true });
    expect(state().liftKeyboard(a.id)).toBe(false);
    // Index zählt nur, was das Board zeigt: A ist ausgeblendet, B steht vorne
    expect(state().liftKeyboard(b.id)).toBe(true);
    expect(state().keyboardLift?.origin.index).toBe(0);
    // ←/→ springen nie in eine ausgeblendete Spalte; das Fenster begrenzt die Wochen
    expect(state().moveKeyboardLift('right')).toBe(true);
    expect(state().items[b.id].columnId).not.toBe(c2);
  });

  it('Vorschau in eine Zelle mit doppelten Schlüsseln nummeriert nur im Speicher neu; Abbruch stellt die Schlüssel her', async () => {
    const repo = getRepository();
    const c3 = state().columns[2].id;
    const twins: Item[] = [
      { id: 'zw-1', title: 'Z1', columnId: c3, week: W41, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
      { id: 'zw-2', title: 'Z2', columnId: c3, week: W41, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
    ];
    await repo.putItems(twins);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false });
    await state().init();
    state().liftKeyboard(d.id);
    state().moveKeyboardLift('right'); // c2 → c3, Index 0
    state().moveKeyboardLift('down'); // zwischen die Zwillinge
    expect(order(W41, c3)).toEqual(['Z1', 'D', 'Z2']);
    expect(state().items['zw-2'].sortKey).not.toBe('a0');
    state().cancelKeyboardLift();
    expect(state().items['zw-1'].sortKey).toBe('a0');
    expect(state().items['zw-2'].sortKey).toBe('a0');
    // Ablegen heilt die Dublette in EINER Aktion (ein Undo-Eintrag)
    const undoBefore = await undoLabels();
    state().liftKeyboard(d.id);
    state().moveKeyboardLift('right');
    state().moveKeyboardLift('down');
    expect(await state().dropKeyboardLift()).toBe(true);
    expect(order(W41, c3)).toEqual(['Z1', 'D', 'Z2']);
    expect(await undoLabels()).toEqual([...undoBefore, 'Umkategorisiert']);
    const stored = await repo.allItems();
    const keys = stored.filter((i) => i.columnId === c3).map((i) => i.sortKey);
    expect(new Set(keys).size).toBe(3);
  });

  it('ausgeblendete Erledigte zählen beim Schlüssel mit: Ablegen zwischen zwei sichtbaren Nachbarn trifft keine Dublette', async () => {
    await state().applyAction('Erledigt', [{ itemId: b.id, before: { doneAt: undefined }, after: { doneAt: 5 } }], false);
    await state().updateSettings({ hideDone: true });
    const undoBefore = await undoLabels();
    expect(state().liftKeyboard(d.id)).toBe(true);
    expect(state().moveKeyboardLift('left')).toBe(true); // c2 → c1, Index 0
    expect(state().moveKeyboardLift('down')).toBe(true); // zwischen A und C – dort liegt das ausgeblendete B
    expect(order(W41, c1)).toEqual(['A', 'B', 'D', 'C']);
    expect(await state().dropKeyboardLift()).toBe(true);
    expect(state().toast?.text).toBe('Umkategorisiert');
    expect(await undoLabels()).toEqual([...undoBefore, 'Umkategorisiert']);
    const keys = (await getRepository().allItems()).filter((i) => i.week === W41 && i.columnId === c1).map((i) => i.sortKey);
    expect(new Set(keys).size).toBe(4);
    expect(order(W41, c1)).toEqual(['A', 'B', 'D', 'C']);
  });

  it('Anlegen beendet das Heben zuerst: der neue sortKey zählt gegen die echte Zelle, nicht gegen die Vorschau', async () => {
    const repo = getRepository();
    const c3 = state().columns[2].id;
    await repo.putItems([
      { id: 'zw-1', title: 'Y', columnId: c3, week: W41, sortKey: 'a5', createdAt: 1, updatedAt: 1 },
      { id: 'zw-2', title: 'Z', columnId: c3, week: W41, sortKey: 'a5', createdAt: 1, updatedAt: 1 },
    ]);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false });
    await state().init();
    state().liftKeyboard(d.id);
    state().moveKeyboardLift('right'); // c2 → c3
    state().moveKeyboardLift('down'); // zwischen die Zwillinge: die Vorschau nummeriert c3 nur im Speicher neu
    expect(state().items['zw-2'].sortKey).not.toBe('a5');

    const n = await state().createItem({ title: 'N', columnId: c3, week: W41 });
    expect(state().keyboardLift).toBeUndefined();
    expect(state().items[d.id]).toEqual(d);
    expect(state().items['zw-1'].sortKey).toBe('a5');
    expect(state().items['zw-2'].sortKey).toBe('a5');
    expect(n.sortKey > 'a5').toBe(true);
    expect(order(W41, c3)).toEqual(['Y', 'Z', 'N']);
    expect(state().toast?.text).toBe('Aufgabe angelegt'); // der Hinweis ist weg, kein Heben läuft weiter
    state().cancelKeyboardLift(); // ein späteres Esc ändert nichts mehr
    expect(order(W41, c3)).toEqual(['Y', 'Z', 'N']);
    expect((await repo.allItems()).find((i) => i.id === n.id)?.sortKey).toBe(n.sortKey);
  });

  it('Einstellungen, Spalten und Zeitbereiche beenden das Heben zuerst (Ursprung zurück); Dokumente nicht', async () => {
    const range = state().timeRanges[0];
    const writes: [string, () => Promise<unknown>][] = [
      ['updateSettings', () => state().updateSettings({ hideDone: false })],
      ['putColumn', () => state().putColumn({ ...state().columns[0], name: 'Umbenannt' })],
      ['putColumns', () => state().putColumns([{ ...state().columns[1], name: 'Auch umbenannt' }])],
      ['updateTimeRanges', () => state().updateTimeRanges([{ ...range, name: 'Früh' }], 'Zeitbereich geändert')],
      ['deleteTimeRange', () => state().deleteTimeRange(range.id)],
    ];
    for (const [name, write] of writes) {
      expect(state().liftKeyboard(b.id), name).toBe(true);
      state().moveKeyboardLift('right');
      expect(state().items[b.id].columnId, name).toBe(c2);
      await write();
      expect(state().keyboardLift, name).toBeUndefined();
      expect(state().items[b.id], name).toEqual(b);
    }
    // Autosave eines Dokuments läuft während des Hebens durch, ohne es zu beenden (r12c/p15b: saveDocumentText je Dokument)
    await state().createDocument({ id: 'doc-b', kind: 'document', title: 'Notiz', markdown: 'x', linkTo: b.id, quiet: true });
    state().liftKeyboard(b.id);
    state().moveKeyboardLift('right');
    expect(await state().saveDocumentText('doc-b', 'x weiter', state().docIndex.get('doc-b')?.updatedAt)).toEqual({ ok: true });
    expect(state().keyboardLift?.itemId).toBe(b.id);
  });
});

describe('Strg/Cmd+Shift+Pfeil ohne Heben (nudgeItem)', () => {
  let c1: string;
  let c2: string;
  let item: Item;

  beforeEach(async () => {
    await freshStore();
    [c1, c2] = state().columns.map((col) => col.id);
    item = await state().createItem({ title: 'A', columnId: c1, week: W41 });
    state().dismissToast();
  });

  it('Woche ±1 und Nachbarspalte, jeweils ans Ende der Zielzelle, mit Undo-Eintrag und Toast', async () => {
    await state().createItem({ title: 'Ziel', columnId: c2, week: W41 });
    expect(await state().nudgeItem(item.id, 'right')).toBe(true);
    expect(state().toast?.text).toBe('Umkategorisiert');
    expect(order(W41, c2)).toEqual(['Ziel', 'A']);
    expect(await state().nudgeItem(item.id, 'weekDown')).toBe(true);
    expect(state().toast?.text).toBe('In KW 42 verschoben');
    expect(state().items[item.id].week).toBe(W42);
    expect(await state().nudgeItem(item.id, 'left')).toBe(true);
    expect(state().items[item.id].columnId).toBe(c1);
    expect(await state().nudgeItem(item.id, 'left')).toBe(false); // am Rand: nichts
  });

  it('ausgeblendete Quellspalte: nichts tun (kein Sprung in eine beliebige Spalte, auch keine Woche)', async () => {
    await state().toggleHiddenColumn(c1);
    const undoBefore = await undoLabels();
    for (const dir of ['right', 'left', 'weekUp', 'weekDown'] as const) expect(await state().nudgeItem(item.id, dir)).toBe(false);
    expect(state().items[item.id]).toEqual(item);
    expect(await undoLabels()).toEqual(undoBefore);
  });
});
