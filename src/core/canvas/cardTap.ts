// What a tap on a pinboard card does (r13-u3 requirement 1, U-E4; N061 V349).
// From 768 px a tap chooses a card WITHOUT the details panel (the panel only on „⋯ › Details“ or the key I); a second tap on the
// card that is chosen alone – or a double tap – writes a note or a document in the card itself. An item card is a Kasterl: its tap
// puts the caret into its title in the card as on the board (U-E8 „gewählt“), not below 40 % (the title level only chooses). An
// image card only chooses (nothing to write in it). Below 768 px a tap opens the card's route (after „Größe ändern“ it chooses).
// Shift (mouse) and „Auswählen“ (touch) add or take out. Pure and deterministic; the surface asks it once per tap, never per frame.
// Who owns a press: the text or the card while it is written (cardPressOwner), and the card's controls beside it – grips, „⋯“ –
// before a connection's line below them (onCardControls, R13-Z0-B5).

import type { CanvasCardKind } from '@/core/domain/types';
import { CARD_CHECKBOX_RIGHT } from '@/core/layout/cardCheckbox';

import { type CardDetail, ESTIMATE } from './autoSize';
import type { Rect } from './geometry';

/** The answer: add/take out, open the route, choose, choose and put the caret into the item's title, write in the card. */
export type CardTapAction = 'toggle' | 'route' | 'choose' | 'title' | 'write';

export interface CardTapInput {
  kind: CanvasCardKind;
  /** Shift held (mouse) or the touch mode „Auswählen“. */
  toggle: boolean;
  /** Below 768 px (the phone: a tap opens the card's route). */
  narrow: boolean;
  /** The phone's „Größe ändern“ shows this card's grips (a tap then chooses). */
  sizing: boolean;
  /** Before this tap the card was the only chosen one. */
  chosenAlone: boolean;
  /** The card is being edited already (an item's title in the card). */
  editing: boolean;
  /** The zoom level of the faces (autoSize cardDetail). */
  level: CardDetail;
}

/** Notes and documents are written in the card itself (U-E4: „Notiz und Dokument gleich“). */
export function writesInCard(kind: CanvasCardKind): boolean {
  return kind === 'note' || kind === 'document';
}

export function cardTapAction(t: CardTapInput): CardTapAction {
  if (t.toggle) return 'toggle';
  if (t.narrow && !t.sizing) return 'route';
  // the phone after „Größe ändern“: the tap chooses only (its grips), nothing is written under the user's finger
  if (t.narrow) return 'choose';
  if (writesInCard(t.kind)) return t.chosenAlone && !t.editing ? 'write' : 'choose';
  if (t.kind === 'item') return t.level === 'title' || t.editing ? 'choose' : 'title';
  return 'choose';
}

/**
 * r13-u3 requirement 5 (U-E8 „Ziehen oder Text“ on the pinboard): while a note's or a document's text is written in its card, the
 * card keeps a drag band inside its own box – its inner edge along the left, right and bottom side (`band`) and its head band from
 * the top (`head`: a note's top padding, a document's eyebrow and title). Everything between belongs to the text (a pull marks,
 * holding shows the loupe). World units; the connection points of Z0 lie outside the card (Z-E3), nothing here reaches there.
 */
export interface CardWriteZone {
  band: number;
  head: number;
}

/**
 * Whom a press at (x, y) – card-local world units – on a card of `width` × `height` belongs to: `zone` null (at rest, chosen, an
 * item's title) → always the card (every pull drags, also over the text); in writing the head band and the edge band are the
 * card's ('card': it drags), the rest the text's; a press outside the card's box (its floating toolbar) is neither ('outside').
 * A worklet: the card's pan asks it once per press (onTouchesDown), never per frame.
 */
export function cardPressOwner(zone: CardWriteZone | null, x: number, y: number, width: number, height: number): 'text' | 'card' | 'outside' {
  'worklet';
  if (x < 0 || y < 0 || x > width || y > height) return 'outside';
  if (!zone) return 'card';
  if (x < zone.band || x > width - zone.band || y < zone.head || y > height - zone.band) return 'card';
  return 'text';
}

/** The chosen card's ring: its outer edge this far outside the card, screen px (SPEZ §6.3, radius 11 there). */
export const CARD_RING_OUT = 3;

