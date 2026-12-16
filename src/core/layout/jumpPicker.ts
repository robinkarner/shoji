// The window „Springen zu“ of the week board and the calendar (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE6; R14-HW-G1, R14-HW-G2):
// its quick choices stand in columns of one width, its field has one line of words below it, and on the phone across the field and
// the buttons stand on the left, the month on the right. The numbers stand here once – datePickerFrame places the window with them,
// DatePicker draws with them. Pure TypeScript, deterministic.

/** From this window width on the sheet is as wide as the docked window (never over 420 px) and stands in the middle. */
export const JUMP_SHEET_FROM = 590;
export const JUMP_SHEET_MAX = 420;

/** A button's least padding beside its label, border included, on each side (Chip size 's': 8 and the border where there is room). */
export const JUMP_CHIP_PAD = 6;
/** Between two columns (with the mouse as between two rows; at the touch as between two faces). */
export const JUMP_GAP_MOUSE = 4;
export const JUMP_GAP_TOUCH = 8;
/** A button's face at the touch: 8 px between two rows of 44-px targets. */
export const JUMP_FACE_TOUCH = 36;
/** Between the words and the buttons, and between the buttons and the month, with the mouse and at the touch (there the 44-px rows bring 4 more). */
export const JUMP_QUICK_GAP_MOUSE = 8;
export const JUMP_QUICK_GAP_TOUCH = 4;

/** The phone across: the left column's width (two columns of buttons), its distance to the month, the window's padding. */
export const JUMP_LEFT_WIDTH = 248;
export const JUMP_ACROSS_GAP = 24;
export const JUMP_ACROSS_PAD_X = 12;
export const JUMP_ACROSS_PAD_Y = 8;

/** The buttons' grid: rows of indexes in columns of one width. */
export interface JumpGrid {
  columns: number;
  /** A column's width and the room between two, px. */
  cell: number;
  gap: number;
  rows: readonly (readonly number[])[];
}

/** The rows of `groups` (days, weeks: each group begins a row) in `columns`. */
function gridRows(groups: readonly number[], columns: number): number[][] {
  const rows: number[][] = [];
  let at = 0;
  for (const n of groups) {
    for (let i = 0; i < n; i += columns) rows.push(Array.from({ length: Math.min(columns, n - i) }, (_, k) => at + i + k));
    at += n;
  }
  return rows;
}

/**
 * The grid of buttons whose labels are `labels` px wide, in `room` px: of the numbers of columns that hold the widest label the one
 * without a button alone in its row (unless every number leaves one), then with the fewest rows, then with the fewest empty places.
 * `groups` – how many buttons belong together (Heute and Morgen; the weeks), in order.
 */
export function jumpGrid(labels: readonly number[], groups: readonly number[], room: number, gap: number): JumpGrid {
  const n = labels.length;
  const widest = Math.max(0, ...labels) + 2 * JUMP_CHIP_PAD;
  const most = Math.max(1, Math.min(n, Math.floor((room + gap) / (widest + gap))));
  let best: { columns: number; rows: number[][]; score: readonly [number, number, number] } | undefined;
  for (let columns = Math.min(2, most); columns <= most; columns += 1) {
    const rows = gridRows(groups, columns);
    const alone = rows.filter((r) => r.length === 1).length;
    const score = [alone, rows.length, rows.length * columns - n] as const;
    const better = !best || score[0] < best.score[0] || (score[0] === best.score[0] && (score[1] < best.score[1] || (score[1] === best.score[1] && score[2] < best.score[2])));
    if (better) best = { columns, rows, score };
  }
  const columns = best?.columns ?? 1;
  return { columns, cell: (room - (columns - 1) * gap) / columns, gap, rows: best?.rows ?? [] };
}

/** How the window „Springen zu“ is cut (DatePickerGeometry.jump). */
export interface JumpCut {
  /** Width of the field, the words and the buttons. */
  width: number;
  grid: JumpGrid;
  /** A button's face. */
  face: number;
  /** From the words to the buttons and from the buttons to the month below them. */
  quickGap: number;
  /** The phone across: the month stands to the right, this far away. */
  across?: number;
}

/** The cut for a left (or only) column `width` px wide. */
export function jumpCut(labels: readonly number[], groups: readonly number[], width: number, touch: boolean, chipMouse: number, across?: number): JumpCut {
  return {
    width,
    grid: jumpGrid(labels, groups, width, touch ? JUMP_GAP_TOUCH : JUMP_GAP_MOUSE),
    face: touch ? JUMP_FACE_TOUCH : chipMouse,
    quickGap: touch ? JUMP_QUICK_GAP_TOUCH : JUMP_QUICK_GAP_MOUSE,
    across,
  };
}

/** The least width of the left column: two buttons beside each other. */
export function jumpLeftLeast(labels: readonly number[], touch: boolean): number {
  return 2 * (Math.max(0, ...labels) + 2 * JUMP_CHIP_PAD) + (touch ? JUMP_GAP_TOUCH : JUMP_GAP_MOUSE);
}
