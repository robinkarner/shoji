// The menu „Ansicht“ of every page (r13-gk3; Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite
// einfach ändert, ganz rechts“, „Dann hast du einfach Ansicht bearbeiten, dieses Feld ganz nach links geschoben, ohne Grund“;
// docs/runde13/n187/SPEZ.md §3, R5-E3). Pure TypeScript, deterministic: which rows each page's menu shows, its head, its name and
// whether its dot shows. One menu per page behind one bare symbol button at the right of the bar (Topbar MenuButton); the head
// „ANSICHT · <Seite>“ is its only reference to the page.
// The rows (SPEZ §3.2): the calendar „Erledigte anzeigen“ (a switch with the number of done items) · ─ · Details-Seite Links |
// Rechts · ─ · Spalten (a switch per column) · ─ · „Zeitbereiche bearbeiten …“ (only in the mode Zeitbereiche); the week board
// „Spalten bearbeiten …“ (from 768 px; starts the mode with „Fertig“ in the bar) · at the touch „Mehrere auswählen“ · ─ ·
// „Erledigte anzeigen“ · „Kurznotizen im Kasterl“ · ─ · Details-Seite · ─ · Spalten; the pinboard (phone: first „Pinnwand ·
// <Name> ›“, the pinboards as a submenu) „Als Liste zeigen“ · „Alles zeigen“ · at the touch „Mehrere auswählen“ · „Alle auswählen“
// (r14-pt, E61) · ─ · Details-Seite · cards without a target when there are any; the Markdown editor „Markdown importieren …“; the day
// plan (r14-tp2, TP-E11; before: none, its button disabled – still so with DAYPLAN_LIVE false) the board's rows without its commands,
// the columns under „Spalten · alle Ansichten“. Below 768 px the details are a page: no „Details-Seite“.
// The dot says „something is hidden“: done items or a column (board and calendar).
// History: r13-u13 (U13, U-E15) built the menu „Ansicht ▾“ of board and calendar (done items, columns), r13-g32 added „Kurznotizen
// im Kasterl“ (board), r13-kl1 the side of the details as a group „Details“ with „Links“ and „Rechts“, r13-kz1 the same group in the
// pinboard's menu. Überholt durch N187 (r13-gk3): die Gruppe „Details“ mit Kopf und zwei Zeilen (jetzt eine Zeile „Details-Seite“
// mit dem kleinen Umschalter „Links | Rechts“, SPEZ §3.1), „Kurznotizen“ als eigene Gruppe nach einer Linie (jetzt in der Gruppe der
// Erledigten, wie die Attrappe), das Menü nur an Board und Kalender und „Bearbeiten“, „Auswählen“, „Liste“, „Importieren“ und der
// Regler „Zeitbereiche bearbeiten“ als eigene Knöpfe in Kopfzeile oder Kalenderkopf.

import { DAYPLAN_LIVE } from '../dayplan/stage';
import { ACTION_NAMES } from '../domain/menuText';
import { byOrderThenId } from '../domain/order';
import type { Column, Id, ViewKey } from '../domain/types';
import type { SideEdge } from './breakpoints';
import { CARD_NOTES_LABEL } from './cardNote';
import { PANEL_SIDE_TITLE, SIDE_LABEL } from './panelSide';
import { textWidth } from './textWidth';

/** The button's accessible name and the menu's name. */
export const VIEW_MENU_LABEL = 'Ansicht';
/**
 * r14-gf17 (GF17 requirement 6, Konsistenz K15): how hints name the way to the menu – its button is a bare symbol at the right of
 * the bar since r13-gk3, so „Ansicht ▾“ (a chip with text, overruled) is nothing a person can find. Sammelrunde Los 1.0.1
 * (R14-GF17-G6): the bar shows no word „Ansicht“ there, only the symbol of sliders – the hint names it.
 */
export const VIEW_MENU_WAY = `Menü „${VIEW_MENU_LABEL}“ hinter dem Reglersymbol rechts oben`;
/** The text of the done row (the setting is `hideDone`: shown = !hideDone). */
export const DONE_ROW_LABEL = 'Erledigte anzeigen';
/** The head of the columns' group. */
export const COLUMNS_TITLE = 'Spalten';
/** r14-kr3 (E58): the calendar's head of the same group – hiding a column here hides it in every view. */
export const COLUMNS_TITLE_EVERYWHERE = 'Spalten · alle Ansichten';
/**
 * r14-kr3 (E58): what a hidden column's row says while the calendar shows its elements all the same („trotzdem zeigen“) – instead of
 * a check that contradicts the picture; the short word where the long ones do not fit beside the column's name.
 */