/**
 * The row above a chosen card, screen px whatever the zoom (R13-GK4-B2, -G1, -B7; Entscheid der Leitung 2026-11-15 nach N043, SPEZ
 * §6.3 „innen“ überholt): the „⋯“ of EVERY kind over the top-right corner – its face 28 × 28 flush with the card's right edge, its
 * bottom 4 px above the ring (`lift` = ring 3 + 4 above the card), never over the card's text; at the touch its hit of 44 reaches
 * 8 px beyond the right edge and 16 px up, the face flush as with a mouse. An item card's field chip over the top-left corner, flush
 * with the left edge, on the same line. The middle of each edge (± `middle`) stays free, so an arrow arriving there shows its head.
 */
export const CARD_ROW = {
  face: 28,
  hit: { mouse: 28, touch: 44 },
  lift: CARD_RING_OUT + 4,
  middle: 16,
  /** The chip's chevron (14) with the gap before it (4). */
  chevron: 18,
} as const;

/** Where an item card's field chip stands: above at the left with its chevron, above without it, or below the card at the left. */
export type FieldChipPlace = 'full' | 'compact' | 'below';

/**
 * The field chip's place on a card `cardWidth` screen px wide (`chipWidth`: the chip with its chevron, screen px; 0 = not measured
 * yet): above while it ends before the free middle of the top edge; else without its chevron; else below the card (G1, Leitung).
 * A worklet: the chip's animated style asks it per zoom frame (no render), the surface's tap once per press.
 */
export function fieldChipPlace(cardWidth: number, chipWidth: number): FieldChipPlace {
  'worklet';
  const room = cardWidth / 2 - CARD_ROW.middle;
  if (chipWidth <= room) return 'full';
  if (chipWidth - CARD_ROW.chevron <= room) return 'compact';
  return 'below';
}

/**
 * The size grips' hit band across a card's right and bottom edge, screen px whatever the zoom (r12c/p17b requirement 5; r13-gk4
 * had one corner grip instead – back with r14-pw, E27, N214).
 */
export const GRIP_BAND = { mouse: 12, touch: 44 } as const;

/**
 * How far a grip's band reaches into the card, screen px: half the band, at most a quarter of the card's size on the screen (on a
 * small card the band would cover it; r12fs/fs10). The rest lies outside. A worklet: the grips' mappers call it per zoom frame.
 */
export function gripInset(band: number, screenSize: number): number {
  'worklet';
  return Math.min(band / 2, screenSize / 4);
}

/**
 * How far the right band may reach into a card, screen px (R14-PW-B1, -G1; N214): an item
 * card's circle (CardCheckbox, W20) stands at the right in the middle – its band lies above the circle's hit but ends where the
 * drawn circle begins (CARD_CHECKBOX_RIGHT world units in from the edge), so a finger on the pill pulls and a tap on the circle
 * ticks. Without a circle there is no such bound. A worklet.
 */
export function bandInnerMax(circle: boolean, zoom: number): number {
  'worklet';
  return circle ? CARD_CHECKBOX_RIGHT * zoom : Number.POSITIVE_INFINITY;
}

/**
 * The grip pill (E27, the form before GK4: r12fs/fs10 requirement 6), screen px: 6 thick, 24 long (at the touch 28), 32 with the
 * mouse on its band; its middle on the ring's middle line (RING_MIDDLE outside the edge). With a connection at its edge the middle
 * stays free (± `free`, as CARD_ROW.middle) and the pill begins `gap` after it towards the bottom-right corner; shorter than
 * `least` it is left out (the band stays).
 */
export const GRIP_PILL = { thick: 6, long: 24, longTouch: 28, hover: 32, free: CARD_ROW.middle, gap: 4, least: 10, freeTouchLeast: 8, touchShown: 16 } as const;

/** RADIUS.card of the theme in world units (the ring's arc at a card's corner; tests/unit/radien.test.ts checks it is the same). */
export const CARD_CORNER = 8;

/**
 * How far a line at `at` (screen px) moves to the nearest whole device pixel (`dpr` device pixels per px): Sammelrunde Los 1.0.2-C
 * (R14-PW-G2) – a pill's middle on a half pixel smeared its 1-px frame over two rows (the bottom pill brownish beside the sharp
 * right one, the accent mixed half with the ground). The pills stand by it across their edge, whatever the card's height. A worklet.
 */
export function pixelSnap(at: number, dpr: number): number {
  'worklet';
  const d = dpr > 0 ? dpr : 1;
  return Math.round(at * d) / d - at;
}

