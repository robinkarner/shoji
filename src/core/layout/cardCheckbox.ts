// Round checkbox on board cards, calendar blocks and tray chips (Robin N038 Punkt 1, N042; r12s/p04): where it sits, how
// large its hit area is and how much room the title leaves for it. Pure geometry shared by the views and the board's title
// measurement – if both did not use the same numbers, the board would wrap titles at a different width than the card renders
// them and spring after loading (Runde 11 D9).
//
// Placement (r12fs/fs7, Robin N056 Punkt 1: „hackensymbol nicht vertikal in feld zentriert … eveutell auch etwas größer“; FS-E1):
// on the board card, the phone card and the pinboard's item card in the vertical middle of the card at the right, whatever its
// height – the views centre it by flex layout, no measurement; in the tall calendar block at the top right on the first title
// line; in one-row forms (short block, tray chip) centred at the end of the row. Overrides the r12s/p04 placement „bottom right
// like the original done tick“ (Robin N038 „ich fand das orginal mit den hacken perfekt“; Z14) – the circle stays at the right.
// r14-ks (E22, Robin N236: „dieses Punkteformat … wertvolle Breite wegnimmt … überleg, ob es nicht generell weggehört“): no grip
// any more – no dots, no 44-px grip of the mobile web, none in calendar blocks and tray chips. The circle stands where it stood
// natively and with the mouse (17 px in) in every input mode, and the title runs up to it (reserve 32, before 61 in the mobile web).
// r13-u6 (U-E10): an appointment shows a quiet calendar sign in the same box on cards and chips (same title width), and nothing
// in calendar blocks (the title takes the width: blockTextLayout `checkbox: false`, compactTextWidth `checkbox: false`).
// r14-gp (E35, Robin N265: „diese 2 Reihen vertikalen Punkte, ganz oben dezent im Eck, ganz klein … kaum Breite nehmend … für alle
// größeren Devices“): the corner dots come back from 768 px on, in the form before r14-ks (2 × 2 dots of 2 px, 2 px apart) but
// without any grip: they lie in the element's padding and take no width – title, checkbox and line breaks stay exactly as after
// r14-ks (gripDotsPlace and the forms below; their visibility gripDotsOpacity). Where the corner keeps no 2 px of air to text and
// checkbox, there are none.
// r14-gk (E41, Robin N293: „Kalender würde ich sie eher ganz weglassen … Das sind halt einfach Einträge“): the calendar carries no
// dots any more (blocks, all-day items, sections, tray chips, its drag ghost) – its forms are gone (blockGripDots, blockSignRows,
// chipGripDots, GRIP_DOTS_INSET_CALENDAR); the board's cards keep theirs (cardGripDots, outer 7–13 px from the right).
// Offsets are measured from the host's outer edges (border included), the way an absolutely positioned sibling sees them.

import { DENSITY, type Density } from './density';

/** Card frame (Plan §7.4): 1-px border; inner padding left 13 (3-px stripe + 10), right 10. */
export const CARD_BORDER = 1;
export const CARD_PAD_LEFT = 13;
export const CARD_PAD_RIGHT = 10;
/** Visual diameter of the card checkbox (r12fs/fs7: 18 → 20, „eveutell auch etwas größer“). */
export const CARD_CHECKBOX_SIZE = 20;
/**
 * Right offset of the card checkbox, in every input mode (V283: size and place as before; r14-ks: the place it had natively and
 * with the mouse – left of where the grip dots stood, outer 7–13 px from the right, with 4 px of air).
 */
export const CARD_CHECKBOX_RIGHT = 17;
/** Space between title (and meta line) and the checkbox. */
export const CHECKBOX_TEXT_GAP = 6;
/** Hit area with a fine pointer: the visual plus 3 px on every side (touch: the caller passes 44, Plan §7.2). */
export const CARD_CHECKBOX_HIT_MOUSE = CARD_CHECKBOX_SIZE + 6;

