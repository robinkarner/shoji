// The date picker's frame (r13-g26, G26-E3 and G26-E5): where the window stands and how its grid is cut. From 768 px it docks
// under its trigger (left-aligned, MENU_GAP below, kept MENU_EDGE inside the window, above the trigger when there is no room
// below), 280 px wide with the mouse and 376 px at the touch; below 768 px it is a sheet at the bottom edge (8 px around plus the
// safe area, as RangePopover); without a trigger (opened from a menu, G28) it stands in the middle. The grid has 8 columns – the
// ISO week and Monday to Sunday – of 32 px with the mouse and 44 px at the touch; when a narrow phone lacks the room for 8 × 44,
// first the inset gets smaller (11 → 4 px), then the week column (44 → 28 px; in day mode it is no target); the day cells keep
// 44 px down to a 360-px viewport and only shrink below it. The window's height is the same in every month (always six rows,
// G25-E2), so it is known before anything is drawn – no measuring round trip. Pure TypeScript, deterministic.
// r13-g27 (G27-E2 to G27-E4): above the month the text field with its preview line and the quick choices; their height is
// estimated from the chips' widths (an upper bound: the preview's second line is kept free), the window takes its content's
// height and stands by the edge that must not move – the top below its trigger, the bottom above it and as a sheet; the sheet
// rises over the on-screen keyboard, and on the phone the month folds away while the field has the focus.
// r13-g28 (G28-E2): without a trigger the window can be a dialog – a title and its text above the field, „Abbrechen“ below the
// month (`parts.dialog`, dialogRoom); as a sheet the dialog's title replaces the sheet's heading.
// r14-kw (KE6): the window „Springen zu“ (`parts.jump`, jumpPicker.ts) – its buttons in a grid, one line of words; as a sheet from
// 590 px as wide as the docked window and in the middle; on the phone across two columns, as high as the room (no scrolling).

import { isPhoneLayout } from './breakpoints';
import { JUMP_ACROSS_GAP, JUMP_ACROSS_PAD_X, JUMP_ACROSS_PAD_Y, JUMP_LEFT_WIDTH, JUMP_SHEET_FROM, JUMP_SHEET_MAX, type JumpCut, jumpCut, jumpLeftLeast } from './jumpPicker';
import { type AnchorRect, MENU_EDGE, MENU_GAP, sheetSpan } from './menuPlacement';

/** Docked width with the mouse: 8 × 32 + 2 × 11 + the border. */
export const DATE_PICKER_WIDTH_MOUSE = 280;
/** Docked width at the touch: 8 × 44 + 2 × 11 + the border. */
export const DATE_PICKER_WIDTH_TOUCH = 376;
/** Edge of a grid cell with the mouse and at the touch (D7). */
export const DATE_CELL_MOUSE = 32;
export const DATE_CELL_TOUCH = 44;
/** R14-KW-B2: the least day cell of the month beside the buttons at the touch (a finger; the mouse keeps DATE_CELL_MOUSE). */
export const JUMP_CELL_TOUCH_LEAST = 40;
/** The narrowest week column on a narrow phone. */
export const DATE_KW_MIN = 28;
/** Distance from the window's outer edge to the grid: at most (the room of a 390-px phone) and at least. */
export const DATE_INSET_MAX = 11;
export const DATE_INSET_MIN = 4;
/** The sheet's distance to the window's edges (as RangePopover's SHEET_INSET). */
export const DATE_SHEET_INSET = 8;
/** The frame's border (1 px all round). */
export const DATE_BORDER = 1;
/** The month head (‹ Oktober 2026 ›): the arrows' height, 32 with the mouse, 44 at the touch. */
export const DATE_HEAD_MOUSE = 32;
export const DATE_HEAD_TOUCH = 44;
/** Room between the month head and the weekday row. */
export const DATE_HEAD_GAP = 4;
/** The weekday row (KW Mo … So) above the grid. */
export const DATE_WEEKDAY_ROW = 20;
/** The sheet's heading (eyebrow „Beginn“) and its room below. */
export const DATE_TITLE_ROW = 16;
export const DATE_TITLE_GAP = 6;
/** Rows of the grid (G25-E2: always six). */
export const DATE_GRID_ROWS = 6;
/** r13-g27 (G27-E2, G27-E3): the text field above the month – the field's height (as `Field`: 40, 44 at the touch). */
export const DATE_FIELD_MOUSE = 40;
export const DATE_FIELD_TOUCH = 44;
/** Room between the field and its preview line. */
export const DATE_FIELD_GAP = 4;
/** One line of the preview (LINE.chip); a long error wraps to a second one, which the estimate keeps free. */
export const DATE_PREVIEW_LINE = 18;
export const DATE_PREVIEW_LINES_MAX = 2;
/**
 * The preview's room (R13-G27-B2): always both lines, in the estimate and as the line's own least height – a hint that wraps
 * („Kein Datum erkannt – …“ at 256 px) moves neither the field nor the month while typing.
 */
