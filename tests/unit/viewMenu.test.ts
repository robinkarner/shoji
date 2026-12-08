// r13-u13 (U13 requirements 1 and 2, U-E15; Robin N074 Frage 18 „Menü „Ansicht““): the rows of the menu „Ansicht ▾“, its name and
// its dot – core/layout/viewMenu. Every switch of the bar before stays reachable: done items and every column (criterion a).
// r13-kl1 (KL1-E2, requirement 5): the side of the details before the columns – since r13-gk3 one row „Details-Seite“ with its
// switch (SPEZ N187 §3.1). r13-kz1 (requirement 3): the same row in the pinboard's menu. r13-gk3: the menu of every page (§3.2).

import { describe, expect, it } from 'vitest';
import { DAYPLAN_LIVE } from '../../src/core/dayplan/stage';

import { CARD_NOTES_LABEL } from '../../src/core/layout/cardNote';
import {
  boardMenuRows,
  calendarMenuRows,
  canvasMenuRows,
  columnRowName,
  dayplanMenuRows,
  doneRowName,
  hasViewMenu,
  hiddenColumnCount,
  libraryMenuRows,
  type NoteRoom,
  panelSideRowName,
  shownHereNote,
  VIEW_MENU_LABEL,
  viewMenuDot,
  viewMenuHead,
  viewMenuName,
  viewMenuRows,
  VIEW_MENU_WAY,
} from '../../src/core/layout/viewMenu';

const COLUMNS = [
  { id: 'c3', name: 'Haushalt', colorKey: 'olive', order: 3 },
  { id: 'c1', name: 'Sport', colorKey: 'green', order: 1 },
  { id: 'c2', name: 'Freunde und Unternehmungen', colorKey: 'violet', order: 2 },
] as const;

