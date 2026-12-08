// Rules of the board's columns edit mode that are not the reorder geometry itself (r12s/p12, Nachbesserung after Prüfung 1).
// Pure TypeScript, deterministic; the worklet functions run in the head's pan gesture (UI thread natively, the JS thread in the
// web) and read module constants in their bodies only, never as parameter defaults (L-01).
//
// 1. A lifted head released without travel is a tap (P12-B2; tap rule D4, Plan §13 R11: „Loslassen ohne Bewegung (< 10 px),
//    unabhängig von der Dauer … gehoben und ohne Bewegung losgelassen“): at the touch a calm press of more than 250 ms lifts the
//    column; letting go on the source slot then acts on the control under the finger – the colour dot opens the palette, the X
//    the confirmation, the name field takes the cursor – instead of only springing back.
// 2. The compartments row of the edit mode (r12fs/fs4; Robin N056 point 6 „wenn oben unter spalten name etc standard keine fächer
//    erstellt sonst jetzt erstellen“, FS-E6): what each column's button under its head says – „Keine Fächer · Anlegen“, the
//    compartments' names, or on a narrow head their number. Until r12fs/fs4 a legend stood in the KW column here („Ziehen
//    sortiert · X entfernt · Punkt färbt“, P12-B1) – removed by Robin N056 point 8 („ziene soritert x entfert weg damit warum?“).
// 3. The „+“ fields of the edit mode and the heads' inner padding beside them (r12s/p12 req. 7; moved here from ColumnHeader with
//    r12s/p11): while the board scrolls sideways the KW column is a frozen pane over the content – the first touch field begins
//    at its edge, so none of its 44 px lies under the pane (P11-B4), and the first head keeps the wider part it covers free.
// 4. r13-kb1 (KB1-E2): at the touch the name glides into its place in the mode and back instead of jumping 16 px (nameGlideFrom; also
//    when the sideways board remounts the head's content, nameGlideStartAt).

import { scrollBackAt } from './boardScroll';
import { COLUMN_GAP } from './breakpoints';
import { type AnchorRect, type ElementRoom, type ElementSide, MENU_EDGE, MENU_GAP, placeMenuAtElement } from './menuPlacement';

/** Width of a „+“ field with the mouse: over the gap between two columns, 4 px into each head (at the ends: the margin). */
export const INSERT_SLOT_MOUSE_W = COLUMN_GAP + 8;
/** Least width of the last „+“ field with the mouse (r14-bf): the symbol whole inside its dashed frame. */
export const INSERT_SLOT_MOUSE_END = 16;
/** At the touch every „+“ field is 44 px wide (Plan §7.2, D7). */
export const INSERT_SLOT_TOUCH_W = 44;
/** Inner padding of a head in the edit mode with the mouse (the 4 px a field reaches into it). */
const EDIT_HEAD_PAD_MOUSE = 4;

interface InsertSlotRect {
  left: number;
  width: number;
}

/**
 * Left edge and width of the „+“ fields of the edit mode: one before each shown column and one at the end (r12s/p12, req. 7: no
 * reserve). Mouse: in the margins and over the gaps (4 px into each head). Touch: 44 px each – over a gap centred on it (16 px
 * into each head), the first one likewise left of the first column, the last one ending at the board's right edge (over the
 * margin and the last head's edge, which that head keeps free). `frozenLeft` (r12s/p11): the width of the frozen KW pane while
 * the board scrolls sideways (0 without) – no field begins under it. r14-bf (P09): `seenRight` – where the content ends for the eye:
 * with a mouse the last field ends there (the scroll bar's lane covered half of it at 1440 px), over the last head's edge, which
 * keeps that part free (editHeadPadding), and is at least INSERT_SLOT_MOUSE_END wide – its „+“ stands whole; absent while the board
 * scrolls sideways (its end scrolls into view).
 */