export const DATE_PREVIEW_HEIGHT = DATE_PREVIEW_LINES_MAX * DATE_PREVIEW_LINE;
/** Room between the preview and the quick choices, and below them before the month head. */
export const DATE_PREVIEW_GAP = 4;
export const DATE_QUICK_GAP = 8;
/**
 * A quick choice (Chip size 's'): its face 28 px high, the button 44 at the touch; 4 px between two of them (in a row and, with
 * the mouse, between rows) – with 6 „Heute · Morgen · Nächster Montag“ needed 258 of the 256 px and the start took three rows.
 */
export const DATE_CHIP_MOUSE = 28;
export const DATE_CHIP_GAP = 4;
/** A chip's width beyond its label: 8 px padding and the 1-px border on both sides (Chip size 's'). */
export const DATE_CHIP_PAD = 18;
/**
 * r13-g28 (G28-E2): the dialog the picker becomes without a trigger („Verschieben nach Woche“) – its title (LINE.control), the
 * room below it, a line of its text (LINE.chip), the room between its head and the field and above its foot, and the foot's
 * button („Abbrechen“: 32 px as ConfirmDialog's, 44 at the touch).
 */
export const DATE_DIALOG_TITLE_ROW = 20;
export const DATE_DIALOG_TITLE_GAP = 4;
export const DATE_DIALOG_TEXT_LINE = 18;
export const DATE_DIALOG_GAP = 10;
export const DATE_DIALOG_BUTTON_MOUSE = 32;

/** How the grid of a window of `width` is cut. */
export interface DatePickerGeometry {
  /** Outer width of the window, border included. */
  width: number;
  /** Padding inside the border, left and right: the grid stands in the middle. */
  padX: number;
  /** Padding inside the border, top and bottom. */
  padY: number;
  /** Width of the week column. */
  kw: number;
  /** Edge of a day cell. */
  cell: number;
  /** Height of the month head. */
  head: number;
  /** Height of the text field (r13-g27). */
  field: number;
  /** Height of a row of quick choices and the room between two rows (at the touch the 44-px buttons touch). */
  chip: number;
  chipRowGap: number;
  /** r13-g28: the dialog's button („Abbrechen“), 32 with the mouse, 44 at the touch. */
  button: number;
  /** r14-kw (KE6): the window „Springen zu“ – its buttons' grid and, on the phone across, its two columns. */
  jump?: JumpCut;
}

/** The room the content takes across (the grid: week column and seven days); the field and the quick choices take the same. */
export function contentWidth(g: Pick<DatePickerGeometry, 'kw' | 'cell'>): number {
  return g.kw + 7 * g.cell;
}

/** Rows a wrapping row of chips of these widths takes in `room` px with `gap` between two (flex-wrap, greedy as the browser). */
export function chipRows(widths: readonly number[], room: number, gap: number = DATE_CHIP_GAP): number {
  let rows = 0;
  let used = 0;
  for (const w of widths) {
    if (rows === 0 || used + gap + w > room) {
      rows += 1;
      used = w;
    } else used += gap + w;
  }
  return rows;
}

/** What the window holds besides the month (r13-g27): the text field with its preview, the quick choices, the month itself. */
export interface DatePickerParts {
  /** The text field and its preview line above the month. */
  field?: boolean;
  /** Widths of the quick choices (their buttons), in order; none = no row. */
  quickWidths?: readonly number[];
  /** The month head and grid; false = folded away (the phone while the field has the focus, G27-E4). Default true. */
  month?: boolean;
  /**
   * r13-g28 (G28-E2): the window is a dialog – a title and `textLines` lines of text above the field, a foot with „Abbrechen“
   * below the month. Its title replaces the sheet's heading.
   */
  dialog?: { textLines: number };
  /**
   * r14-kw (KE6): the window „Springen zu“ – `labels` the widths of its quick choices' words, `groups` how many of them belong
   * together (the days, the weeks).
   */
  jump?: { labels: readonly number[]; groups: readonly number[] };
}