export const SHOWN_HERE = { long: 'im Kalender gezeigt', short: 'gezeigt' } as const;
/** The row of the side of the details (its switch says „Links | Rechts“). */
export const PANEL_SIDE_ROW_LABEL = 'Details-Seite';

/** The texts of the commands in the menus (SPEZ §3.2). */
export const VIEW_MENU_TEXT = {
  editColumns: 'Spalten bearbeiten …',
  selectMany: 'Mehrere auswählen',
  selectManyEnd: 'Mehrere auswählen beenden',
  /** r14-pt (E61): every card of the pinboard. */
  selectAll: ACTION_NAMES.chooseAll,
  editRanges: 'Zeitbereiche bearbeiten …',
  list: 'Als Liste zeigen',
  fit: 'Alles zeigen',
  import: 'Markdown importieren …',
  /** Nachbesserung r14-hw (R14-HW-B2): the board's week picker – the corner's „Woche wählen“, also while „Aktuelle KW“ stands there. */
  pickWeek: 'Woche wählen …',
} as const;

/**
 * The pages with a menu; the photos page (r14-ph) has none yet (the button stays, disabled, SPEZ §3.1). r14-tp2 (TP-E11): the day
 * plan has one while it is live (DAYPLAN_LIVE); the page of 1.0 keeps the disabled button.
 */
export type ViewMenuPage = Exclude<ViewKey, 'photos'>;

/** Does `view` have a menu „Ansicht“? (One switch over every view: a new view must say it.) */
export function hasViewMenu(view: ViewKey): view is ViewMenuPage {
  switch (view) {
    case 'dayplan':
      return DAYPLAN_LIVE;
    case 'photos':
      return false;
    case 'calendar':
    case 'board':
    case 'canvas':
    case 'library':
      return true;
  }
}

/** The head of the menu: „Ansicht · <Seite>“ (drawn in capitals, SPEZ §3.1). */
export function viewMenuHead(viewName: string): string {
  return `${VIEW_MENU_LABEL} · ${viewName}`;
}

export type ViewMenuCommand = 'editColumns' | 'selectMany' | 'selectAll' | 'pickWeek' | 'editRanges' | 'fit' | 'import' | 'orphans';

export type ViewMenuRow =
  /** A command: it closes the menu and acts (`enabled` false: shown dimmed, without a press). */
  | { kind: 'command'; key: ViewMenuCommand; label: string; hint?: string; enabled: boolean; ruleBefore: boolean }
  /**
   * Done items shown (`on`) or hidden; `count` = the done items the setting concerns (the board's weeks, columns not hidden; r14-kr3,
   * E58: in the calendar those of the period it shows – doneInCalendar).
   */
  | { kind: 'done'; key: 'done'; label: string; name: string; count: number; on: boolean; ruleBefore: boolean }
  /** r13-g32: „Kurznotizen im Kasterl“ on or off (board only). */
  | { kind: 'cardNotes'; key: 'cardNotes'; label: string; on: boolean; ruleBefore: boolean }
  /** The side of this view's details: one row with the switch „Links | Rechts“ (exactly one chosen). */
  | { kind: 'panelSide'; key: 'panelSide'; label: string; edge: SideEdge; ruleBefore: boolean }
  /**
   * r14-ka1 (requirement 5): the calendar's grid – one row with the switch „Zeitbereiche | Stunden“ (exactly one chosen), in the
   * phone's operation where the head has no room for it.
   */
  | { kind: 'calendarMode'; key: 'calendarMode'; label: string; ranges: boolean; ruleBefore: boolean }
  /** The head „Spalten“ after a rule. */
  | { kind: 'title'; key: 'columns'; label: string; ruleBefore: boolean }
  /**
   * A column: shown (`on`) or hidden; `last` = the last shown one, which stays (the store keeps it; the row is dimmed). `note`
   * (r14-kr3, E58): hidden, but the calendar shows its elements all the same (SHOWN_HERE), quietly on the right.
   */
  | { kind: 'column'; key: string; id: Id; label: string; name: string; colorKey: Column['colorKey']; on: boolean; last: boolean; note?: string }
  /** The pinboard as a list (a switch). */
  | { kind: 'list'; key: 'list'; label: string; on: boolean; ruleBefore: boolean }
  /**
   * The phone's pinboard with the pinboards as a submenu (choose, new, rename, delete): „Pinnwand“ and, quietly on the right, the
   * one shown (`value`; R13-GK3-G7, SPEZ §3.2 – before one line „Pinnwand · <Name>“); `name` is the row's and submenu's name.
   */
  | { kind: 'pinboards'; key: 'pinboards'; label: string; value: string; name: string };

