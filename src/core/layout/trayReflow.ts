// Sorting in the tray (r13-kd6a, Auftrag runde13-kalender Paket KD6a requirement 2; Durchsicht KV-12, part „Ablage“): the chips
// of one column and week in the tray ARE a board cell, so a chip moves only within its own column group and the drop changes its
// sortKey. Index and offset are pure worklets, called from the calendar's drag controller (useCalendarDrag) and the chips:
//
//   traySlotAt  – per drag frame: the slot the lifted chip takes in its group (its final index in the pack), from the point in
//                 pack coordinates, tested against the SHOWN layout (rest + shifts of the current slot) like the board and the
//                 phone (insertionIndex, listHitTest): a neighbour's status flips only `deadZone` px past its middle. After a
//                 change the crossed neighbour has moved away from the point (it takes the source's old place), so the feedback
//                 slot → shown layout → slot never swings.
//   trayShifts  – once per slot change: translateX/translateY per chip of the pack against its rest rectangle. The source moves
//                 into its new place (it is the dimmed placeholder of the drop), the chips between move by its size.
//   trayMark    – once per slot change: the side of the landing place the 2-px insertion mark stands on (requirement 1).
//   trayCellIndex, traySlotStep – the drop's index in the board cell (sortKey via keyForInsert) and the keyboard's step (JS).
//
// A pack is one container of chips: the sidebar's column group (a vertical list, TRAY_STACK) or the row at the top / the phone's
// strip (chips side by side that wrap at `width`, TRAY_FLOW; the strip has `width` = Infinity, one line). Its rest rectangles come
// from the chips' SIZES alone (trayPackGeometry, relative to its first chip): on the web a chip's onLayout fires only when its
// size changes (react-native-web observes with a ResizeObserver), so a measured position went stale whenever a neighbour left the
// tray; the controller anchors the pack at the source's measured place at the lift. In a flow pack the column groups follow each
// other (the tray is sorted by column order), so `lo`/`hi` bound the source's group; a move inside it may still shift later chips
// (line breaks), which trayShifts covers by laying out the whole pack. Assumption for TRAY_FLOW: all chips of a line have one
// height (the row's fixed chip height), so a line's chips share their top.
// The worklets close over their arguments only (CLAUDE.md rule 3); helpers stand before their callers (L-56). Arrays are plain
// numbers; a missing or non-finite entry makes the pack unusable (traySlotAt returns the source, trayShifts zeros).
// r13-kd6b (Paket KD6b requirement 4): a time-range section is a pack too (sectionReflow.ts). Two columns of equal width wrap row by
// row exactly like a TRAY_FLOW whose `width` takes two blocks and a gap; its blocks differ in height, so traySlotAt tests a line by
// the line's tallest chip (a row is as tall as its tallest block). One column is a TRAY_LIST: laid out, shifted and hit like a
// stack, but without the stack's band around its group – the section itself bounds it, and below the last block is the end.

export const TRAY_STACK = 0;
export const TRAY_FLOW = 1;
export const TRAY_LIST = 2;

/** Rest geometry of a pack: rectangles relative to its container, in pack order (slot = index). */
export interface TrayPackGeometry {
  kind: number; // TRAY_STACK | TRAY_FLOW | TRAY_LIST
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  ws: ArrayLike<number>;
  hs: ArrayLike<number>;
  count: number;
  /** Room between two chips (both directions in a flow pack). */
  gap: number;
  /** TRAY_FLOW: the container's inner width (Infinity = one line); unused for TRAY_STACK. */
  width: number;
  /** The tray's column group: the height of its head (name and buttons) over its first chip, once measured (r14-kr2). */
  head?: number;
}

/** The insertion mark beside the landing place (trayMark): none, before it (top / left) or after it (bottom / right). */
export const MARK_NONE = 0;
export const MARK_LEAD = 1;
export const MARK_TRAIL = 2;

/**
 * Offsets per slot of one pack; `pack` names it ('' = none, every chip rests). `src` → `dst` is the move they show (the source
 * chip's old slot and the slot it takes); `mark`/`markShift` place the insertion mark at the source (trayMark). `rebase`: the
 * new rest layout already carries the previous offsets (the drop's data has rendered) – each chip moves its base by them
 * instead of springing back (TrayChip springShift, like the phone's REFLOW_REBASE).
 */
export interface TrayShift {
  pack: string;
  dx: number[];
  dy: number[];
  src: number;
  dst: number;
  mark: number;
  markShift: number;
  rebase: boolean;
}

export const TRAY_REST: TrayShift = { pack: '', dx: [], dy: [], src: -1, dst: -1, mark: MARK_NONE, markShift: 0, rebase: false };

/** A finite number? (NaN, ±Infinity and holes are not.) */
function finite(v: number | undefined): boolean {
  'worklet';
  return v !== undefined && v === v && v !== Infinity && v !== -Infinity;
}