export function insertSlotRects(touch: boolean, margin: number, cellX: readonly number[], columnWidth: number, frozenLeft: number, seenRight = Infinity): InsertSlotRect[] {
  const n = cellX.length;
  if (n === 0) return [];
  const end = cellX[n - 1] + columnWidth;
  if (touch) {
    const rects = cellX.map((x) => ({ left: Math.max(frozenLeft, x - COLUMN_GAP / 2 - INSERT_SLOT_TOUCH_W / 2), width: INSERT_SLOT_TOUCH_W }));
    rects.push({ left: end + margin - INSERT_SLOT_TOUCH_W, width: INSERT_SLOT_TOUCH_W });
    return rects;
  }
  const rects = cellX.map((x, i) => (i === 0 ? { left: Math.max(frozenLeft, x - margin), width: Math.min(margin, x - frozenLeft) } : { left: x - INSERT_SLOT_MOUSE_W / 2 - COLUMN_GAP / 2, width: INSERT_SLOT_MOUSE_W }));
  const lastW = Math.max(margin, INSERT_SLOT_MOUSE_END);
  rects.push({ left: Math.min(end + margin, seenRight) - lastW, width: lastW });
  return rects;
}

/**
 * Inner padding of the head shown at `index` in the edit mode: at the touch exactly the part of it that the fields beside it
 * cover (`slots` from insertSlotRects – 16 px between two heads, the last head's right edge under the end field, and the first
 * head's left edge under the first field, wider while the field begins at the frozen pane, P11-B4); with the mouse 4 px.
 */
export function editHeadPadding(touch: boolean, index: number, cellX: readonly number[], columnWidth: number, slots: readonly InsertSlotRect[]): { left: number; right: number } {
  const x = cellX[index] ?? 0;
  const before = slots[index];
  const after = slots[index + 1];
  // (r14-bf: with the mouse the last field may reach further into the last head, insertSlotRects `seenRight`)
  if (!touch) return { left: EDIT_HEAD_PAD_MOUSE, right: Math.max(EDIT_HEAD_PAD_MOUSE, after ? x + columnWidth - after.left : 0) };
  return {
    left: before ? Math.max(0, before.left + before.width - x) : 0,
    right: after ? Math.max(0, x + columnWidth - after.left) : 0,
  };
}

/**
 * Where a head's name text begins outside the edit mode, from the head's inner edge: its padding (12), the colour square (8)
 * and the gap after it (8) – ColumnHeader `colInner`, `square`.
 */
export const HEAD_NAME_START = 28;
/** The dot's and the X's visible face in the edit mode (22 px); their hit areas are wider (EditHeadControls). */
export const HEAD_CONTROL_FACE = 22;
/** Space between a face and the text next to it. */
const FACE_TEXT_GAP = 4;
/** The X's visible slot after the name field at the touch: its 22-px face and 4 px on either side. */
const REMOVE_SLOT_TOUCH = 30;
/** The name field's frame (ColumnHeader `nameField`). */
export const FIELD_BORDER = 1;
/** Hit areas of the dot and the X: 24 px with the mouse, 44 px at the touch (Plan §7.2, D7). */
const HEAD_CONTROL_MOUSE = 24;
const HEAD_CONTROL_TOUCH = 44;

/**
 * The controls of a head in the edit mode (Sammel-Nachbesserung Los B, P12-B3/B4): the colour dot sits INSIDE the name field's
 * frame at its left, the text after it; the X follows the field. Their hit areas lie over the field's ends instead of taking width
 * from it – at the touch 44 px each (Plan §7.2, D7) –, so the name keeps room („Medizin“ whole at iPad portrait), and with the mouse
 * the text begins where it begins outside the mode (no jump of the name when the mode starts or ends, Robin N022 „oft ruckig“).
 * At the touch the first 16 px of the head belong to the „+“ field, so the dot's 44-px area starts after them and the text
 * 16 px further right than outside the mode (before: 41 px; since r13-kb1 it glides there, nameGlideFrom). `padLeft` = the head's inner padding in the mode
 * (editHeadPadding). The text begins at padLeft + FIELD_BORDER + textInset (px from the head's inner left edge); `textInset` =
 * the field's left padding (its frame starts at `padLeft`, the dot's area too).
 */
