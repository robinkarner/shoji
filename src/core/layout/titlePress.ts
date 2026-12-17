// Ziehen oder Text (r13-u4, U-E8, N069 Frage 2) and (U-E9, N061 V331): the three states of a card's
// title, what moves it from one to the next, which keys ask for the deletion in which state, and whether a press belongs to the
// title's text or to the card. Pure and deterministic; titlePressOwner and onTitleText also run as worklets (the card's pan asks
// them in onTouchesDown – once per press, never per frame).
//
// - rest: the card is not chosen; every pull drags it (mouse from 4 px, touch after the 250-ms hold).
// - selected („gewählt“, after a click): details open, the title ready with the caret at the end (N024) – every pull still drags,
//   also over the text; Entf asks for the deletion (U-E9, V331), the Rücktaste deletes a character and writes (N421).
// - writing („schreibt“): only once the user really writes – a character typed or pasted, an arrow, Pos1/Ende or Umschalt key in
//   the title, a double (word) or triple click (whole title) on the text, a further click without movement exactly on the text of
//   the open title, or a new or duplicated item whose title opens marked. Then a press exactly on the text belongs to the text
//   (a pull marks; at the touch holding shows the system's loupe and selection), a press beside it (the inner padding, right of a
//   short line, the meta line, the grip) drags the card. Ends with Enter, Esc, a click away or a switch of the view.
//: inside the rectangles of the drawn title lines, each as wide as its line, plus TEXT_HIT_TOLERANCE px;
// the lines come from the same wrap as the card's height (core/layout/textWrap wrapLines).
// r14-tz (E56, N214-3): at the touch the text kept a press on its lines as soon as the title was open; beside the text –
// inside the field too (besideTextRects) – holding lifts the element as without an open title.
// r14-gl2 (G-E2, N214-3): the text keeps its presses only while it writes,
// at the touch as with the mouse (textKeepsPress). „Selected“ at the touch: a still surface lies over the whole field, a hold on
// the text lifts the element, a tap on the text sets the caret there itself (caretAtPoint) and writes (clickText).

import { rowOfPoint } from '@/core/domain/markdownCaret';

import { HYPHEN_GLYPH } from './hyphenation';
import { caretAtPoint as caretInDrawn, type CharBox } from './titleLayer';

/** The state of a card's (or new calendar block's) title (U-E8). */
export type TitleState = 'rest' | 'selected' | 'writing';

/**
 * What happens to a title:
 * - `select`: a click or tap without movement on the card (selects it, opens the title with the caret at the end);
 * - `type`: a character typed or pasted into the title;
 * - `navigate`: an arrow, Pos1/Ende or Umschalt key (also Strg/Cmd+A) in the title;
 * - `multiClick`: a double click (the word) or a triple click (the whole title) on the text;
 * - `clickText`: a further click without movement exactly on the text of the open title (the caret jumps there);
 * - `fresh`: a new or duplicated item opens with its title marked;
 * - `end`: Enter or Esc – the title closes, the selection stays;
 * - `away`: a click away or a switch of the view – the selection may go with it.
 */
export type TitleEvent = 'select' | 'type' | 'navigate' | 'multiClick' | 'clickText' | 'fresh' | 'end' | 'away';

/** The state after `event` in `state` (U-E8). */
export function titleStateAfter(state: TitleState, event: TitleEvent): TitleState {
  switch (event) {
    case 'end':
      return state === 'rest' ? 'rest' : 'selected';
    case 'away':
      return 'rest';
    case 'fresh':
    case 'multiClick':
      return 'writing';
    case 'select':
      return state === 'writing' ? 'writing' : 'selected';
    case 'type':
    case 'navigate':
    case 'clickText':
      // only an open title can be written in: at rest there is no field
      return state === 'rest' ? 'rest' : 'writing';
  }
}

/** A key press as the title and the board read it (KeyboardEvent fits). */
export interface TitleKey {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  /** A key of an input method's composition (marked text, iOS and Android keyboards): always the text's (N421). */
  isComposing?: boolean;
}