/** Number of chips with a whole rectangle: `count` bounded by the arrays; 0 when any of them has a hole. */
export function packCount(p: TrayPackGeometry): number {
  'worklet';
  const n = Math.min(p.count, p.xs.length, p.ys.length, p.ws.length, p.hs.length);
  if (!(n > 0)) return 0;
  for (let k = 0; k < n; k++) if (!finite(p.xs[k]) || !finite(p.ys[k]) || !finite(p.ws[k]) || !finite(p.hs[k])) return 0;
  return n;
}

/** The value at `k`, 0 where the array is shorter (a shift array of another pack or none). */
function at(values: ArrayLike<number>, k: number): number {
  'worklet';
  return k < values.length ? values[k] : 0;
}

/** The chip in position `q` of the new order: the source moved from `src` to `dst`, the chips between close up. */
export function chipAtPosition(q: number, src: number, dst: number): number {
  'worklet';
  if (q === dst) return src;
  if (src < dst && q >= src && q < dst) return q + 1;
  if (src > dst && q > dst && q <= src) return q - 1;
  return q;
}

/**
 * The flow layout of `n` chips (sizes `ws`, `hs`) in the order of the move `src` → `dst`, from (x0, y0): left to right, a new
 * line when a chip does not fit into `width` (0.5 px tolerance for measured fractions); the first chip of a line always stays on
 * it. Writes each chip's top-left into `xs`/`ys` by its slot.
 */
function flowPlace(ws: ArrayLike<number>, hs: ArrayLike<number>, n: number, gap: number, width: number, x0: number, y0: number, src: number, dst: number, xs: number[], ys: number[]): void {
  'worklet';
  const right = x0 + width + 0.5;
  let x = x0;
  let y = y0;
  let lineH = 0;
  let first = true;
  for (let q = 0; q < n; q++) {
    const k = chipAtPosition(q, src, dst);
    const w = ws[k];
    if (!first && x + w > right) {
      x = x0;
      y += lineH + gap;
      lineH = 0;
      first = true;
    }
    xs[k] = x;
    ys[k] = y;
    x += w + gap;
    if (hs[k] > lineH) lineH = hs[k];
    first = false;
  }
}

/**
 * The rest geometry of a pack from its chips' sizes in pack order, relative to its first chip (0, 0): TRAY_STACK one below the
 * other with `gap`, TRAY_FLOW laid out like trayShifts (wrapping at `width`; Infinity = one line). A missing or non-finite size,
 * or a flow without a measured width (NaN), gives NaN positions, so packCount makes the pack unusable until everything has
 * reported (JS side, once per size or list change – never per frame).
 */
export function trayPackGeometry(kind: number, ws: readonly number[], hs: readonly number[], gap: number, width: number, head?: number): TrayPackGeometry {
  const n = Math.min(ws.length, hs.length);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let k = 0; k < n; k++) {
    xs.push(0);
    ys.push(0);
  }
  const whole = (kind !== TRAY_FLOW || width >= 0) && ws.slice(0, n).every((w, k) => finite(w) && finite(hs[k]));
  if (!whole) for (let k = 0; k < n; k++) ys[k] = Number.NaN;
  else if (kind !== TRAY_FLOW) for (let k = 1; k < n; k++) ys[k] = ys[k - 1] + hs[k - 1] + gap;
  else flowPlace(ws, hs, n, gap, width, 0, 0, 0, 0, xs, ys);
  return { kind, xs, ys, ws: ws.slice(0, n), hs: hs.slice(0, n), count: n, gap, width, ...(head === undefined ? null : { head }) };
}

/**
 * translateX/translateY per slot when the chip in slot `src` takes slot `dst` (both in [0, count)); zeros for `src === dst`, an
 * invalid move or an unusable pack. TRAY_STACK: the chips between move by the source's height plus `gap`, the source takes the
 * place where its new neighbour ended (moving down) or began (moving up). TRAY_FLOW: the whole pack is laid out again in the new
 * order from its first chip (flowPlace).
 */