/**
 * The free middle's half length on an edge with a connection, screen px (E27: ± GRIP_PILL.free, the arrow's head shows there).
 * Sammelrunde Los 1.0.2-C (R14-PW-G3; the mock-up at 820 × 1180 shows the pill): at the touch it gives way – down to
 * GRIP_PILL.freeTouchLeast – where the pill beside it would be shorter than GRIP_PILL.touchShown or left out (a short note with an
 * arrow at a small zoom: „Wer fährt mit?“, 66 px high at 80 %, had none). `edge` the edge's length, `arc` its corner's arc
 * (CARD_CORNER × zoom), screen px. With a mouse always GRIP_PILL.free. One rule for the pill (pillPlace) and the band (gripBands).
 * A worklet.
 */
export function freeMiddle(edge: number, arc: number, touch: boolean): number {
  'worklet';
  if (!touch) return GRIP_PILL.free;
  const room = edge / 2 - arc - GRIP_PILL.gap - GRIP_PILL.touchShown;
  return Math.max(GRIP_PILL.freeTouchLeast, Math.min(GRIP_PILL.free, room));
}

/**
 * Whether a card has the bottom (height) pill (E27, as before GK4; N237): a note and
 * a document always – also while their text is written in them (r14-gl6, N378; before r13-u3
 * left it out then) –, an item or image card only with a fixed height (an item's height follows its title, an image's its
 * picture). The right (width) pill every card has.
 */
export function hasHeightPill(kind: CanvasCardKind, fixedHeight: boolean): boolean {
  return (kind !== 'item' && kind !== 'image') || fixedHeight;
}

/**
 * How far the grips' bands may reach into a card written at the touch, screen px (r14-gl6, G-E16): its padding × zoom – inside it
 * the finger is on the text and writes (a tap after the last line, a selection to the end); never deeper than gripInset (the bands
 * keep their 44 px, more lies outside). With a mouse or a card not written: no bound. A worklet.
 */
export function writeBandInset(writing: boolean, touch: boolean, zoom: number): number {
  'worklet';
  return writing && touch ? ESTIMATE.padding * zoom : Number.POSITIVE_INFINITY;
}

/**
 * The floating toolbar's least distance from the area's top and right edge, screen px (r14-gl6, Teil L; 6 since its Nachbesserung,
 * before 8: a card 48 px below the area's top – the pinboard opened at 100 % – keeps the mouse's toolbar of 36 above it, 6 from the
 * edge and 6 from the card, without a camera move).
 */
export const TOOLBAR_EDGE = 6;

/** The gap between a written card's top and its floating toolbar above it, screen px (the ring lies 1–3 px out, CARD_RING_OUT). */
export const TOOLBAR_GAP = 8;
/** The least gap left there where the toolbar moved down to TOOLBAR_EDGE (R14-GL6-G2: 6 to 8 px, never on the card's edge). */
export const TOOLBAR_GAP_LEAST = 6;

/**
 * The room a written card's top needs below the area's top for its floating toolbar `barHeight` high above it, screen px (r14-gl6
 * Nachbesserung, R14-GL6-G1/G2: the toolbar never lies on the card's text, its edge or its ring): the toolbar at TOOLBAR_EDGE and
 * TOOLBAR_GAP_LEAST above the card. A worklet.
 */
export function toolbarRoom(barHeight: number): number {
  'worklet';
  return TOOLBAR_EDGE + barHeight + TOOLBAR_GAP_LEAST;
}

/**
 * Where the floating toolbar of a card written in its place moves to stay in the area (r14-gl6, Teil L, PW-13: the area clips its
 * content – the toolbar above a card at the area's top was cut off and took no press): `left`/`top` its natural place relative to
 * the area (above the card's top-left corner), `width` its size, all screen px. It docks at TOOLBAR_EDGE below the area's top –
 * one continuous rule, no jump: below a card whose top went out at the top it stays there as a layer over the card (the writing
 * camera keeps the caret's line below it; a card whose top is in view gets the room above it, cameraWithToolbarRoom) –, left so
 * its right end stays TOOLBAR_EDGE before the area's right edge, never past its left edge. Never below the card (Nachbesserung,
 * R14-GL6-G4: far from the line written, over the neighbours). Without a known area (`areaWidth` 0) it stays. A worklet: the
 * toolbar's mapper.
 */