interface EditHeadControls {
  /** Width of the dot's hit area; it starts with the field's frame and lies over it. */
  dotHit: number;
  /** Left padding of the name field: the dot's face and the gap after it. */
  textInset: number;
  /** Width of the X's hit area; it reaches `removeOverlap` px back over the field's right end. */
  removeHit: number;
  removeOverlap: number;
}

export function editHeadControls(touch: boolean, padLeft: number): EditHeadControls {
  if (!touch) {
    // the dot where the square stands outside the mode (its face around the square's centre), the text where the name starts
    return { dotHit: HEAD_CONTROL_MOUSE, textInset: Math.max(HEAD_CONTROL_FACE + 2, HEAD_NAME_START - padLeft - FIELD_BORDER), removeHit: HEAD_CONTROL_MOUSE, removeOverlap: 0 };
  }
  return { dotHit: HEAD_CONTROL_TOUCH, textInset: 1 + HEAD_CONTROL_FACE + FACE_TEXT_GAP, removeHit: HEAD_CONTROL_TOUCH, removeOverlap: HEAD_CONTROL_TOUCH - REMOVE_SLOT_TOUCH };
}

/** Where the name text begins in the edit mode, from the head's inner left edge: padding, the field's frame, its inset. */
export function editNameStart(touch: boolean, padLeft: number): number {
  return padLeft + FIELD_BORDER + editHeadControls(touch, padLeft).textInset;
}

/** A change of the name's start up to this many px is no jump (KB1-E2: a jump is more than 2 px from one frame to the next). */
const NAME_STILL_PX = 2;

/**
 * r13-kb1 (KB1-E2, P12-B4 rest, Robin V024 „oft ruckig“): where a head's content starts its glide when the name's start changes from
 * `before` to `after` (the mode begins or ends) – at the touch the first 16 px of the head belong to the „+“ field, so the name
 * stands 16 px further right in the mode than outside it; instead of jumping there, the head's content starts where the name
 * stood (offset `before − after`) and glides into place with BM-09 (transform only). With the mouse it stands within 2 px:
 * nothing glides (0, unchanged since P12-B4). A change of at most 2 px never glides either.
 */
export function nameGlideFrom(touch: boolean, before: number, after: number): number {
  const d = before - after;
  return touch && Math.abs(d) > NAME_STILL_PX ? d : 0;
}

/** A head's glide that may still run: the offset it started from and how far in it is (it eases to 0 along GLIDE_CURVE). */
export interface RunningNameGlide {
  from: number;
  elapsedMs: number;
  durationMs: number;
}

/**
 * r13-kb1 Nachbesserung (R13-KB1-B1): the offset a new glide of a head's content starts from – where a glide still running puts
 * the content now (scrollBackAt along GLIDE_CURVE, 0 once it ended) plus the change of the name's start (nameGlideFrom). 0 = no
 * new glide (the start did not change by more than 2 px, or the mouse). The caller keeps `before` and the running glide across a
 * remount of the head's content (the sideways board re-keys it when the mode switches), so the glide survives it.
 */
export function nameGlideStartAt(touch: boolean, before: number, after: number, running: RunningNameGlide | null): number {
  const d = nameGlideFrom(touch, before, after);
  if (d === 0) return 0;
  return (running ? scrollBackAt(running.from, 0, running.elapsedMs, running.durationMs) : 0) + d;
}

/** The press-time controls of a head in the edit mode, left to right. */
export type HeadControl = 'dot' | 'field' | 'remove';

/** Horizontal span of a control inside the head's inner view (its onLayout x and width). */
interface ControlSpan {
  x: number;
  width: number;
}

export type HeadControlSpans = Partial<Record<HeadControl, ControlSpan | null>>;

/**
 * The control under `x` (px from the left edge of the head's inner view, measured at the press): the dot and the X first – they
 * are the buttons –, then the name field. Free head space (padding, gaps) is no control: a long tap there does nothing.
 */