export function trayShifts(p: TrayPackGeometry, src: number, dst: number): { dx: number[]; dy: number[] } {
  'worklet';
  const n = packCount(p);
  const dx: number[] = [];
  const dy: number[] = [];
  for (let k = 0; k < Math.max(n, p.count > 0 ? p.count : 0); k++) {
    dx.push(0);
    dy.push(0);
  }
  if (n === 0 || src === dst || src < 0 || src >= n || dst < 0 || dst >= n) return { dx, dy };
  if (p.kind !== TRAY_FLOW) {
    const move = p.hs[src] + p.gap;
    for (let k = 0; k < n; k++) {
      if (k === src) dy[k] = dst > src ? p.ys[dst] + p.hs[dst] - p.hs[src] - p.ys[src] : p.ys[dst] - p.ys[src];
      else if (src < dst && k > src && k <= dst) dy[k] = -move;
      else if (src > dst && k >= dst && k < src) dy[k] = move;
    }
    return { dx, dy };
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (let k = 0; k < n; k++) {
    xs.push(0);
    ys.push(0);
  }
  flowPlace(p.ws, p.hs, n, p.gap, p.width, p.xs[0], p.ys[0], src, dst, xs, ys);
  for (let k = 0; k < n; k++) {
    dx[k] = xs[k] - p.xs[k];
    dy[k] = ys[k] - p.ys[k];
  }
  return { dx, dy };
}

/**
 * Is the point after neighbour `k` (shown rectangle x, y, w, h) in reading order? With hysteresis: `was` = it was before the
 * source in the current slot; that status flips only `dz` px past the boundary. TRAY_STACK compares heights with the middle;
 * TRAY_FLOW first the line (the neighbour's line band reaches half the gap above and below; `h` = the line's height), within the
 * band the middle in x.
 */
function pointAfter(kind: number, x: number, y: number, w: number, h: number, half: number, cx: number, cy: number, was: boolean, dz: number): boolean {
  'worklet';
  if (kind !== TRAY_FLOW) {
    const mid = y + h / 2;
    return was ? mid < cy + dz : mid < cy - dz;
  }
  if (cy > y + h + half + (was ? -dz : dz)) return true;
  if (cy < y - half - (was ? dz : -dz)) return false;
  const mid = x + w / 2;
  return was ? mid < cx + dz : mid < cx - dz;
}

/**
 * r13-kd6b: the height of the shown line whose top is `y` in a flow pack – its tallest chip (rest + `dy`; chips of a line share
 * their top, flowPlace). A section's row is as tall as its tallest block; a tray row's chips have one height (then = that height).
 */
function shownLineHeight(p: TrayPackGeometry, dy: ArrayLike<number>, n: number, y: number): number {
  'worklet';
  let h = 0;
  for (let j = 0; j < n; j++) if (Math.abs(p.ys[j] + at(dy, j) - y) < 0.5 && p.hs[j] > h) h = p.hs[j];
  return h;
}

/**
 * The slot the lifted chip `src` takes in its group [lo, hi) of the pack: lo + the number of the group's other chips the point
 * (cx, cy in pack coordinates) lies after, tested against their SHOWN rectangles (rest + `dx`/`dy` of the current slot `current`).
 * `current` outside the group counts as `src`. Returns `src` for an unusable pack or group (it then stays where it is).
 */
export function traySlotAt(
  p: TrayPackGeometry,
  dx: ArrayLike<number>,
  dy: ArrayLike<number>,
  src: number,
  lo: number,
  hi: number,
  current: number,
  cx: number,
  cy: number,
  deadZone: number,
): number {
  'worklet';
  const n = packCount(p);
  if (n === 0 || lo < 0 || hi > n || src < lo || src >= hi) return src;
  const cur = current >= lo && current < hi ? current : src;
  // a stack is one column group among others (the sidebar): the point sorts only while it is near the group – within the
  // source's height plus the gap beyond its first and last chip (the band, R13-KD6A-B2); over another group the chip stays at its
  // place. The band's edge has the dead zone too (wider while a slot away from the source is shown). Sammelrunde Los 1.0.2-D
  // (R14-KR2-B4): over the first chip the group's own head belongs to the band – held over it the chip goes to the front (a head of
  // two lines at the touch, 86 px, is taller than the source, and the list stops with the whole head in view)
  if (p.kind === TRAY_STACK) {
    const give = cur !== src ? deadZone : -deadZone;
    const reach = p.hs[src] + p.gap + give;
    const over = p.head === undefined ? reach : Math.max(reach, p.head + p.gap + give);
    if (cy < p.ys[lo] - over || cy > p.ys[hi - 1] + p.hs[hi - 1] + reach) return src;
  }
  const half = p.gap / 2;
  let after = 0;
  for (let k = lo; k < hi; k++) {
    if (k === src) continue;
    const order = k < src ? k - lo : k - lo - 1; // the neighbour's place among the group without the source
    const was = order < cur - lo;
    const y = p.ys[k] + at(dy, k);
    const h = p.kind !== TRAY_FLOW ? p.hs[k] : shownLineHeight(p, dy, n, y);
    if (pointAfter(p.kind, p.xs[k] + at(dx, k), y, p.ws[k], h, half, cx, cy, was, deadZone)) after++;
  }
  return lo + after;
}

/**
 * Where the insertion mark stands while the chip in slot `src` is shown in slot `dst` (2 px in the column's colour in the gap
 * beside the landing place, KD6a requirement 1): on the side the chip came from – drawn down (right) the mark is before the
 * landing place, drawn up (left) after it – so the ghost, which hangs past the slot it chose, leaves it free. In a flow a mark
 * before the first chip of a line (or after the last one of a full line) would stand outside the container and be cut off: it
 * goes to the other side there. `markShift` is the step from the leading to the trailing side (the source's size plus the gap).
 * MARK_NONE for src === dst or an unusable pack. `dx` is the offsets of this move (trayShifts).
 */
export function trayMark(p: TrayPackGeometry, src: number, dst: number, dx: ArrayLike<number>): { mark: number; markShift: number } {
  'worklet';
  const n = packCount(p);
  if (n === 0 || src === dst || src < 0 || src >= n || dst < 0 || dst >= n) return { mark: MARK_NONE, markShift: 0 };
  if (p.kind !== TRAY_FLOW) return { mark: dst > src ? MARK_LEAD : MARK_TRAIL, markShift: p.hs[src] + p.gap };
  const x = p.xs[src] + at(dx, src);
  const lineStart = x <= p.xs[0] + 0.5;
  const lineEnd = x + p.ws[src] + p.gap > p.xs[0] + p.width + 0.5;
  let mark = dst > src ? MARK_LEAD : MARK_TRAIL;
  if (mark === MARK_LEAD && lineStart && !lineEnd) mark = MARK_TRAIL;
  else if (mark === MARK_TRAIL && lineEnd && !lineStart) mark = MARK_LEAD;
  return { mark, markShift: p.ws[src] + p.gap };
}

/**
 * r14-kr2 (E57 (3)): room the tray's auto-scroll leaves round the group it sorts in – over its first chip the group's head as measured
 * (TrayPackGeometry `head`; Nachbesserung R14-KR2-B1: a fixed 76 was too little for a name of two lines at the touch) with its gap (6)
 * and 4 px over it, SORT_SCROLL_HEAD before it is measured; under its last chip the list's padding (as at the list's end).
 */
export const SORT_SCROLL_HEAD = 78;
export const SORT_SCROLL_GAP = 10;
export const SORT_SCROLL_FOOT = 16;

/**
 * r14-kr2 (E57 (3)): where the tray's auto-scroll may go while a chip sorts in its column group [lo, hi) (TRAY_STACK) – no further than
 * the group's end, or up to its head: beyond it there is nothing to sort in, and the groups of the columns without elements below
 * the last filled one would carry the chip out of its own group (then it stays at its place). `originY` = the pack's origin on the
 * screen now, `viewStart`/`viewEnd` the list's visible span, `scroll` its offset now, `next` the wanted one. A flow (the row, the
 * strip) and an unusable pack scroll as before.
 */
export function traySortScroll(p: TrayPackGeometry, lo: number, hi: number, originY: number, viewStart: number, viewEnd: number, scroll: number, next: number): number {
  'worklet';
  const n = packCount(p);
  if (p.kind !== TRAY_STACK || n === 0 || lo < 0 || hi > n || lo >= hi) return next;
  if (next > scroll) {
    const room = originY + p.ys[hi - 1] + p.hs[hi - 1] + SORT_SCROLL_FOOT - viewEnd;
    return Math.max(scroll, Math.min(next, scroll + room));
  }
  const over = p.head === undefined ? SORT_SCROLL_HEAD : p.head + SORT_SCROLL_GAP;
  const room = viewStart + over - (originY + p.ys[lo]);
  return Math.min(scroll, Math.max(next, scroll - room));
}

/** One keyboard step (↑/← = −1, ↓/→ = +1) of a lifted chip in its group [lo, hi): the next slot; at the group's ends it stays. */
export function traySlotStep(slot: number, lo: number, hi: number, dir: number): number {
  return Math.max(lo, Math.min(hi - 1, slot + (dir < 0 ? -1 : dir > 0 ? 1 : 0)));
}

/**
 * The board-cell index for a tray chip dropped at `to` in its group (`group` = the group's ids in their shown order, `from` its
 * own position there; both relative to the group): the chip lands directly before the group's chip that follows it in the new
 * order – the board's rule for a drop (boardInsertKey: before the visible successor, without one at the cell's end). `cell` = the
 * ids of the whole board cell (week × column) in board order WITHOUT the moved chip, hidden items included (placed ones with a
 * day, hidden done ones), so the tray's order and the board's agree and a hidden item keeps its place among the others. A
 * successor missing from the cell (stale data) → the end.
 */
export function trayCellIndex(cell: readonly string[], group: readonly string[], from: number, to: number): number {
  const others = group.filter((_, k) => k !== from);
  const next = to >= 0 && to < others.length ? others[to] : undefined;
  if (next === undefined) return cell.length;
  const i = cell.indexOf(next);
  return i < 0 ? cell.length : i;
}