describe('viewMenuRows', () => {
  it('„Erledigte anzeigen“ first (on = shown), then the head „Spalten“ after a rule and every column in its board order', () => {
    const rows = viewMenuRows({ hideDone: false, doneCount: 7, columns: COLUMNS, hiddenColumnIds: ['c3'] });
    expect(rows.map((r) => r.kind)).toEqual(['done', 'title', 'column', 'column', 'column']);
    expect(rows[0]).toMatchObject({ label: 'Erledigte anzeigen', count: 7, on: true, name: 'Erledigte anzeigen, 7 erledigte' });
    expect(rows[1]).toMatchObject({ label: 'Spalten', ruleBefore: true });
    expect(rows.slice(2).map((r) => (r.kind === 'column' ? [r.label, r.on, r.last] : null))).toEqual([
      ['Sport', true, false],
      ['Freunde und Unternehmungen', true, false],
      ['Haushalt', false, false],
    ]);
  });

  it('hidden done items: the row is off; its number stays (it says what the switch concerns)', () => {
    const [done] = viewMenuRows({ hideDone: true, doneCount: 1, columns: COLUMNS, hiddenColumnIds: [] });
    expect(done).toMatchObject({ on: false, count: 1, name: 'Erledigte anzeigen, 1 erledigtes' });
  });

  it('the last shown column is marked: it stays (its name says so)', () => {
    const rows = viewMenuRows({ hideDone: false, doneCount: 0, columns: COLUMNS, hiddenColumnIds: ['c1', 'c3'] });
    const shown = rows.filter((r) => r.kind === 'column' && r.on);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ label: 'Freunde und Unternehmungen', last: true, name: 'Spalte Freunde und Unternehmungen – letzte sichtbare, bleibt eingeblendet' });
    expect(rows.filter((r) => r.kind === 'column' && r.last)).toHaveLength(1);
  });

  it('no columns: the done row and the head only', () => {
    expect(viewMenuRows({ hideDone: false, doneCount: 0, columns: [], hiddenColumnIds: [] }).map((r) => r.kind)).toEqual(['done', 'title']);
  });

  it('r13-g32/gk3: with `cardNotes` (the board) „Kurznotizen im Kasterl“ follows the done row in its group (no rule, SPEZ N187 §3.2), on or off', () => {
    for (const on of [false, true]) {
      const rows = viewMenuRows({ hideDone: false, doneCount: 2, columns: COLUMNS, hiddenColumnIds: [], cardNotes: on });
      expect(rows.map((r) => r.kind)).toEqual(['done', 'cardNotes', 'title', 'column', 'column', 'column']);
      expect(rows[1]).toEqual({ kind: 'cardNotes', key: 'cardNotes', label: CARD_NOTES_LABEL, on, ruleBefore: false });
      expect(rows[2]).toMatchObject({ kind: 'title', ruleBefore: true });
    }
    // r14-bg (E31, N237; L-78: before „Kurznotizen im Kasterl“)
    expect(CARD_NOTES_LABEL).toBe('Kurznotizen im Element');
  });

  it('r13-g32: without `cardNotes` (the calendar) no such row – the rows as before', () => {
    const without = viewMenuRows({ hideDone: true, doneCount: 1, columns: COLUMNS, hiddenColumnIds: ['c2'] });
    expect(without.map((r) => r.kind)).toEqual(['done', 'title', 'column', 'column', 'column']);
    expect(without.some((r) => r.kind === 'cardNotes')).toBe(false);
    const withIt = viewMenuRows({ hideDone: true, doneCount: 1, columns: COLUMNS, hiddenColumnIds: ['c2'], cardNotes: true });
    expect(withIt.filter((r) => r.kind !== 'cardNotes')).toEqual(without);
  });

  it('r13-kl1/gk3: with `panelSide` (from 768 px) one row „Details-Seite“ after a rule, before the columns – its switch shows the side (SPEZ N187 §3.1)', () => {
    for (const edge of ['left', 'right'] as const) {
      // the board (with its short notes) and the calendar (without)
      for (const cardNotes of [false, undefined]) {
        const rows = viewMenuRows({ hideDone: false, doneCount: 0, columns: COLUMNS, hiddenColumnIds: [], cardNotes, panelSide: edge });
        const kinds = rows.map((r) => r.kind);
        expect(kinds).toEqual([...(cardNotes === undefined ? ['done'] : ['done', 'cardNotes']), 'panelSide', 'title', 'column', 'column', 'column']);
        expect(rows.find((r) => r.kind === 'panelSide')).toEqual({ kind: 'panelSide', key: 'panelSide', label: 'Details-Seite', edge, ruleBefore: true });
        expect(rows.find((r) => r.key === 'columns')).toMatchObject({ kind: 'title', ruleBefore: true });
      }
    }
    // the switch's two segments keep the names of the two rows before (specs and screen readers)
    expect(panelSideRowName('left')).toBe('Details links');
    expect(panelSideRowName('right')).toBe('Details rechts');
  });

  it('r13-kl1: without `panelSide` (below 768 px) no group – the rows as before; the group hides nothing (dot and name unchanged)', () => {
    const without = viewMenuRows({ hideDone: true, doneCount: 1, columns: COLUMNS, hiddenColumnIds: ['c2'], cardNotes: true });
    expect(without.some((r) => r.kind === 'panelSide' || r.key === 'panelSide')).toBe(false);
    const withIt = viewMenuRows({ hideDone: true, doneCount: 1, columns: COLUMNS, hiddenColumnIds: ['c2'], cardNotes: true, panelSide: 'left' });
    expect(withIt.filter((r) => r.kind !== 'panelSide' && r.key !== 'panelSide')).toEqual(without);
    // the dot and the name take only done items and hidden columns – the side is no input of theirs
    expect(viewMenuDot(false, 0)).toBe(false);
    expect(viewMenuName(true, 1)).toBe('Ansicht – Erledigte und 1 Spalte ausgeblendet');
  });

  it('r13-g32: the short notes hide nothing – the dot and the name count only done items and columns', () => {
    expect(viewMenuDot(false, 0)).toBe(false);
    expect(viewMenuName(false, 0)).toBe(VIEW_MENU_LABEL);
  });

  it('r13-kz1/gk3: the pinboard`s menu carries the same row „Details-Seite“ as board and calendar', () => {
    for (const edge of ['left', 'right'] as const) {
      const pinboard = canvasMenuRows({ listMode: false, selectAll: { some: true }, panelSide: edge, orphans: 0 }).filter((r) => r.kind === 'panelSide');
      const board = viewMenuRows({ hideDone: false, doneCount: 0, columns: COLUMNS, hiddenColumnIds: [], panelSide: edge }).filter((r) => r.kind === 'panelSide');
      expect(pinboard).toEqual(board);
    }
  });
});