/**
 * What a key does to a card or block in `state` (U-E9):
 * - `ask`: the question – Entf at rest (the focused card or block) and while selected (the title is ready, caret at
 *   the end, nothing typed, nothing marked – there it deletes no character; N061 V331), the Rücktaste only at rest;
 * - `swallow`: the same key held down – a held key acts once;
 * - `write`: the key starts writing (U-E8: arrows, Pos1/Ende, Umschalt, Strg/Cmd+A, a character; N421: the Rücktaste in the open
 *   title, which deletes a character there) – the field then does as usual;
 * - `none`: nothing of this rule (writing: Entf and Rücktaste delete characters; Enter, Esc, Tab as always; a key of a composition).
 * With Strg, Cmd or Alt Entf and Rücktaste are no deletion of the card (word or line deletion in a field, browser keys).
 * N421 (Robin, iPad: the screen keyboard's delete key in the open title asked for the element's deletion –
 *): the Rücktaste never asks from an open title. Until then it asked while the title was only
 * selected (U-E9, a proposal of the Leitung for iPad and Mac keyboards, never confirmed by Robin).
 */
export function titleKeyAction(state: TitleState, k: TitleKey): 'ask' | 'swallow' | 'write' | 'none' {
  if (state === 'writing' || k.isComposing) return 'none';
  // N421: in the open title the Rücktaste is the text's – it deletes a character (held: one after another) and the title writes
  if (state === 'selected' && k.key === 'Backspace') return 'write';
  const mod = !!(k.ctrlKey || k.metaKey);
  if ((k.key === 'Delete' || k.key === 'Backspace') && !mod && !k.altKey) {
    // Umschalt+Entf (cut under Windows) in an open title is a key of the text, not of the card
    if (k.shiftKey && state === 'selected') return 'write';
    return k.repeat ? 'swallow' : 'ask';
  }
  if (state === 'rest') return 'none';
  if (k.key === 'Shift' || k.key === 'Home' || k.key === 'End' || k.key.startsWith('Arrow')) return 'write';
  if (mod && k.key.toLowerCase() === 'a') return 'write';
  if (!mod && !k.altKey && k.key.length === 1) return 'write';
  return 'none';
}

/** The second Entf (or Rücktaste) in the question confirms it; a held key acts once (U-E9); a key of a composition never (N421). */
export function confirmKeyAction(k: TitleKey): 'confirm' | 'swallow' | 'none' {
  if ((k.key !== 'Delete' && k.key !== 'Backspace') || k.ctrlKey || k.metaKey || k.altKey || k.shiftKey || k.isComposing) return 'none';
  return k.repeat ? 'swallow' : 'confirm';
}

/** How far around a drawn line a press still counts as „on the text“ (U-E8: „plus 2 px“). */
export const TEXT_HIT_TOLERANCE = 2;

/**
 * Where a title's text lies in the view whose presses are judged (the card's gesture area): the origin of the text (the inner
 * padding), its line height and the width of each drawn line (the same wrap as the card's height). `height`: how much of the
 * field shows – lines below it are not drawn.
 */
export interface TitleZone {
  left: number;
  top: number;
  lineHeight: number;
  widths: readonly number[];
  height?: number;
}

/** A rectangle in the coordinates of the view (the press). */
export interface TitleRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangles of the drawn title lines (each as wide as its line; lines below `height` are cut off). */
export function titleLineRects(zone: TitleZone): TitleRect[] {
  const out: TitleRect[] = [];
  for (let i = 0; i < zone.widths.length; i++) {
    const y = zone.top + i * zone.lineHeight;
    if (zone.height !== undefined && i * zone.lineHeight >= zone.height) break;
    out.push({ x: zone.left, y, width: Math.max(0, zone.widths[i]), height: zone.lineHeight });
  }
  return out;
}

/**
 * Is the point (x, y) – in the view's coordinates – on a drawn line of the title, with `tolerance` (default TEXT_HIT_TOLERANCE)
 * around it? The default is read in the body (L-01): the cards' and blocks' press worklets call this on the UI thread without a
 * tolerance, and a module value as a parameter default is no part of the closure there – natively a ReferenceError (r14-gf1).
 */