export function headControlAt(x: number, spans: HeadControlSpans): HeadControl | null {
  if (!Number.isFinite(x)) return null;
  for (const key of ['dot', 'remove', 'field'] as const) {
    const s = spans[key];
    if (s && s.width > 0 && x >= s.x && x < s.x + s.width) return key;
  }
  return null;
}

/**
 * A lifted column was let go: a tap (D4) when it ends on its source slot and the hand never travelled `slopPx` or more from the
 * press point (the farthest distance during the gesture, not only the end point – out and back is a drag).
 */
export function liftReleaseIsTap(travel: number, from: number, to: number, slopPx: number): boolean {
  'worklet';
  return from >= 0 && to === from && travel < slopPx;
}

/** Farthest distance from the press point so far (one rule for heads and cards: core/physics/liftRelease). */
export { farthestTravel } from '../physics/liftRelease';

/**
 * Height of the compartments row under the heads in the edit mode (r12fs/fs4, FS-E6): 32 px with the mouse, 44 px at the touch
 * (Plan §7.2, D7 – the whole row is the button's target). It lies over the board's top (W24: it covers the top 32/44 px of the
 * content while the mode is on; at the board's very top that part cannot be scrolled out from under it).
 */
export const SLOTS_ROW_H_MOUSE = 32;
export const SLOTS_ROW_H_TOUCH = 44;

/** Separator between the compartments' names in the row („Mo · Di · Mi“). */
const SLOTS_ROW_SEPARATOR = ' · ';

/**
 * r13-fk1 (FK1-E1; Robin N159 V519: „fächer und kategorien in bearbeitung stärker trennen. schon weiterhin dort aber nicht unter
 * fächer, gespaltene ansicht pro spalte.“): the row under the heads holds two buttons per column side by side, each half the head
 * wide – „Fächer“ (left) and „Kategorien“ (right) –, and each opens its own window (FK1-E2). Until r13-fk1 one button opened the
 * window „Fächer und Kategorien“ (R13-U11-B3, r13-g3).
 */
export type ColumnPart = 'slots' | 'labels';

/** The window of each part, its title and the word of the buttons that open it (FK1-E2). */
export const SLOTS_WINDOW_TITLE = 'Fächer';
export const LABELS_WINDOW_TITLE = 'Kategorien';
/** The settings' button of a column from 768 px: it opens both parts side by side under the row (FK1-E2). */
export const COLUMN_PARTS_TITLE = 'Fächer und Kategorien';

/** A part's title („Fächer“, „Kategorien“). */
export function columnPartTitle(part: ColumnPart): string {
  return part === 'slots' ? SLOTS_WINDOW_TITLE : LABELS_WINDOW_TITLE;
}

/** The rows of a column head's menu (r14-kg1, ME15). */
export type ColumnMenuRow = 'rename' | 'hide' | 'slots' | 'labels' | 'edit' | 'manage';

export interface ColumnMenuLine {
  key: ColumnMenuRow;
  label: string;
  /** A line above this row (a new group). */
  ruleBefore: boolean;
}

/**
 * The column head's menu (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME15; Robin N319 „Spaltenkopf … Entscheide dich da
 * einfach selbst“): „Umbenennen“, „Spalte ausblenden“ · line · „Fächer bearbeiten“, „Kategorien bearbeiten“ (the windows' own words,
 * columnPartTitle – in a project column too, as its window says „Fächer“) · line · „Spalten bearbeiten“ (only `wide`, from 768 px:
 * the phone's board has no edit mode), „Spalten verwalten“. The same on every device; the two middle rows are a shortcut to the
 * windows the details' links „Fächer …“ and „Kategorien …“ opened before (überholt: r14-kf E33).
 */