export interface ColumnsMenuInput {
  hideDone: boolean;
  doneCount: number;
  columns: readonly Pick<Column, 'id' | 'name' | 'colorKey' | 'order'>[];
  hiddenColumnIds: readonly Id[];
  /** r13-g32: the device's choice „Kurznotizen im Kasterl“ – given by the board (its row shows), absent in the calendar (none). */
  cardNotes?: boolean;
  /** The side of this view's details – given from 768 px on (its row shows), else absent (the details are a page). */
  panelSide?: SideEdge;
}

/** Accessible name of the done row: its text and, while there are any, how many done items it concerns. */
export function doneRowName(count: number): string {
  return count > 0 ? `${DONE_ROW_LABEL}, ${count} ${count === 1 ? 'erledigtes' : 'erledigte'}` : DONE_ROW_LABEL;
}

/** Accessible name of a column's row (its state is aria-checked); the last shown one says why it cannot be hidden. */
export function columnRowName(name: string, last: boolean): string {
  return last ? `Spalte ${name} – letzte sichtbare, bleibt eingeblendet` : `Spalte ${name}`;
}

/** Accessible name of one side of the switch: „Details links“ / „Details rechts“; its state is aria-checked. */
export function panelSideRowName(edge: SideEdge): string {
  return `${PANEL_SIDE_TITLE} ${SIDE_LABEL[edge].toLowerCase()}`;
}

/** The row „Details-Seite“ with its switch (after a rule when other rows stand before it). */
function panelSideRow(edge: SideEdge, ruleBefore: boolean): ViewMenuRow {
  return { kind: 'panelSide', key: 'panelSide', label: PANEL_SIDE_ROW_LABEL, edge, ruleBefore };
}

/**
 * The rows board and calendar share: done items, the short notes in the cards (board only, same group), the side of the details
 * (from 768 px), then the columns in their board order. `ruleBefore`: a rule above the first row (other rows stand before it).
 */
export function viewMenuRows(input: ColumnsMenuInput, ruleBefore = false): ViewMenuRow[] {
  const hidden = new Set(input.hiddenColumnIds);
  const columns = [...input.columns].sort(byOrderThenId);
  const shown = columns.filter((c) => !hidden.has(c.id)).length;
  const rows: ViewMenuRow[] = [{ kind: 'done', key: 'done', label: DONE_ROW_LABEL, name: doneRowName(input.doneCount), count: input.doneCount, on: !input.hideDone, ruleBefore }];
  if (input.cardNotes !== undefined) rows.push({ kind: 'cardNotes', key: 'cardNotes', label: CARD_NOTES_LABEL, on: input.cardNotes, ruleBefore: false });
  if (input.panelSide !== undefined) rows.push(panelSideRow(input.panelSide, true));
  rows.push({ kind: 'title', key: 'columns', label: COLUMNS_TITLE, ruleBefore: true });
  for (const c of columns) {
    const on = !hidden.has(c.id);
    const last = on && shown <= 1;
    rows.push({ kind: 'column', key: `column:${c.id}`, id: c.id, label: c.name, name: columnRowName(c.name, last), colorKey: c.colorKey, on, last });
  }
  return rows;
}

export interface BoardMenuInput extends ColumnsMenuInput {
  /** „Spalten bearbeiten …“ (from 768 px: the phone's board has no column heads to edit). */
  editColumns: boolean;
  /** At the touch: „Mehrere auswählen“ – `on` while the mode runs (the row then ends it). Absent with a mouse. */
  selectMany?: { on: boolean };
  /**
   * Nachbesserung r14-hw (R14-HW-B2; Robin N222 „Funktionen überall gleich“, N215-7 „Das ist ja logisch oben im Menü“): „Woche
   * wählen …“ from 768 px – the corner's week picker, reachable also while „Aktuelle KW“ stands in the place of „WOCHE“ (after
   * every jump). The phone's head has its title for it (absent there).
   */
  pickWeek?: boolean;
}