export function onTitleText(zone: TitleZone, x: number, y: number, toleranceOrDefault?: number): boolean {
  'worklet';
  const tolerance = toleranceOrDefault ?? TEXT_HIT_TOLERANCE;
  const rx = x - zone.left;
  const ry = y - zone.top;
  const lh = zone.lineHeight;
  const n = zone.widths.length;
  if (!(lh > 0) || n === 0) return false;
  const shown = zone.height === undefined ? n : Math.min(n, Math.ceil(zone.height / lh));
  if (shown <= 0 || rx < -tolerance || ry < -tolerance || ry > shown * lh + tolerance) return false;
  const at = Math.max(0, Math.min(shown - 1, Math.floor(ry / lh)));
  // the line under the point and its neighbours (the tolerance reaches over a line's edge into the next)
  for (let i = Math.max(0, at - 1); i <= Math.min(shown - 1, at + 1); i++) {
    const top = i * lh;
    if (ry >= top - tolerance && ry <= top + lh + tolerance && rx <= Math.max(0, zone.widths[i]) + tolerance) return true;
  }
  return false;
}

/**
 * Does the open title's text keep a press on its drawn lines in `state`? Only while it writes (U-E8), with the mouse and at the touch
 * alike (r14-gl2, G-E2, N214-3; from r14-tz until then, E56, at the touch as soon as the field was open). An open title that is
 * not written in yet leaves every pull and every hold to the element (U-E8, N069 question 2).
 */
export function textKeepsPress(state: TitleState): boolean {
  'worklet';
  return state === 'writing';
}

/**
 * Whom a press at (x, y) belongs to (U-E8, textKeepsPress): while the title writes, one exactly on a drawn line belongs to the text,
 * everything else – and every press at rest or selected – to the card (it drags). `zone` undefined: no title field, the card's.
 */
export function titlePressOwner(state: TitleState, x: number, y: number, zone: TitleZone | null | undefined): 'text' | 'card' {
  'worklet';
  if (!textKeepsPress(state) || !zone) return 'card';
  return onTitleText(zone, x, y) ? 'text' : 'card';
}

/**
 * The part of an open title field (`width` × `height`, in the field's own coordinates) that lies beside its text (r14-tz, E56): the
 * exact rest of onTitleText inside the field, as rectangles from the top down. At the touch the field lays a still surface over each
 * of them, so a finger beside the text never reaches the text input – neither the system's text gestures nor a field that goes away
 * under the finger can take the hold then.
 */
export function besideTextRects(zone: Pick<TitleZone, 'lineHeight' | 'widths'>, width: number, height: number, toleranceOrDefault?: number): TitleRect[] {
  const tolerance = toleranceOrDefault ?? TEXT_HIT_TOLERANCE;
  const lh = zone.lineHeight;
  if (!(lh > 0) || zone.widths.length === 0 || !(width > 0) || !(height > 0)) return [];
  const shown = Math.min(zone.widths.length, Math.ceil(height / lh));
  // the text's right edge changes only where a line's tolerance begins or ends
  const cuts = [0, height];
  for (let i = 0; i < shown; i++) cuts.push(i * lh - tolerance, (i + 1) * lh + tolerance);
  const ys = [...new Set(cuts.filter((y) => y >= 0 && y <= height))].sort((a, b) => a - b);
  const out: TitleRect[] = [];
  for (let k = 0; k + 1 < ys.length; k++) {
    const mid = (ys[k] + ys[k + 1]) / 2;
    let right = 0;
    for (let i = 0; i < shown; i++) {
      if (mid >= i * lh - tolerance && mid <= (i + 1) * lh + tolerance) right = Math.max(right, Math.max(0, zone.widths[i]) + tolerance);
    }
    if (right >= width) continue;
    const last = out[out.length - 1];
    if (last && last.x === right && last.y + last.height === ys[k]) last.height = ys[k + 1] - last.y;
    else out.push({ x: right, y: ys[k], width: width - right, height: ys[k + 1] - ys[k] });
  }
  return out;
}