export function columnMenuLines(wide: boolean): ColumnMenuLine[] {
  const part = (key: ColumnPart, ruleBefore: boolean): ColumnMenuLine => ({ key, label: `${columnPartTitle(key)} bearbeiten`, ruleBefore });
  return [
    { key: 'rename', label: 'Umbenennen', ruleBefore: false },
    { key: 'hide', label: 'Spalte ausblenden', ruleBefore: false },
    part('slots', true),
    part('labels', false),
    ...(wide ? [{ key: 'edit' as const, label: 'Spalten bearbeiten', ruleBefore: true }] : []),
    { key: 'manage', label: 'Spalten verwalten', ruleBefore: !wide },
  ];
}

/** Name of a button that opens (or, open, closes) the window of a part of column `name` („Kategorien von „Sport“ bearbeiten“). */
export function partButtonLabel(part: ColumnPart, name: string, open = false): string {
  return `${columnPartTitle(part)} von „${name}“ ${open ? 'schließen' : 'bearbeiten'}`;
}

/** Name of the settings' button that opens (or, open, closes) both parts of column `name` from 768 px. */
export function columnPartsButtonLabel(name: string, open = false): string {
  return `${COLUMN_PARTS_TITLE} von „${name}“ ${open ? 'schließen' : 'bearbeiten'}`;
}

/**
 * Width of the row's text, estimated per character (12-px Inter Medium, measured 6.7–6.8 px a character in the Ist pictures of
 * r13-fk1; 7 errs on the long side: a text the estimate lets in is never cut).
 */
const PART_GLYPH_PX = 7;
/** A half's width without its text: the symbol (13), the gap after it (6) and the paddings (2 × 8 face, 2 × 4 press). */
const PART_CHROME_PX = 13 + 6 + 2 * 8 + 2 * 4;
/** The gap between two texts of a face („Keine Fächer“ … „Anlegen“) and between the labels' symbols (13 px each). */
const PART_TEXT_GAP = 6;
const PART_ICON_PX = 13;
const PART_ICON_GAP = 4;
/** The action of a part without entries, beside „Keine Fächer“ where both fit, else alone where its „+ Fächer“ does not fit. */
export const PART_CREATE = 'Anlegen';
/** The shortest action of a part without entries: the plus beside its symbol (the iPad held upright). */
const PART_CREATE_SIGN = '+';

/** Does `text` fit a half `width` wide beside its symbol? (`extra`: more px in the face, a second text or symbols) */
function fitsHalf(width: number, chars: number, extra = 0): boolean {
  return PART_CHROME_PX + chars * PART_GLYPH_PX + extra <= width;
}

/** The width of each half of a head `headWidth` wide (the two halves share it, the separator line is the left one's edge). */
export function headPartWidth(headWidth: number): number {
  return headWidth / 2;
}

/**
 * Do the halves show any text beside their symbol (FK1-E1)? Only where one character fits – below that (halves under 50 px) both
 * show only their symbol, with their names as the assistive text. R13-FK1-B3: until the Nachbesserung the halves went symbol-only
 * where „Anlegen“ did not fit, so the iPad held upright (88-px halves) showed no state at all.
 */
export function headPartsWithText(headWidth: number): boolean {
  return fitsHalf(headPartWidth(headWidth), PART_CREATE_SIGN.length);
}

/**
 * The action word of a part without entries (R13-FK1-B3, V519 „stärker trennen“): each half names its part – „+ Fächer“,
 * „+ Kategorien“ (the 160-px halves at 1440) –, else „Anlegen“ beside its symbol, else the plus alone (the iPad held upright).
 */
export function partCreateText(part: ColumnPart, width: number): string {
  const named = `${PART_CREATE_SIGN} ${columnPartTitle(part)}`;
  if (fitsHalf(width, Array.from(named).length)) return named;
  return fitsHalf(width, PART_CREATE.length) ? PART_CREATE : PART_CREATE_SIGN;
}

/**
 * r14-kg2 (ME17): such a text drawn with the app's plus sign instead of the typed „+“ – `sign` and the word after it („Fächer“,
 * „Kategorien“; '' for the plus alone). The estimate above keeps counting „+ “: the sign is about as wide.
 */