export function toolbarClamp(t: { left: number; top: number; width: number; areaWidth: number }): { dx: number; dy: number } {
  'worklet';
  if (!(t.areaWidth > 0)) return { dx: 0, dy: 0 };
  const dy = Math.max(0, TOOLBAR_EDGE - t.top);
  const target = Math.max(0, Math.min(t.left, t.areaWidth - TOOLBAR_EDGE - t.width));
  return { dx: target - t.left, dy };
}

/** A neighbour card for the toolbar's side: its rectangle (world units) and how much covering it costs (toolbarSide). */
export interface ToolbarNeighbour extends Rect {
  /** 1 for a card with text to read (note, document, item), less for an image (its edge covered loses less). */
  weight: number;
}

/** What covering an image's edge costs against covering a text (toolbarSide): half. */
export const TOOLBAR_IMAGE_WEIGHT = 0.5;

/**
 * r14-gl5 Sammelrunde (R14-GL6-B11; G4 „nichts deckt Fremdes zu“): the side the floating toolbar of a card written in aligns to –
 * 'left' (its left end at the card's left edge, as before) or 'right' (its right end at the card's right edge). Only a toolbar
 * wider than the card can lie over a neighbour beside it: it then takes the side where it covers less of the neighbours in its
 * band above the card (the area covered, weighted by ToolbarNeighbour weight; a tie stays left). `card` and `others` in world
 * units, `barWidth` and `barHeight` the toolbar's size and `gap` its gap above the card, in world units too (screen px / zoom).
 */
export function toolbarSide(card: Rect, barWidth: number, barHeight: number, gap: number, others: readonly ToolbarNeighbour[]): 'left' | 'right' {
  if (!(barWidth > card.width + 0.5)) return 'left';
  const top = card.y - gap - barHeight;
  const bottom = card.y - gap;
  const covered = (left: number): number => {
    let sum = 0;
    for (const o of others) {
      const w = Math.min(left + barWidth, o.x + o.width) - Math.max(left, o.x);
      const h = Math.min(bottom, o.y + o.height) - Math.max(top, o.y);
      if (w > 0 && h > 0) sum += w * h * o.weight;
    }
    return sum;
  };
  return covered(card.x + card.width - barWidth) + 0.5 < covered(card.x) ? 'right' : 'left';
}

/**
 * The least way of a grip's pull before it starts, screen px (r14-gl6, PW-8; N378 „wackeln“): 5 with a mouse, 8 at the touch
 * (a finger's jiggle on a tap is no pull); the double tap that gives the height back takes a jiggle up to `resetSlop`. Gebrauchsprobe
 * 1.1-GL (GP4, GP-21): 3 took a click's jiggle of 3 px as a pull – Windows counts a press as a drag only beyond 4 px (SM_CXDRAG),
 * so a click with up to 4 px of jiggle on either axis never writes (here, and the release's net way in sizeChanged).
 */
export const GRIP_LEAST = { mouse: 5, touch: 8, resetSlop: 10 } as const;

/**
 * Whether a pull's release changes the card's size (r14-gl6, PW-7): another grid width (8) or a height at least 2 world px away.
 * Without one the grip puts the start's size back and writes nothing (no entry, no toast). `least` (world px, the grip's least way
 * divided by the zoom): a release less than that away from the start on both axes is no change either (GP4: a jiggle that crossed
 * the least way on the diagonal and came back is a click, not a pull). A worklet.
 */
export function sizeChanged(startWidth: number, startHeight: number, width: number, height: number, least = 0): boolean {
  'worklet';
  if (Math.abs(width - startWidth) < least && Math.abs(height - startHeight) < least) return false;
  return Math.round(width / 8) * 8 !== Math.round(startWidth / 8) * 8 || Math.abs(height - startHeight) >= 2;
}

/** The middle line of the chosen card's ring (2 px wide, its outer edge CARD_RING_OUT outside the card), screen px from the edge. */
export const RING_MIDDLE = CARD_RING_OUT - 1;

/**
 * Where a pill stands on its edge, screen px from the edge's start (top or left); `length` 0 = no pill. `room`: the most it may
 * grow to under the mouse – beside the middle up to the ring's arc from `start` towards the corner, in the middle the mouse's 32.
 */
export interface PillPlace {
  start: number;
  length: number;
  room: number;
}