/** Visual diameter in calendar blocks and tray chips („kleiner“, r12s/p04 req. 3): a 15-min block is only 12 px tall. */
export const SMALL_CHECKBOX_SIZE = 14;
/** Hit area of the small checkbox with a fine pointer (touch: 44). */
export const SMALL_CHECKBOX_HIT_MOUSE = SMALL_CHECKBOX_SIZE + 8;
/** Calendar block: the old tick sat 4 px inside the 1-px border. */
const BLOCK_CHECKBOX_RIGHT = 5;
/** Calendar block frame (DayColumn `styles.block`): 1-px border, vertical padding 5, compact 4 (all-day row, sections, < 40 px). */
export const BLOCK_BORDER = 1;
export const BLOCK_PAD_Y = 5;
export const BLOCK_PAD_Y_COMPACT = 4;

/**
 * Tick inside the done fill (Checkbox): the same parity as the circle, so the rest on either side is a whole pixel – no half
 * pixel the browser rounds off (the old `round(0.62 · size)` put an 11-px tick 0.5 px off in an 18-px circle). 20 → 14, 18 → 12,
 * 14 → 10: about 70 % of the circle, the tick's width about 47 % (r12fs/fs7, „größer“).
 */
export function checkTickSize(size: number): number {
  return size - 2 * Math.round(0.15 * size);
}
/**
 * The appointment's calendar sign (r13-u6, U-E10) stands in the checkbox's box: its glyph 2 px smaller than the circle on cards
 * (20 → 18: the drawn calendar is then about 14 × 15 px, quieter than the 20-px ring), as large as the box in the small forms
 * (chip 14), where 2 px less would leave a 9-px glyph.
 */
export function eventGlyphSize(size: number): number {
  return size >= 18 ? size - 2 : size;
}
/** The sign's stroke in pixels at every size: as thick as the open ring (Checkbox RING). */
export const EVENT_MARK_STROKE = 1.5;
/** Title reserve in blocks: the checkbox plus 4 px (the reserve the done tick had). */
export const BLOCK_CHECKBOX_RESERVE = SMALL_CHECKBOX_SIZE + 4;
/** Room a block keeps for its title beside the checkbox; narrower blocks (many overlaps) show none. */
export const BLOCK_CHECKBOX_MIN_ROOM = 32;
/** Smallest block width that shows a checkbox: its offset, the circle and the title room. */
export const BLOCK_CHECKBOX_MIN_WIDTH = BLOCK_CHECKBOX_RIGHT + SMALL_CHECKBOX_SIZE + BLOCK_CHECKBOX_MIN_ROOM;
/** Tray chip: the checkbox ends 9 px inside the outer right edge (1-px border + the 8 px beside the old tick). */
const CHIP_CHECKBOX_RIGHT = 9;