/** The week board's menu (SPEZ §3.2). */
export function boardMenuRows(input: BoardMenuInput): ViewMenuRow[] {
  const head: ViewMenuRow[] = [];
  if (input.editColumns) head.push({ kind: 'command', key: 'editColumns', label: VIEW_MENU_TEXT.editColumns, enabled: true, ruleBefore: false });
  if (input.selectMany) head.push({ kind: 'command', key: 'selectMany', label: input.selectMany.on ? VIEW_MENU_TEXT.selectManyEnd : VIEW_MENU_TEXT.selectMany, enabled: true, ruleBefore: false });
  if (input.pickWeek) head.push({ kind: 'command', key: 'pickWeek', label: VIEW_MENU_TEXT.pickWeek, enabled: true, ruleBefore: false });
  return [...head, ...viewMenuRows(input, head.length > 0)];
}

export interface CalendarMenuInput extends Omit<ColumnsMenuInput, 'cardNotes'> {
  /** The calendar shows its time ranges: „Zeitbereiche bearbeiten …“ at the end (none in the mode Stunden). */
  rangesMode: boolean;
  /**
   * r14-ka1 (requirement 5, E14): the switch „Zeitbereiche | Stunden“ as the menu's first row – in the phone's operation always
   * (its head has the three views and the pair yields first: phoneHeadModes; across it joins the bar's one row).
   */
  modes?: boolean;
  /** r14-kr3 (E58): „trotzdem zeigen“ is on – the hidden columns' rows say so in this room (shownHereNote); absent: they are not shown. */
  hiddenShown?: NoteRoom;
}

/** The row label of the grid's switch (r14-ka1). */
export const CALENDAR_MODE_ROW_LABEL = 'Raster';

/** r14-kr3 (E58): a row's width for words (without a check) and the gap between its name and its note, px. */
export interface NoteRoom {
  room: number;
  gap: number;
  /** The note's font size (the name's is the table's 14). */
  size: number;
}

/**
 * r14-kr3 (E58): what the rows of the hidden columns (`names`) say while the calendar shows them all the same – one form per menu
 * (Sammelrunde Los 1.0.2-D, R14-KR3-L1): the long words where they stand whole beside every name, else the short one in every row.
 * Beside a name too long even for that the name ends in „…“, the word stays whole (ContextMenu `valueSmall`, R14-KR3-B3).
 */
export function shownHereNote(names: readonly string[], { room, gap, size }: NoteRoom): string {
  const words = gap + textWidth(SHOWN_HERE.long, 'medium', size);
  return names.every((name) => textWidth(name, 'medium') + words <= room) ? SHOWN_HERE.long : SHOWN_HERE.short;
}

/**
 * The calendar's menu (SPEZ §3.2; R13-GK2-B4 a: the head's slider became the last row). r14-kr3 (E58, SA-K10): the group says that a
 * column hides in every view; a hidden column has no check, and while the calendar shows it all the same its row says so.
 */
export function calendarMenuRows(input: CalendarMenuInput): ViewMenuRow[] {
  const head: ViewMenuRow[] = input.modes ? [{ kind: 'calendarMode', key: 'calendarMode', label: CALENDAR_MODE_ROW_LABEL, ranges: input.rangesMode, ruleBefore: false }] : [];
  const spoken = `, ${SHOWN_HERE.long}`;
  const all = [...head, ...viewMenuRows({ ...input, cardNotes: undefined }, head.length > 0)];
  const hidden = all.flatMap((row) => (row.kind === 'column' && !row.on ? [row.label] : []));
  const note = input.hiddenShown && shownHereNote(hidden, input.hiddenShown);
  const rows = all.map((row): ViewMenuRow => {
    if (row.kind === 'title') return { ...row, label: COLUMNS_TITLE_EVERYWHERE };
    if (row.kind === 'column' && !row.on && note) return { ...row, note, name: row.name + spoken };
    return row;
  });
  if (input.rangesMode) rows.push({ kind: 'command', key: 'editRanges', label: VIEW_MENU_TEXT.editRanges, enabled: true, ruleBefore: true });
  return rows;
}

/** r14-tp2 (TP-E11): the day plan's menu – the board's rows; `doneCount` the done ones of the shown day. */
export interface DayplanMenuInput extends ColumnsMenuInput {
  /** The device's choice „Kurznotizen im Kasterl“ – the same setting as on the board (its row always shows). */
  cardNotes: boolean;
}

/**
 * r14-tp2 (TP-E11): the day plan's menu – „Erledigte anzeigen“ (the same setting as everywhere; the number: the done ones of the
 * shown day), „Kurznotizen im Kasterl“ (the board's), „Details-Seite“ (from 768 px), the columns (the board's list) under the
 * calendar's head „Spalten · alle Ansichten“ (E58: hiding a column here hides it in every view). No other row.
 */