/** The dialog's head (title, text and the room below) and foot (the room above and the button), in px. */
export function dialogRoom(dialog: { textLines: number }, geometry: Pick<DatePickerGeometry, 'button'>): { head: number; foot: number } {
  return {
    head: DATE_DIALOG_TITLE_ROW + DATE_DIALOG_TITLE_GAP + Math.max(1, dialog.textLines) * DATE_DIALOG_TEXT_LINE + DATE_DIALOG_GAP,
    foot: DATE_DIALOG_GAP + geometry.button,
  };
}

export type DatePickerKind = 'docked' | 'sheet' | 'centred';

/** Where the window stands and how it is cut. */
export interface DatePickerFrame {
  kind: DatePickerKind;
  left: number;
  /** Top edge (docked and centred; above the trigger and clamped the estimate's top – they stand by `bottom`). */
  top?: number;
  /**
   * Distance of the bottom edge to the window's bottom: the sheet, and (r13-g27) a window docked above its trigger or clamped –
   * their bottom edge stays where it is however tall the content turns out.
   */
  bottom?: number;
  width: number;
  /** The content's height as estimated (`datePickerHeight`): it chooses the side; the window itself takes its content's height. */
  height: number;
  /** The most the window may take from where it stands (r13-g27): its `maxHeight`; with `scroll` it is cut to it. */
  room: number;
  /** Docked: below or above its trigger, or clamped (room on neither side). */
  side?: 'below' | 'above' | 'clamped';
  /** The sheet shows its heading (the field's name). */
  titled: boolean;
  /**
   * The content is taller than the room (a small phone held sideways): `height` is cut to the room and the content scrolls
   * inside the window.
   */
  scroll: boolean;
  geometry: DatePickerGeometry;
}

/**
 * The cut of the grid in a window `width` px wide: the inset shrinks first (from 11 to 4 px), then the week column (to 28 px),
 * and only then the day cells.
 */
export function datePickerGeometry(width: number, touch: boolean): DatePickerGeometry {
  const want = touch ? DATE_CELL_TOUCH : DATE_CELL_MOUSE;
  const inset = Math.max(DATE_INSET_MIN, Math.min(DATE_INSET_MAX, Math.floor((width - 8 * want) / 2)));
  const room = width - 2 * inset;
  let kw = Math.min(want, room - 7 * want);
  let cell = want;
  if (kw < DATE_KW_MIN) {
    kw = DATE_KW_MIN;
    cell = Math.floor((room - DATE_KW_MIN) / 7);
  }
  const inner = width - 2 * DATE_BORDER;
  const padX = Math.floor((inner - (kw + 7 * cell)) / 2);
  return {
    width,
    padX,
    padY: DATE_INSET_MAX - DATE_BORDER,
    kw,
    cell,
    head: touch ? DATE_HEAD_TOUCH : DATE_HEAD_MOUSE,
    field: touch ? DATE_FIELD_TOUCH : DATE_FIELD_MOUSE,
    chip: touch ? DATE_CELL_TOUCH : DATE_CHIP_MOUSE,
    chipRowGap: touch ? 0 : DATE_CHIP_GAP,
    button: touch ? DATE_CELL_TOUCH : DATE_DIALOG_BUTTON_MOUSE,
  };
}

/**
 * Height of the window: border, padding, the sheet's heading, (r13-g27) the text field with its two preview lines and the rows
 * of quick choices, the month head, the weekday row and six rows of cells. The month's part is the same in every month, the
 * preview's too (R13-G27-B2: it keeps both lines); the chips' rows are an estimate – the window takes its content's height, this
 * places it.
 */