export function createSignParts(text: string): { sign: boolean; word: string } {
  if (text === PART_CREATE_SIGN) return { sign: true, word: '' };
  return text.startsWith(`${PART_CREATE_SIGN} `) ? { sign: true, word: text.slice(PART_CREATE_SIGN.length + 1) } : { sign: false, word: text };
}

/**
 * What a half of the row says (FK1-E1; the compartments half as the whole button did since r12fs/fs4):
 * - `icon`: only the symbol (the halves are too narrow even for one character, headPartsWithText);
 * - `none`: no entries – „Keine Fächer“/„Keine Kategorien“ (muted, only where it fits whole) and „Anlegen“, else `text` alone
 *   (partCreateText: „+ Fächer“, „+ Kategorien“, „Anlegen“ or „+“);
 * - `names`: the compartments' names („Mo · Di · Mi · Do · Fr“) or the labels' symbols (`icons`), where they fit whole;
 * - `count`: „Fächer · 5“, „Kategorien · 3“ – or only the number where the word does not fit.
 * Nothing is cut: a text shows only where the estimate (PART_GLYPH_PX) lets it in whole.
 */
export type HeadPartFace =
  | { kind: 'icon' }
  | { kind: 'none'; sayNone: boolean; text: string }
  | { kind: 'names'; text: string }
  | { kind: 'icons'; count: number }
  | { kind: 'count'; text: string };

/** The words of a part without entries („Keine Fächer“). */
export function partNoneText(part: ColumnPart): string {
  return part === 'slots' ? 'Keine Fächer' : 'Keine Kategorien';
}

/** The compartments half: `labels` = the compartments' names in their order. */
export function slotsPartFace(labels: readonly string[], headWidth: number): HeadPartFace {
  return partFace('slots', labels.length, headWidth, (w) => {
    const text = labels.join(SLOTS_ROW_SEPARATOR);
    return fitsHalf(w, Array.from(text).length) ? { kind: 'names', text } : null;
  });
}

/** The labels half: `count` labels, their symbols side by side where they fit (13 px and a 4-px gap each). */
export function labelsPartFace(count: number, headWidth: number): HeadPartFace {
  return partFace('labels', count, headWidth, (w) => (fitsHalf(w, 0, count * (PART_ICON_PX + PART_ICON_GAP)) ? { kind: 'icons', count } : null));
}

function partFace(part: ColumnPart, count: number, headWidth: number, many: (width: number) => HeadPartFace | null): HeadPartFace {
  if (!headPartsWithText(headWidth)) return { kind: 'icon' };
  const w = headPartWidth(headWidth);
  if (count === 0) {
    const sayNone = fitsHalf(w, Array.from(partNoneText(part)).length + PART_CREATE.length, PART_TEXT_GAP);
    return { kind: 'none', sayNone, text: sayNone ? PART_CREATE : partCreateText(part, w) };
  }
  const shown = many(w);
  if (shown) return shown;
  const word = `${columnPartTitle(part)} · ${count}`;
  if (fitsHalf(w, Array.from(word).length)) return { kind: 'count', text: word };
  // the number beside the symbol (R13-FK1-B3: the iPad held upright shows the state too); never a cut „1…“
  const number = String(count);
  return fitsHalf(w, number.length) ? { kind: 'count', text: number } : { kind: 'icon' };
}

/** The room kept round a field the sheet's list scrolls into view (sheetRevealY). */
export const SHEET_REVEAL_MARGIN = 8;

/**
 * R13-FK1-B1: the scroll position at which the phone's sheet (ColumnPartWindow) shows its focused field whole – or null when it is
 * in view already. The sheet rises over the on-screen keyboard and its list gets lower; a field near the list's end (a new
 * compartment or category, a name further down) would then lie under the list's lower edge. `top`/`height`: the field in the list's
 * content; `scrollY`/`viewHeight`: the list's scroll position and visible height. A field taller than the view shows its top.
 */