interface CardCheckboxGeometry {
  /** Visual circle: size and offset from the host's outer right edge; vertically in the middle of the card (flex layout). */
  visual: { right: number; size: number };
  /**
   * Hit area: offset from the same edge, vertically centred on the card as well. The view clamps its height to the card plus
   * the overhang on both sides (`maxHeight: '100%'` of a box that reaches out by `overhang`).
   */
  hit: { right: number; width: number; height: number };
  /**
   * How far the hit area may reach above and below the card (P04-B2): a one-line compact card is 32 px tall, the touch area
   * 44 px – like `hitSlop` in Plan §7.2 („kompakt 32 px + hitSlop“, which RN-Web ignores, L-10). At most half the card gap:
   * two stacked cards meet in the middle of the gap, neither takes a press nearer to the other (with the full 6 px the lower
   * card won 6 of the 8 px, measured). So a one-line compact card at touch gets 44 × 40 – the pitch of the stack; 44 px tall
   * would need a wider gap. 0 with a mouse and in the comfortable density.
   */
  overhang: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Board card, phone card and the pinboard's item card: visual at the right, in the vertical middle of the card at every height
 * (r12fs/fs7); hit area centred on it and inside the card – except where the card is lower than the area (compact at touch):
 * there it reaches out by `overhang`. `hitSize` comes from the view: `controlSize(CARD_CHECKBOX_HIT_MOUSE)` – 26 px with a
 * mouse, 44 px at touch. The views centre by flex layout (CardCheckbox, CardView); `cardCheckboxRect` states where that puts
 * the circle.
 */
export function cardCheckboxGeometry(density: Density, hitSize: number): CardCheckboxGeometry {
  const size = CARD_CHECKBOX_SIZE;
  const right = CARD_CHECKBOX_RIGHT;
  const hit = Math.max(hitSize, size);
  const { cardMinHeight, cardGap } = DENSITY[density];
  const overhang = clamp((hit - cardMinHeight) / 2, 0, cardGap / 2);
  return {
    visual: { right, size },
    // centred on the visual, never beyond the card's right edge, and the visual stays inside the box
    hit: { right: clamp(right + size / 2 - hit / 2, 0, right), width: hit, height: hit },
    overhang,
  };
}

/** A box in a card's outer coordinates: `top`/`right` from the outer top and right edges. */
export interface CardBox {
  top: number;
  right: number;
  width: number;
  height: number;
}

/** Where the flex layout puts the circle in a card of height `cardHeight` (outer, border included): the middle at the right. */
export function cardCheckboxRect(g: CardCheckboxGeometry, cardHeight: number): CardBox {
  return { top: (cardHeight - g.visual.size) / 2, right: g.visual.right, width: g.visual.size, height: g.visual.size };
}

/** How far beside the box a release may lie and still press it (React Native's press retention on iOS and Android, 20 px). */
export const PRESS_RETENTION_PX = 20;

/** A box in window coordinates (a DOM rect's edges). */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Does a release at (x, y) still press the box (r13-ab, P04-B6)? On it or within the retention around it – a press the pointer has
 * left is no press, as on iOS and Android. RN-Web leaves this to the browser's click, and the click lands on the box whenever an
 * ancestor's gesture (RNGH Web) captured the pointer there at the press – since r13-gk5 the calendar body's mouse swipe did, and a
 * drag from a block's checkbox down 120 px ticked it off.
 */
export function pressReleasedOn(box: ScreenBox, x: number, y: number, retention: number = PRESS_RETENTION_PX): boolean {
  return x >= box.left - retention && x <= box.right + retention && y >= box.top - retention && y <= box.bottom + retention;
}

/** Air left of the card checkbox's ring inside the box that clips its hit area: the ring's antialiased edge is never cut. */
export const CHECKBOX_CLIP_AIR = 2;

/**
 * Least width of the box that clips the card checkbox's hit area to the right part of the card (CardCheckbox: 45 % of the card,
 * the middle stays the card's own target): the ring and the air left of it always lie inside. On a narrow touch card (a 150-px
 * column, then with the 44-px grip) 45 % were 60 px and cut the left of the ring off – it read like a spinner (P11-B3).
 */
export function checkboxClipMinWidth(g: CardCheckboxGeometry): number {
  return g.visual.right + g.visual.size + CHECKBOX_CLIP_AIR;
}

/** Right padding of the card body (title and meta line): up to the checkbox plus the gap, without border and card padding. */
export function cardBodyReserve(): number {
  return CARD_CHECKBOX_RIGHT + CARD_CHECKBOX_SIZE + CHECKBOX_TEXT_GAP - CARD_BORDER - CARD_PAD_RIGHT;
}

/**
 * Width in which a card title wraps (Runde 11 D9): slot minus border and paddings on both sides, the body reserve for the
 * checkbox included. Board (canvas measurement) and card (rendered title) both use it – the one width (R14-L1), in every input
 * mode (r14-ks: no grip beside it in the mobile web any more).
 */
export function cardTextWidth(slotWidth: number): number {
  return slotWidth - 2 * CARD_BORDER - CARD_PAD_LEFT - CARD_PAD_RIGHT - cardBodyReserve();
}

interface SmallCheckboxGeometry {
  /** Visual: offset from the host's outer right edge; `top` from the outer top edge, `undefined` = centred vertically. */
  visual: { right: number; top: number | undefined; size: number };
  /** Hit area: `top`/`height` `undefined` = the full height of the host (one-row forms). */
  hit: { right: number; width: number; top: number | undefined; height: number | undefined };
  /**
   * false = shows the state only: its full hit area (44 px at touch) would reach over the block's middle, where a tap must
   * select the block (narrow blocks) – done is then toggled in the details.
   */
  interactive: boolean;
}

/**
 * Top of the circle in a tall calendar block: in the middle of its first title line (border + padding + half the line's rest),
 * like Google Calendar keeps the title at the top – in the middle of a four-hour block it would stand far from the title in
 * the empty (FS-E1). `titleLine` is the block title's line height (`LINE.block`, 16): normal 1 + 5 + 1 = 7, compact 6
 * (r12fs/fs7; before 6 for both, 1 px above the line in the normal block). The block's height does not change (W16).
 */
export function blockCheckboxTop(compact: boolean, titleLine: number): number {
  return BLOCK_BORDER + (compact ? BLOCK_PAD_Y_COMPACT : BLOCK_PAD_Y) + (titleLine - SMALL_CHECKBOX_SIZE) / 2;
}

/**
 * Calendar block: top right on the first title line in a tall block (where the title starts and the old tick sat), centred at
 * the end of the row in one-row forms (short timed block); in every input mode at the same place (r14-ks: no grip beside it).
 * `null` when the block is too narrow to keep a title beside it. `width` = block width (`undefined`: unknown, show). `hitSize`:
 * `controlSize(SMALL_CHECKBOX_HIT_MOUSE)`. `compact` = the block's compact padding (`blockCompact`), `titleLine` = `LINE.block`.
 */
export function blockCheckboxGeometry(o: { width: number | undefined; oneRow: boolean; hitSize: number; compact: boolean; titleLine: number }): SmallCheckboxGeometry | null {
  const size = SMALL_CHECKBOX_SIZE;
  const hit = Math.max(o.hitSize, size);
  if (o.width !== undefined && o.width < BLOCK_CHECKBOX_MIN_WIDTH) return null;
  const right = BLOCK_CHECKBOX_RIGHT;
  const hitRight = clamp(right + size / 2 - hit / 2, 0, right);
  // the block's middle stays the block's own target (select, open)
  const interactive = o.width === undefined || hitRight + hit <= o.width / 2;
  if (o.oneRow) return { visual: { right, top: undefined, size }, hit: { right: hitRight, width: hit, top: undefined, height: undefined }, interactive };
  const top = blockCheckboxTop(o.compact, o.titleLine);
  return {
    visual: { right, top, size },
    hit: { right: hitRight, width: hit, top: clamp(top + size / 2 - hit / 2, 0, top), height: hit },
    interactive,
  };
}

/**
 * Tray chip: at the end of the row, centred; the hit area spans the chip height (32 px with a mouse, 44 px at touch). The chip
 * is at least `chipMinWidth` wide so the hit area never covers its middle (a short title at touch).
 */
export function chipCheckboxGeometry(hitSize: number): SmallCheckboxGeometry {
  const size = SMALL_CHECKBOX_SIZE;
  const hit = Math.max(hitSize, size);
  const right = CHIP_CHECKBOX_RIGHT;
  return { visual: { right, top: undefined, size }, hit: { right: clamp(right + size / 2 - hit / 2, 0, right), width: hit, top: undefined, height: undefined }, interactive: true };
}

/** Minimum chip width: the hit area at the end and as much again in front of it (the chip's own tap). */
export function chipMinWidth(hitSize: number): number {
  return 2 * Math.max(hitSize, SMALL_CHECKBOX_SIZE);
}

/** Right padding of the chip text inside its 1-px border: up to the checkbox plus the gap. */
export function chipTextReserve(): number {
  return CHIP_CHECKBOX_RIGHT + SMALL_CHECKBOX_SIZE + CHECKBOX_TEXT_GAP - 1;
}

// ---------------------------------------------------------------------------------------------- corner dots (r14-gp, E35)

/** The dots (GripDots): 2 × 2 dots of 2 px with 2 px between – a 6 × 6-px box (the form before r14-ks, Robin V040). */
export const GRIP_DOTS_SIZE = 6;
/**
 * Their place in a corner: 6 px inside the border, so outer 7–13 px from the top (or the bottom) in every form, and from the right on
 * a card – as before r14-ks (with the checkbox at CARD_CHECKBOX_RIGHT 17: 4 px of air).
 */
export const GRIP_DOTS_INSET = 6;
/** Least air between the dots and any text or the checkbox (E35: „mindestens 2 px Abstand“). */
export const GRIP_DOTS_AIR = 2;
/** Opacity at the touch at rest (as natively before r14-ks): quiet, always there. */
export const GRIP_DOTS_TOUCH_OPACITY = 0.35;

/** The dots' box in a host's outer coordinates; they stand in its top right corner. */
export interface GripDotsRect extends CardBox {
  corner: 'top';
}

/**
 * Where the dots stand in a host (E35): the top right corner, or none (`null`). 6 px inside the border vertically; horizontally
 * `inset` inside the border (the board's card GRIP_DOTS_INSET: one line, never a place that moves from card to card, R14-GP-G2),
 * where it keeps GRIP_DOTS_AIR to the text and the checkbox. They stand beside the checkbox (right of its column, as on the card
 * before r14-ks), never on top of it – dots right above the ring read as part of it.
 * `textRight` = where the text's box ends from the host's outer right edge (its right padding plus the border: the box spans the
 * host's whole height – every line, the meta line, the signs in it); `check` = the drawn checkbox or calendar sign (outer
 * coordinates), `null` = none. The dots never reach the text, so they cost no width: the title wraps exactly as without them.
 * r14-gk (E41): the calendar's forms and their rows of signs (`rows`, blockSignRows) are gone – the board's card is the one host.
 * Sammelrunde Los 1.0.2-D (R14-GK-B1): with them the bottom corner, which only a block's circle at its top right needed.
 */
export function gripDotsPlace(o: { height: number; border: number; inset: number; textRight: number; check: CardBox | null }): GripDotsRect | null {
  const top = o.border + GRIP_DOTS_INSET;
  // inside the host's border box
  if (top + GRIP_DOTS_SIZE > o.height - o.border) return null;
  const rect: GripDotsRect = { top, right: o.border + o.inset, width: GRIP_DOTS_SIZE, height: GRIP_DOTS_SIZE, corner: 'top' };
  if (rect.right + rect.width > o.textRight - GRIP_DOTS_AIR) return null;
  if (o.check && o.check.right - (rect.right + rect.width) < GRIP_DOTS_AIR) return null;
  return rect;
}

/**
 * Board card and the week item of a routine (one place on the card, never per row): top right, outer 7–13 px – the text ends at
 * 43, the circle (or a routine's `Repeat` and today circle in its column) at 17. `height` = the card's height; the circle's middle
 * moves down with it, so the card's least height (DENSITY cardMinHeight) stands for every height.
 */
export function cardGripDots(height: number): GripDotsRect | null {
  const g = cardCheckboxGeometry('compact', CARD_CHECKBOX_SIZE);
  return gripDotsPlace({ height, border: CARD_BORDER, inset: GRIP_DOTS_INSET, textRight: CARD_BORDER + CARD_PAD_RIGHT + cardBodyReserve(), check: cardCheckboxRect(g, height) });
}

/**
 * Whether and how strongly the dots show (E35): with a mouse only while the pointer is over the element (0 → 1; the board's drag
 * ghost counts as hovered – the pointer is on it), at the touch always quiet (0.35, natively and in the mobile web alike), in the
 * phone's operation (`phone`: isPhoneLayout, below 768 px wide or 500 px high) none – `null`, not drawn at all. `input` is the drag
 * controllers' input mode (detectDragMode): 'mouse', 'touch' (native) or 'grip' (the mobile web, a touch as well). The board's
 * card and its ghost only (r14-gk, E41: the calendar draws none).
 */
export function gripDotsOpacity(o: { input: 'mouse' | 'touch' | 'grip'; phone: boolean; hovered: boolean }): number | null {
  if (o.phone) return null;
  if (o.input === 'mouse') return o.hovered ? 1 : 0;
  return GRIP_DOTS_TOUCH_OPACITY;
}