/**
 * The place of a size pill on a card's right or bottom edge (E27; r14-pw requirement 1): `edge` the edge's length on the screen
 * (world × zoom), `corner` the card's corner radius in world units (RADIUS.card), `arrow` a connection begins or ends at this edge
 * (edgeSidesOf), `long` the pill's length (GRIP_PILL long or longTouch). Without a connection in the middle of the edge, whole (as
 * before GK4); with one from `free` + `gap` after the middle towards the corner, only on the straight part of the ring (up to the
 * corner's arc, `corner` × zoom before the end) – shortened there, left out below `least`. A worklet: the pills' mappers ask it per
 * zoom frame.
 */
export function pillPlace(edge: number, zoom: number, corner: number, arrow: boolean, long: number, freeHalf?: number): PillPlace {
  'worklet';
  // no module value as a parameter default in a worklet (L-01): the default in the body
  const free = freeHalf === undefined ? GRIP_PILL.free : freeHalf;
  const arc = corner * zoom;
  const straightEnd = edge - arc;
  const mid = edge / 2;
  // in the middle as before GK4: whole, the mouse's 32 about its middle
  if (!arrow) return { start: mid - long / 2, length: long, room: GRIP_PILL.hover };
  // `free`: the free middle's half length (freeMiddle; at the touch it may give way, R14-PW-G3)
  const start = mid + free + GRIP_PILL.gap;
  const length = Math.min(straightEnd, start + long) - start;
  return length >= GRIP_PILL.least ? { start, length, room: straightEnd - start } : { start, length: 0, room: 0 };
}

/**
 * What a card shows at or beside it now (R13-Z0-B5), screen px: its grips' band (GRIP_BAND; 0 = no grips), whether the bottom grip
 * is there and the sides with a connection (`arrows`: bits 1 << side of edges.ts – the band leaves the middle ± GRIP_PILL.free of
 * such a side to the arrow, E27), whether an item card's circle stands at its right (`circle`: the right band reaches into the card
 * only up to it, bandInnerMax); the hit of its „⋯“ over the top-right corner (28, at the touch 44; 0 = none) and an item card's
 * field chip with its chevron (0 = none) – over the top-left corner or below the card (fieldChipPlace), its hit as high as the „⋯“'s.
 */
export interface CardControlsBeside {
  band: number;
  heightGrip: boolean;
  arrows: number;
  circle: boolean;
  menu: number;
  chip: number;
  /** r14-gl6 (G-E16): the card's text is written in it – at the touch the bands reach in only its padding (writeBandInset). */
  writing?: boolean;
}

/** The bits of the right and the bottom side in `CardControlsBeside.arrows` (edges.ts SIDE_RIGHT 1, SIDE_BOTTOM 2). */
export const ARROW_RIGHT = 1 << 1;
export const ARROW_BOTTOM = 1 << 2;

/**
 * The grip bands of a card (r14-pw, E27): the right band from its top down over the square below the bottom-right corner (R14-PW-B3:
 * the square no band had – on a note of one line at the touch the right band was 44 wide but only 25–29 long; now it is at least
 * the band long; without a bottom band only to the card's bottom edge, at least the band long, R14-PW-B6), the bottom band from its left to where that square begins – each `inset` (gripInset; the right one at most
 * `innerMax`, bandInnerMax) inside its edge and `band` wide, screen px. With a connection at a side the middle of that band
 * (± GRIP_PILL.free) is left to the arrow: the band is two pieces, `a` before the middle and `b` after it (without one `a` runs the
 * whole length and `b` is 0 long). Offsets along the edge from its start, screen px. `writeMax` (writeBandInset, r14-gl6): how far
 * both bands may reach into a card written at the touch. A worklet: the bands' mappers and the surface's tap (onCardControls) share it.
 */