// r13-gk3 (Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite einfach ändert, ganz rechts“; SPEZ N187
// §3.2, R5-E3): the menu of every page
describe('the menu „Ansicht“ of each page (SPEZ N187 §3.2)', () => {
  const base = { hideDone: false, doneCount: 3, columns: COLUMNS, hiddenColumnIds: [] };
  const labels = (rows: { kind: string; label?: string; key: string }[]) => rows.map((r) => (r.kind === 'column' ? 'column' : (r.label ?? r.key)));

  it('R14-GF17-G6 (r14-bg requirement 4): the hints name the way to the menu by what the bar shows – the symbol of sliders', () => {
    // the bar shows no word „Ansicht“ there (r13-gk3: a bare symbol); Sammelrunde Los 1.0.1 set the words, r14-bg keeps them
    expect(VIEW_MENU_WAY).toBe('Menü „Ansicht“ hinter dem Reglersymbol rechts oben');
    expect(VIEW_MENU_WAY).toContain(`„${VIEW_MENU_LABEL}“`);
  });

  // r14-tp2 (TP-E11, L-78 with N291 „einfügen in das Gesamtkonzept“; before: „every view but the day plan“)
  it('every view but the photos page has a menu, the day plan only while it is live (TP-E2); the head says „Ansicht · <Seite>“', () => {
    expect(hasViewMenu('photos')).toBe(false);
    for (const v of ['calendar', 'board', 'canvas', 'library'] as const) expect(hasViewMenu(v)).toBe(true);
    expect(hasViewMenu('dayplan')).toBe(DAYPLAN_LIVE);
    expect(viewMenuHead('Kalender')).toBe('Ansicht · Kalender');
  });

  it('r14-tp2 (TP-E11): the day plan – done items with the day’s count, the short notes, the side, the columns under „Spalten · alle Ansichten“; nothing else', () => {
    const wide = dayplanMenuRows({ ...base, cardNotes: false, panelSide: 'right' });
    expect(labels(wide)).toEqual(['Erledigte anzeigen', 'Kurznotizen im Element', 'Details-Seite', 'Spalten · alle Ansichten', 'column', 'column', 'column']);
    expect(wide[0]).toMatchObject({ kind: 'done', count: 3, on: true, ruleBefore: false });
    expect(wide[1]).toMatchObject({ kind: 'cardNotes', on: false });
    expect(wide[2]).toMatchObject({ kind: 'panelSide', edge: 'right', ruleBefore: true });
    expect(wide.some((r) => r.kind === 'command')).toBe(false);
    // the phone: the details are a page – no „Details-Seite“
    const phone = dayplanMenuRows({ ...base, hideDone: true, cardNotes: true });
    expect(labels(phone)).toEqual(['Erledigte anzeigen', 'Kurznotizen im Element', 'Spalten · alle Ansichten', 'column', 'column', 'column']);
    expect(phone[0]).toMatchObject({ kind: 'done', on: false });
    // the board's own head stays „Spalten“
    expect(labels(boardMenuRows({ ...base, cardNotes: true, editColumns: false }))).toContain('Spalten');
  });

  it('the week board: „Spalten bearbeiten …“, at the touch „Mehrere auswählen“, a rule, done items with the short notes, the side, the columns', () => {
    const mouse = boardMenuRows({ ...base, cardNotes: true, panelSide: 'left', editColumns: true });
    expect(labels(mouse)).toEqual(['Spalten bearbeiten …', 'Erledigte anzeigen', 'Kurznotizen im Element', 'Details-Seite', 'Spalten', 'column', 'column', 'column']);
    expect(mouse[1]).toMatchObject({ kind: 'done', ruleBefore: true });
    const touch = boardMenuRows({ ...base, cardNotes: false, panelSide: 'right', editColumns: true, selectMany: { on: false } });
    expect(labels(touch).slice(0, 3)).toEqual(['Spalten bearbeiten …', 'Mehrere auswählen', 'Erledigte anzeigen']);
    expect(boardMenuRows({ ...base, cardNotes: false, editColumns: true, selectMany: { on: true } })[1]).toMatchObject({ label: 'Mehrere auswählen beenden' });
    // the phone: no column heads to edit, no side (the details are a page)
    const phone = boardMenuRows({ ...base, cardNotes: false, editColumns: false, selectMany: { on: false } });
    expect(labels(phone).slice(0, 2)).toEqual(['Mehrere auswählen', 'Erledigte anzeigen']);
    expect(phone.some((r) => r.kind === 'panelSide')).toBe(false);
    // the mouse without commands on the phone: done items first, no rule above them
    expect(boardMenuRows({ ...base, cardNotes: false, editColumns: false })[0]).toMatchObject({ kind: 'done', ruleBefore: false });
  });

  it('Nachbesserung r14-hw (R14-HW-B2, Robin N222): „Woche wählen …“ from 768 px after the modes, before the rule; not on the phone', () => {
    const mouse = boardMenuRows({ ...base, cardNotes: true, panelSide: 'left', editColumns: true, pickWeek: true });
    expect(labels(mouse).slice(0, 3)).toEqual(['Spalten bearbeiten …', 'Woche wählen …', 'Erledigte anzeigen']);
    expect(mouse[1]).toMatchObject({ kind: 'command', key: 'pickWeek', enabled: true, ruleBefore: false });
    expect(mouse[2]).toMatchObject({ kind: 'done', ruleBefore: true });
    const touch = boardMenuRows({ ...base, cardNotes: false, panelSide: 'right', editColumns: true, selectMany: { on: false }, pickWeek: true });
    expect(labels(touch).slice(0, 4)).toEqual(['Spalten bearbeiten …', 'Mehrere auswählen', 'Woche wählen …', 'Erledigte anzeigen']);
    // the phone: the week title in its head is the way (E43) – no row
    const phone = boardMenuRows({ ...base, cardNotes: false, editColumns: false, selectMany: { on: false }, pickWeek: false });
    expect(phone.some((r) => r.kind === 'command' && r.key === 'pickWeek')).toBe(false);
  });

  it('the calendar: done items, the side, the columns and – only in the mode Zeitbereiche – „Zeitbereiche bearbeiten …“ last (R13-GK2-B4 a)', () => {
    const ranges = calendarMenuRows({ ...base, panelSide: 'right', rangesMode: true });
    // r14-kr3 (E58, L-78; before „Spalten“): the calendar's head of the group says that a column hides in every view
    expect(labels(ranges)).toEqual(['Erledigte anzeigen', 'Details-Seite', 'Spalten · alle Ansichten', 'column', 'column', 'column', 'Zeitbereiche bearbeiten …']);
    expect(ranges.at(-1)).toMatchObject({ kind: 'command', key: 'editRanges', ruleBefore: true, enabled: true });
    expect(labels(calendarMenuRows({ ...base, rangesMode: false }))).toEqual(['Erledigte anzeigen', 'Spalten · alle Ansichten', 'column', 'column', 'column']);
  });

  // r14-kr3 (E58, SA-K10): a hidden column's row has no check; while the calendar shows its elements all the same („trotzdem
  // zeigen“), the row says so instead of contradicting the picture
  it('the calendar`s columns: checked = shown; hidden without a check; hidden and shown all the same: „im Kalender gezeigt“', () => {
    const rowsOf = (hiddenShown?: NoteRoom) => calendarMenuRows({ ...base, hiddenColumnIds: ['c2'], rangesMode: false, hiddenShown }).flatMap((r) => (r.kind === 'column' ? [[r.label, r.on, r.note, r.name]] : []));
    expect(rowsOf()).toEqual([
      ['Sport', true, undefined, 'Spalte Sport'],
      ['Freunde und Unternehmungen', false, undefined, 'Spalte Freunde und Unternehmungen'],
      ['Haushalt', true, undefined, 'Spalte Haushalt'],
    ]);
    expect(rowsOf({ room: 400, gap: 10, size: 12 })).toEqual([
      ['Sport', true, undefined, 'Spalte Sport'],
      ['Freunde und Unternehmungen', false, 'im Kalender gezeigt', 'Spalte Freunde und Unternehmungen, im Kalender gezeigt'],
      ['Haushalt', true, undefined, 'Spalte Haushalt'],
    ]);
    // the short word says the same to assistive technology
    expect(rowsOf({ room: 258, gap: 10, size: 12 })[1]).toEqual(['Freunde und Unternehmungen', false, 'gezeigt', 'Spalte Freunde und Unternehmungen, im Kalender gezeigt']);
    // the week board's rows stay as they are
    expect(boardMenuRows({ ...base, hiddenColumnIds: ['c2'], editColumns: false }).some((r) => r.kind === 'column' && r.note !== undefined)).toBe(false);
  });

  // Sammelrunde Los 1.0.2-D (R14-KR3-L1, L-78: until then each row chose for itself – two forms in one menu)
  it('one form per menu: „im Kalender gezeigt“ where it stands whole beside every name, else „gezeigt“ in every row', () => {
    // the menu's room for words at 320 px (ViewMenu noteRoom): 258 with a mouse, 256 on the phone
    const phone: NoteRoom = { room: 256, gap: 10, size: 12 };
    expect(shownHereNote(['Sport', 'Familie & Freunde', 'Interessen/Projekte'], phone)).toBe('im Kalender gezeigt');
    expect(shownHereNote(['Sport', 'Freunde und Unternehmungen'], phone)).toBe('gezeigt');
    // R14-KR3-B3, G1: 33 and 38 characters – no room for both; the row still says it (the name ends in „…“: kalender-menue-spalten)
    for (const name of ['Langfristige Planung und Vorsorge', 'Interessen, Projekte und Weiterbildung']) expect(shownHereNote(['Sport', name], phone), name).toBe('gezeigt');
    // in the menu: two hidden columns, one with a long name – both rows say the same, the spoken words stay long; a shown one does not count
    const notes = (hiddenColumnIds: string[]) => calendarMenuRows({ ...base, hiddenColumnIds, rangesMode: false, hiddenShown: phone }).flatMap((r) => (r.kind === 'column' && !r.on ? [[r.note, r.name]] : []));
    expect(notes(['c1', 'c2'])).toEqual([
      ['gezeigt', 'Spalte Sport, im Kalender gezeigt'],
      ['gezeigt', 'Spalte Freunde und Unternehmungen, im Kalender gezeigt'],
    ]);
    expect(notes(['c1'])).toEqual([['im Kalender gezeigt', 'Spalte Sport, im Kalender gezeigt']]);
  });

  // r14-ka1 (requirement 5): in the phone's operation the switch Zeitbereiche | Stunden stands first in the menu, always
  it('the calendar on the phone: „Raster“ with Zeitbereiche | Stunden first, then the rest after a rule', () => {
    const phone = calendarMenuRows({ ...base, rangesMode: true, modes: true });
    expect(labels(phone)).toEqual(['Raster', 'Erledigte anzeigen', 'Spalten · alle Ansichten', 'column', 'column', 'column', 'Zeitbereiche bearbeiten …']);
    expect(phone[0]).toMatchObject({ kind: 'calendarMode', ranges: true, ruleBefore: false });
    expect(phone[1]).toMatchObject({ kind: 'done', ruleBefore: true });
    expect(calendarMenuRows({ ...base, rangesMode: false, modes: true })[0]).toMatchObject({ kind: 'calendarMode', ranges: false });
    expect(calendarMenuRows({ ...base, rangesMode: true }).some((r) => r.kind === 'calendarMode')).toBe(false);
  });

  // r14-pt (E61, L-78): „Alle auswählen“ in every width, with a mouse with its key; nothing to choose: dimmed
  it('the pinboard: „Als Liste zeigen“, „Alles zeigen“, at the touch „Mehrere auswählen“, „Alle auswählen“, the side, cards without a target; on the phone first the pinboards', () => {
    const selectAll = { some: true };
    const mouse = canvasMenuRows({ listMode: false, selectAll: { some: true, hint: 'Strg+A' }, panelSide: 'right', orphans: 0, fitKey: '1' });
    expect(labels(mouse)).toEqual(['Als Liste zeigen', 'Alles zeigen', 'Alle auswählen', 'Details-Seite']);
    expect(mouse[2]).toMatchObject({ kind: 'command', key: 'selectAll', hint: 'Strg+A', enabled: true, ruleBefore: false });
    expect(canvasMenuRows({ listMode: false, selectAll: { some: false }, orphans: 0 }).find((r) => r.key === 'selectAll')).toMatchObject({ enabled: false });
    const touch = canvasMenuRows({ listMode: false, selectMany: { on: false }, selectAll, panelSide: 'right', orphans: 2 });
    expect(labels(touch)).toEqual(['Als Liste zeigen', 'Alles zeigen', 'Mehrere auswählen', 'Alle auswählen', 'Details-Seite', '2 Karten ohne Ziel · Alle entfernen']);
    const phone = canvasMenuRows({ pinboard: 'Allgemein', listMode: false, selectMany: { on: false }, selectAll, orphans: 1 });
    expect(labels(phone)).toEqual(['Pinnwand', 'Als Liste zeigen', 'Alles zeigen', 'Mehrere auswählen', 'Alle auswählen', '1 Karte ohne Ziel · Alle entfernen']);
    // R13-GK3-G7: the name on the left, the shown pinboard quietly on the right; the row's name says both
    expect(phone[0]).toMatchObject({ kind: 'pinboards', label: 'Pinnwand', value: 'Allgemein', name: 'Pinnwand · Allgemein' });
    expect(phone[1]).toMatchObject({ kind: 'list', ruleBefore: true });
    // in „Liste“ there is no view to fit and nothing to select on the surface (a running choice can still end)
    const list = canvasMenuRows({ listMode: true, selectMany: { on: false }, selectAll, orphans: 0 });
    expect(list.find((r) => r.key === 'fit')).toMatchObject({ enabled: false });
    expect(list.find((r) => r.key === 'selectMany')).toMatchObject({ enabled: false });
    expect(list.find((r) => r.key === 'selectAll')).toMatchObject({ enabled: false });
    expect(canvasMenuRows({ listMode: true, selectMany: { on: true }, selectAll, orphans: 0 }).find((r) => r.key === 'selectMany')).toMatchObject({ enabled: true });
  });

  it('the Markdown editor: „Markdown importieren …“', () => {
    expect(labels(libraryMenuRows())).toEqual(['Markdown importieren …']);
  });
});