export function dayplanMenuRows(input: DayplanMenuInput): ViewMenuRow[] {
  return viewMenuRows(input).map((row) => (row.kind === 'title' ? { ...row, label: COLUMNS_TITLE_EVERYWHERE } : row));
}

export interface CanvasMenuInput {
  /** The pinboard's name: on the phone the first row opens the pinboards (absent from 768 px: an island holds them there). */
  pinboard?: string;
  listMode: boolean;
  /** At the touch: „Mehrere auswählen“ – `on` while the mode runs. Absent with a mouse. */
  selectMany?: { on: boolean };
  /** r14-pt (E61): „Alle auswählen“ – `some`: there are cards to choose; `hint` its key, with a keyboard. */
  selectAll: { some: boolean; hint?: string };
  /** The side of the pinboard's details – from 768 px on, else absent. */
  panelSide?: SideEdge;
  /** Cards whose target a sync removed (the last row offers to remove them all; none: no row). */
  orphans: number;
  /** The key that fits every card („Alles zeigen“), shown as the row's hint with a keyboard; absent: no hint. */
  fitKey?: string;
}

/** The text of the row with the pinboard's placeholders. */
export function orphanRowLabel(count: number): string {
  return `${count === 1 ? '1 Karte' : `${count} Karten`} ohne Ziel · Alle entfernen`;
}

/** The pinboard's menu (SPEZ §3.2, §6.1). In „Liste“ there is no view to fit and nothing to select on the surface. */
export function canvasMenuRows(input: CanvasMenuInput): ViewMenuRow[] {
  const rows: ViewMenuRow[] = [];
  if (input.pinboard !== undefined) rows.push({ kind: 'pinboards', key: 'pinboards', label: 'Pinnwand', value: input.pinboard, name: `Pinnwand · ${input.pinboard}` });
  rows.push({ kind: 'list', key: 'list', label: VIEW_MENU_TEXT.list, on: input.listMode, ruleBefore: rows.length > 0 });
  rows.push({ kind: 'command', key: 'fit', label: VIEW_MENU_TEXT.fit, hint: input.fitKey, enabled: !input.listMode, ruleBefore: false });
  if (input.selectMany) {
    const on = input.selectMany.on;
    rows.push({ kind: 'command', key: 'selectMany', label: on ? VIEW_MENU_TEXT.selectManyEnd : VIEW_MENU_TEXT.selectMany, enabled: on || !input.listMode, ruleBefore: false });
  }
  rows.push({ kind: 'command', key: 'selectAll', label: VIEW_MENU_TEXT.selectAll, hint: input.selectAll.hint, enabled: input.selectAll.some && !input.listMode, ruleBefore: false });
  if (input.panelSide !== undefined) rows.push(panelSideRow(input.panelSide, true));
  if (input.orphans > 0) rows.push({ kind: 'command', key: 'orphans', label: orphanRowLabel(input.orphans), enabled: true, ruleBefore: true });
  return rows;
}

/** The Markdown editor's menu: the import (SPEZ §3.2, §7 – „+ Neu ▾“ heads the file list). */
export function libraryMenuRows(): ViewMenuRow[] {
  return [{ kind: 'command', key: 'import', label: VIEW_MENU_TEXT.import, enabled: true, ruleBefore: false }];
}

/** Number of hidden columns that still exist (an id of a removed column hides nothing). */
export function hiddenColumnCount(columns: readonly Pick<Column, 'id'>[], hiddenColumnIds: readonly Id[]): number {
  if (hiddenColumnIds.length === 0) return 0;
  const hidden = new Set(hiddenColumnIds);
  return columns.filter((c) => hidden.has(c.id)).length;
}

/** The dot at the button: something is hidden – done items or at least one column. */
export function viewMenuDot(hideDone: boolean, hiddenColumns: number): boolean {
  return hideDone || hiddenColumns > 0;
}

/**
 * The button's accessible name and – while the dot shows – its tooltip: „Ansicht“, with what is hidden after a dash
 * („Ansicht – Erledigte und 2 Spalten ausgeblendet“). It starts with the menu's name (label in name, WCAG 2.5.3).
 */
export function viewMenuName(hideDone: boolean, hiddenColumns: number): string {
  const parts: string[] = [];
  if (hideDone) parts.push('Erledigte');
  if (hiddenColumns > 0) parts.push(`${hiddenColumns} ${hiddenColumns === 1 ? 'Spalte' : 'Spalten'}`);
  return parts.length ? `${VIEW_MENU_LABEL} – ${parts.join(' und ')} ausgeblendet` : VIEW_MENU_LABEL;
}