export function sheetRevealY(top: number, height: number, scrollY: number, viewHeight: number, margin = SHEET_REVEAL_MARGIN): number | null {
  if (!(viewHeight > 0)) return null;
  const above = Math.max(0, top - margin);
  if (above < scrollY) return above;
  const below = top + height + margin - viewHeight;
  if (below > scrollY) return Math.min(below, above);
  return null;
}

/** Where a part's window stands at the details (partWindowAtElement): the menus' rule and the height it may grow to. */
export interface PartWindowFrame {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  side: ElementSide;
}

/**
 * r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E33; Robin N257): the window of a column's part opened from the details' links
 * („Fächer …“, „Kategorien …“) – the menus' rule at an element (placeMenuAtElement, r14-mf) with the details' rectangle as the
 * element: under, over, beside the details on the side with more room, never on them, only else clamped – deliberately unlike E24
 * for a button in the details, so the details stay in view. `measured`: the window's height once measured (before: `estimate`); it
 * is placed with at most the room's height and may grow to `maxHeight` (its list scrolls beyond): under the details down to the
 * window's bottom edge, over them up to the room's top; beside them or clamped the whole room – grown there, it moves up (Nachbesserung
 * r14-kr2, R14-KR2-G1: it could only grow down to the edge from where it stood, so opened low in the calendar's tray its list was cut
 * and scrolled with hundreds of pixels free over it). `held`: the tallest it was while open, from its opening on with the room for
 * three more rows (partWindowReserve) – beside or clamped it stays where that height put it, so what one pressed does not move away. `room` (ElementRoom): the head bar stays free.
 * `near` (the link that opened it): beside the details the window stands at the link's height – its title on the link's line
 * (PART_WINDOW_LIFT), kept whole in the room – instead of centred on the tall panel, far from what opened it.
 */
export function partWindowAtElement(
  element: AnchorRect,
  width: number,
  measured: number | undefined,
  estimate: number,
  viewport: { width: number; height: number },
  room?: ElementRoom,
  near?: AnchorRect,
  held = 0,
  gap: number = MENU_GAP,
  edge: number = MENU_EDGE,
): PartWindowFrame {
  const lo = Math.max(0, Math.min(room?.top ?? 0, viewport.height)) + edge;
  const tallest = Math.max(0, viewport.height - edge - lo);
  const height = Math.min(measured ?? estimate, tallest);
  const spot = placeMenuAtElement(element, { width, height }, viewport, gap, edge, room);
  if (spot.side === 'below' || spot.side === 'above') {
    const grow = spot.side === 'above' ? element.y - gap - lo : viewport.height - edge - spot.top;
    return { left: spot.left, top: spot.top, width, maxHeight: Math.max(height, grow), side: spot.side };
  }
  const beside = spot.side !== 'clamped';
  const lowest = viewport.height - edge - Math.min(Math.max(height, held), tallest);
  const at = beside && near ? near.y + near.height / 2 - PART_WINDOW_LIFT : spot.top;
  return { left: spot.left, top: Math.max(lo, Math.min(at, lowest)), width, maxHeight: tallest, side: spot.side };
}

/**
 * Sammelrunde Los 1.0.2-D (R14-KR2-B3): the room a window beside its element keeps free below itself when it opens – three more rows
 * of its list (30 px with the mouse, 44 at the touch, 4 apart). Several entries made one after another leave it, and its „+“, where
 * they are; before, opened low it moved up with every new row, and the next press at the same spot hit another row.
 */
export function partWindowReserve(touch: boolean): number {
  return 3 * ((touch ? 44 : 30) + 4);
}

/** From the window's top to the middle of its title line (padding 14, the title's line 20 / 2): beside the details it stands there. */
export const PART_WINDOW_LIFT = 24;

/**
 * The row's name in the KW column (FK1-E1: „Fächer · Kategorien“) – two lines where the column is wide enough for „KATEGORIEN“
 * (from KW_NARROW_BELOW, 72 px), else the two parts' symbols (the iPad held upright: 64 px).
 */
export const SLOTS_ROW_NAME = 'Fächer · Kategorien';