describe('names, count and dot', () => {
  it('the done row`s name carries its number (singular, plural), none at 0; a column`s name is „Spalte <Name>“', () => {
    expect(doneRowName(0)).toBe('Erledigte anzeigen');
    expect(doneRowName(1)).toBe('Erledigte anzeigen, 1 erledigtes');
    expect(doneRowName(12)).toBe('Erledigte anzeigen, 12 erledigte');
    expect(columnRowName('Sport', false)).toBe('Spalte Sport');
  });

  it('the dot: done items or a column hidden', () => {
    expect(viewMenuDot(false, 0)).toBe(false);
    expect(viewMenuDot(true, 0)).toBe(true);
    expect(viewMenuDot(false, 2)).toBe(true);
  });

  it('the button`s name starts with „Ansicht“ and says what is hidden', () => {
    expect(viewMenuName(false, 0)).toBe(VIEW_MENU_LABEL);
    expect(viewMenuName(true, 0)).toBe('Ansicht – Erledigte ausgeblendet');
    expect(viewMenuName(false, 1)).toBe('Ansicht – 1 Spalte ausgeblendet');
    expect(viewMenuName(true, 2)).toBe('Ansicht – Erledigte und 2 Spalten ausgeblendet');
    for (const [d, n] of [[false, 0], [true, 3]] as const) expect(viewMenuName(d, n).startsWith('Ansicht')).toBe(true);
  });

  it('hidden columns count only columns that exist (the id of a removed one hides nothing)', () => {
    expect(hiddenColumnCount(COLUMNS, [])).toBe(0);
    expect(hiddenColumnCount(COLUMNS, ['c1', 'gone'])).toBe(1);
  });
});