export function gripBands(width: number, height: number, band: number, heightGrip: boolean, arrows: number, innerMax: number, cornerArc?: number, writeMax?: number): {
  insetR: number;
  insetB: number;
  /** The bands' thickness across their edge, screen px: `band`, less what the write bound keeps out of the card (r14-gl6). */
  thickR: number;
  thickB: number;
  right: { a: number; bFrom: number; bTo: number };
  bottom: { a: number; bFrom: number; bTo: number };
} {
  'worklet';
  // the free middle of each side (freeMiddle: at the touch it gives way where the pill would be left out, R14-PW-G3); `arc` the
  // corner's arc on the screen (CARD_CORNER × zoom; the default in the body – no module value as a parameter default, L-01)
  const arc = cornerArc === undefined ? CARD_CORNER : cornerArc;
  const touch = band >= GRIP_BAND.touch;
  const freeR = freeMiddle(height, arc, touch);
  const freeB = freeMiddle(width, arc, touch);
  const most = writeMax === undefined ? Number.POSITIVE_INFINITY : writeMax;
  // how far each band reaches out beyond its edge – the same written or not: the write bound shortens a band inside the card, it
  // never pushes it further out (R13-U3-B11: the near edge of a neighbour 6 px beside a written note stays the neighbour's)
  const baseR = Math.min(gripInset(band, width), innerMax);
  const baseB = gripInset(band, height);
  const outR = band - baseR;
  const outB = band - baseB;
  const insetR = Math.min(baseR, most);
  const insetB = Math.min(baseB, most);
  // with a bottom band down to the corner square's end, as far as that band reaches out; without one (an item card of fixed height
  // without the bottom grip) to the card's bottom edge, at least the band long (R14-PW-B6: before, a short item card's band at the
  // touch reached 33–37 px below the card and took a press on the corner of the card under it)
  const rightEnd = heightGrip ? Math.max(0, height + outB) : Math.max(height, band);
  const bottomEnd = Math.max(0, width - insetR);
  const split = (end: number, mid: number, arrow: boolean, free: number) => {
    if (!arrow) return { a: end, bFrom: end, bTo: end };
    const a = Math.max(0, Math.min(end, mid - free));
    const bFrom = Math.min(end, mid + free);
    return { a, bFrom, bTo: end };
  };
  return {
    insetR,
    insetB,
    thickR: insetR + outR,
    thickB: insetB + outB,
    right: split(rightEnd, height / 2, (arrows & ARROW_RIGHT) !== 0, freeR),
    bottom: heightGrip ? split(bottomEnd, width / 2, (arrows & ARROW_BOTTOM) !== 0, freeB) : { a: 0, bFrom: 0, bTo: 0 },
  };
}

/**
 * Whether a press at (x, y) – world units – lies on one of the controls a card (`r`, world units) shows beside it: a grip's band
 * (gripBands; never the free middle of a side with a connection – there the arrow takes it, R13-GK4-B2), its „⋯“ above its
 * top-right corner or an item card's field chip (CARD_ROW). r13-z0 (R13-Z0-B5, Anf. 4 „Griffe und ‚⋯‘ bleiben treffbar“): a
 * connection's line runs below the cards and their controls – there it never takes the press, the control keeps it.
 */
export function onCardControls(x: number, y: number, r: Rect, zoom: number, c: CardControlsBeside): boolean {
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  if (c.band > 0) {
    const g = gripBands(r.width * zoom, r.height * zoom, c.band, c.heightGrip, c.arrows, bandInnerMax(c.circle, zoom), CARD_CORNER * zoom, writeBandInset(!!c.writing, c.band >= GRIP_BAND.touch, zoom));
    // card-local screen px
    const sx = (x - r.x) * zoom;
    const sy = (y - r.y) * zoom;
    const inPieces = (along: number, p: { a: number; bFrom: number; bTo: number }) => (along >= 0 && along <= p.a) || (along >= p.bFrom && along <= p.bTo && p.bTo > p.bFrom);
    const rx = r.width * zoom - g.insetR;
    if (sx >= rx && sx <= rx + g.thickR && inPieces(sy, g.right)) return true;
    const by = r.height * zoom - g.insetB;
    if (c.heightGrip && sy >= by && sy <= by + g.thickB && inPieces(sx, g.bottom)) return true;
  }
  if (c.menu <= 0) return false;
  // the row's hit: from `lift` above the card up by the hit's height
  const rowTop = r.y - (CARD_ROW.lift + c.menu) / zoom;
  const rowBottom = r.y - CARD_ROW.lift / zoom;
  const pad = (c.menu - CARD_ROW.face) / 2;
  if (x >= right - (CARD_ROW.face + pad) / zoom && x <= right + pad / zoom && y >= rowTop && y <= rowBottom) return true;
  if (c.chip > 0) {
    const place = fieldChipPlace(r.width * zoom, c.chip);
    const width = (place === 'full' ? c.chip : c.chip - CARD_ROW.chevron) / zoom;
    const top = place === 'below' ? bottom + CARD_ROW.lift / zoom : rowTop;
    if (x >= r.x && x <= r.x + width && y >= top && y <= top + c.menu / zoom) return true;
  }
  return false;
}