/**
 * How tall one drawn line is (R14-TZ-B3): natively the system's text size enlarges the lines (up to MAX_FONT_SCALE), so the text's
 * rectangles and the surfaces beside it are reckoned with the lines as drawn. `fallback` while none is measured.
 */
export function drawnLineHeight(lines: readonly { y: number; height: number }[], fallback: number): number {
  if (lines.length === 0) return fallback;
  const last = lines[lines.length - 1];
  const each = (last.y + last.height - lines[0].y) / lines.length;
  return Number.isFinite(each) && each > 0 ? each : fallback;
}

/**
 * The caret a tap beside the text sets natively (r14-tz): the end of the drawn line at height `y` of the field, as the system does
 * in a text field – its last character, not the space the wrap hangs over the end. `lines`: the drawn lines in order.
 */
export function caretAtLineEnd(lines: readonly string[], lineHeight: number, y: number): number {
  if (lines.length === 0 || !(lineHeight > 0)) return 0;
  const at = Math.max(0, Math.min(lines.length - 1, Math.floor(y / lineHeight)));
  let offset = 0;
  for (let i = 0; i < at; i++) offset += lines[i].length;
  const line = lines[at];
  return offset + (at === lines.length - 1 ? line.length : line.trimEnd().length);
}

/**
 * The drawn lines of `text` as pieces of it, in order and together exactly `text` (r14-gl2): the spaces the wrap hangs over a line's
 * end (wrapLines leaves them out, the system reports them) and a hyphen it draws at a break (HYPHEN_GLYPH) belong to that line.
 * Undefined when the lines do not spell the text (a wrap of another text).
 */
export function linePieces(text: string, lines: readonly string[]): string[] | undefined {
  const starts: number[] = [];
  let at = 0;
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) while (at < text.length && text[at] === ' ') at += 1;
    let line = lines[i];
    if (!text.startsWith(line, at) && line.endsWith(HYPHEN_GLYPH) && text.startsWith(line.slice(0, -1), at)) line = line.slice(0, -1);
    if (!text.startsWith(line, at)) return undefined;
    starts.push(at);
    at += line.length;
  }
  if (lines.length === 0 || text.slice(at).trim() !== '') return undefined;
  return starts.map((s, i) => text.slice(s, i + 1 < starts.length ? starts[i + 1] : text.length));
}

/**
 * The caret a tap at (x, y) on a title sets (r14-gl2, G-E2, V651): the still surface over a selected title's field takes the tap at
 * the touch, so the app sets the caret itself. `lines`: the title's lines as drawn (the same wrap as the card's height, wrapLines,
 * or as the system reports them), `lineHeight` as drawn, `widthOf`: how wide a piece of a line is drawn (the caller measures;
 * nothing is measured here). The row by GL6's rule (rowOfPoint, G-E15): above the text its start, below it its end, else the row
 * hit – never rounded down to a line's start. In the row the nearest edge of a character, as the drawn title's layer reckons it
 * (titleLayer caretAtPoint); right of a line its end, before the spaces the wrap hangs over it. An empty title: 0. Lines that do not
 * spell the title, or a point that is no number: the end.
 */
export function caretAtPoint(text: string, lines: readonly string[], lineHeight: number, x: number, y: number, widthOf: (s: string) => number): number {
  const pieces = linePieces(text, lines);
  if (!pieces || !(lineHeight > 0) || Number.isNaN(x) || Number.isNaN(y)) return text.length;
  const row = rowOfPoint(y, lineHeight, pieces.length);
  if (row < 0) return 0;
  if (row >= pieces.length) return text.length;
  let start = 0;
  for (let i = 0; i < row; i++) start += pieces[i].length;
  // the spaces at a line's end hang over it (the caret stands before them), the last line keeps its own
  const line = row === pieces.length - 1 ? pieces[row] : pieces[row].trimEnd();
  const boxes: CharBox[] = [];
  let prefix = '';
  for (const c of Array.from(line)) {
    const left = widthOf(prefix);
    prefix += c;
    const right = widthOf(prefix);
    for (let k = 0; k < c.length; k++) boxes.push({ left, right, top: 0, bottom: lineHeight });
  }
  return start + caretInDrawn(line, boxes, x, 0).at;
}