export function datePickerHeight(geometry: DatePickerGeometry, titled: boolean, parts: DatePickerParts = {}): number {
  const title = titled ? DATE_TITLE_ROW + DATE_TITLE_GAP : 0;
  const month = parts.month === false ? 0 : geometry.head + DATE_HEAD_GAP + DATE_WEEKDAY_ROW + DATE_GRID_ROWS * geometry.cell;
  if (geometry.jump) {
    // r14-kw: the field, its one line of words and the buttons' grid – beside the month (across) or over it
    const { grid, quickGap, across } = geometry.jump;
    const rows = grid.rows.length;
    const left = title + geometry.field + DATE_FIELD_GAP + DATE_PREVIEW_LINE + quickGap + rows * geometry.chip + Math.max(0, rows - 1) * geometry.chipRowGap;
    const content = across !== undefined && month > 0 ? Math.max(left, month) : left + (month > 0 ? quickGap + month : 0);
    return 2 * DATE_BORDER + 2 * geometry.padY + content;
  }
  let top = 0;
  if (parts.field) {
    top += geometry.field + DATE_FIELD_GAP + DATE_PREVIEW_HEIGHT;
    const rows = chipRows(parts.quickWidths ?? [], contentWidth(geometry));
    if (rows > 0) top += DATE_PREVIEW_GAP + rows * geometry.chip + (rows - 1) * geometry.chipRowGap;
    if (month > 0) top += DATE_QUICK_GAP;
  }
  const dialog = parts.dialog ? dialogRoom(parts.dialog, geometry) : { head: 0, foot: 0 };
  return 2 * DATE_BORDER + 2 * geometry.padY + title + dialog.head + top + month + dialog.foot;
}

export interface DatePickerFrameInput {
  /** The trigger's rectangle in the window; absent: the window stands in the middle (opened from a menu). */
  anchor?: AnchorRect;
  viewport: { width: number; height: number };
  touch: boolean;
  /** The safe area at the bottom (the phone's home indicator); the sheet stands above it. */
  safeBottom?: number;
  /** r14-fo (R14-FO-B1): the safe area at the sides (the notch across, 47 px); the sheet stands between them. */
  safeSides?: { left: number; right: number };
  /** r13-g27 (G27-E4): how far the on-screen keyboard covers the window from below; the sheet stands above it. */
  keyboard?: number;
  /** What the window holds besides the month (r13-g27); default the month alone (as r13-g26). */
  parts?: DatePickerParts;
}

/**
 * Where the window stands: docked under its trigger from 768 px, a sheet at the bottom in the phone's operation (isPhoneLayout –
 * r14-fo E11: also across below 500 px high), centred without a trigger.
 */
export function datePickerFrame({ anchor, viewport, touch, safeBottom = 0, safeSides, keyboard = 0, parts }: DatePickerFrameInput): DatePickerFrame {
  if (isPhoneLayout(viewport.width, viewport.height)) {
    // R14-FO-B1: between the safe area's sides (across, the notch), the inset beyond them
    const span = sheetSpan(viewport.width, DATE_SHEET_INSET, safeSides);
    const bottom = DATE_SHEET_INSET + Math.max(safeBottom, keyboard);
    const room = Math.max(0, viewport.height - bottom - DATE_SHEET_INSET);
    // a dialog's own title replaces the sheet's heading (r13-g28)
    const titled = !parts?.dialog;
    const jump = parts?.jump;
    // r14-kw (KE6): the window „Springen zu“ – its form is the one of the window without the on-screen keyboard (typing folds the
    // month, the sheet keeps its width)
    const form = jump ? jumpSheet(span.width, viewport, touch, safeBottom, jump, titled) : undefined;
    const width = form?.width ?? span.width;
    const left = span.left + Math.round((span.width - width) / 2);
    const whole = form?.geometry ?? datePickerGeometry(width, touch);
    // folded away across, the buttons take the whole width
    const geometry = jump && parts?.month === false && whole.jump?.across !== undefined ? { ...whole, jump: jumpCut(jump.labels, jump.groups, width - 2 * (DATE_BORDER + whole.padX), touch, DATE_CHIP_MOUSE) } : whole;
    const { height, scroll } = cut(datePickerHeight(geometry, titled, parts), room);
    return { kind: 'sheet', left, bottom, width, height, room, titled, scroll, geometry };
  }
  const width = Math.min(touch ? DATE_PICKER_WIDTH_TOUCH : DATE_PICKER_WIDTH_MOUSE, viewport.width - 2 * MENU_EDGE);
  const plain = datePickerGeometry(width, touch);
  const geometry = parts?.jump ? withJump(plain, parts.jump, touch) : plain;
  const tall = Math.max(0, viewport.height - 2 * MENU_EDGE);
  const { height, scroll } = cut(datePickerHeight(geometry, false, parts), tall);
  const base = { width, height, titled: false, scroll, geometry };
  if (!anchor) {
    const left = Math.max(MENU_EDGE, Math.round((viewport.width - width) / 2));
    const top = Math.max(MENU_EDGE, Math.round((viewport.height - height) / 2));
    return { kind: 'centred', left, top, room: viewport.height - top - MENU_EDGE, ...base };
  }
  const left = Math.max(MENU_EDGE, Math.min(anchor.x, viewport.width - width - MENU_EDGE));
  const below = anchor.y + anchor.height + MENU_GAP;
  if (below + height + MENU_EDGE <= viewport.height) return { kind: 'docked', left, top: below, room: viewport.height - below - MENU_EDGE, side: 'below', ...base };
  const above = anchor.y - MENU_GAP - height;
  if (above >= MENU_EDGE) return { kind: 'docked', left, top: above, bottom: viewport.height - (anchor.y - MENU_GAP), room: anchor.y - MENU_GAP - MENU_EDGE, side: 'above', ...base };
  // room on neither side: as low as possible, never over the top edge
  const top = Math.max(MENU_EDGE, viewport.height - height - MENU_EDGE);
  return { kind: 'docked', left, top, bottom: MENU_EDGE, room: tall, side: 'clamped', ...base };
}

/** The window „Springen zu“ in one column: the buttons' grid as wide as the month. */
function withJump(geometry: DatePickerGeometry, jump: NonNullable<DatePickerParts['jump']>, touch: boolean): DatePickerGeometry {
  return { ...geometry, jump: jumpCut(jump.labels, jump.groups, contentWidth(geometry), touch, DATE_CHIP_MOUSE) };
}

/**
 * r14-kw (KE6): the sheet „Springen zu“ in a window that leaves it `span` px across – from JUMP_SHEET_FROM as wide as the docked
 * window (never over JUMP_SHEET_MAX). Where one column is higher than the room (the phone across) two columns: the field and the
 * buttons on the left, the month on the right, its cells as high as the room lets them (44 at 844 × 390; never under 32 with a mouse,
 * R14-KW-B2: never under 40 at the touch – then the one column scrolls as before).
 */
function jumpSheet(span: number, viewport: { width: number; height: number }, touch: boolean, safeBottom: number, jump: NonNullable<DatePickerParts['jump']>, titled: boolean): { width: number; geometry: DatePickerGeometry } {
  const docked = Math.min(touch ? DATE_PICKER_WIDTH_TOUCH : DATE_PICKER_WIDTH_MOUSE, JUMP_SHEET_MAX);
  const width = viewport.width >= JUMP_SHEET_FROM ? Math.min(span, docked) : span;
  const one = withJump(datePickerGeometry(width, touch), jump, touch);
  const room = Math.max(0, viewport.height - DATE_SHEET_INSET - safeBottom - DATE_SHEET_INSET);
  if (datePickerHeight(one, titled, { field: true, jump }) <= room) return { width, geometry: one };
  const fixed = 2 * DATE_BORDER + 2 * JUMP_ACROSS_PAD_Y + one.head + DATE_HEAD_GAP + DATE_WEEKDAY_ROW;
  const cell = Math.min(touch ? DATE_CELL_TOUCH : DATE_CELL_MOUSE, Math.floor((room - fixed) / DATE_GRID_ROWS));
  const frame = 2 * (DATE_BORDER + JUMP_ACROSS_PAD_X) + JUMP_ACROSS_GAP + 8 * cell;
  const left = Math.min(Math.max(JUMP_LEFT_WIDTH, Math.ceil(jumpLeftLeast(jump.labels, touch))), span - frame);
  if (cell < (touch ? JUMP_CELL_TOUCH_LEAST : DATE_CELL_MOUSE) || left < jumpLeftLeast(jump.labels, touch)) return { width, geometry: one };
  const across: DatePickerGeometry = { ...one, width: frame + left, padX: JUMP_ACROSS_PAD_X, padY: JUMP_ACROSS_PAD_Y, kw: cell, cell, jump: jumpCut(jump.labels, jump.groups, left, touch, DATE_CHIP_MOUSE, JUMP_ACROSS_GAP) };
  // the left column's buttons fit beside the month (seven in „Tag“: four rows)
  return datePickerHeight(across, titled, { field: true, jump }) <= room ? { width: across.width, geometry: across } : { width, geometry: one };
}

/** The window's height in the room it has: taller content is cut to the room and scrolls. */
function cut(content: number, room: number): { height: number; scroll: boolean } {
  return content > room ? { height: Math.max(0, room), scroll: true } : { height: content, scroll: false };
}
