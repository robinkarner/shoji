// Where the calendar's detail card stands (r13-u2, Auftrag runde13-oberflaeche U-E7; Robin N069 question 1: „eigenes detailmenü
// vl nach unten aufklappend (nicht seitlich rechts, wenn unmöglich dann einfach wie google) wo dann alles vollständig ist“):
// below the event, flush with its left edge (pushed into the area where the event stands near its right end); where the room below
// does not suffice it floats beside the event like Google Calendar's card – right, else left – moved vertically into the area;
// where that does not fit either, in the middle of the area. Width min(360, area − 2 × margin), height at most area − 2 × margin
// (the content scrolls inside). Pure TypeScript, deterministic; one coordinate system for all rectangles (the window).
// Nachbesserung r14-kl (R14-KL-G1, B3; Paket KL requirement 6 „scrollt nur, wenn darunter kein Platz ist“): every side is chosen by
// the WHOLE card – its sections „Wiederholen“ and „Aktionen“ and the reading title that comes back with the first press in it
// (`grow`) – and above the event in its column is a fourth place before the middle; the card scrolls only where it fits nowhere.

export interface CardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CardSide = 'below' | 'right' | 'left' | 'above' | 'center';

export interface CardPlacement {
  side: CardSide;
  x: number;
  y: number;
  width: number;
  /** Height the card takes: its content's, at most the area minus both margins. */
  height: number;
}

export interface CardPlacementInput {
  /** Rectangle of the event (block, all-day item, tray chip). */
  anchor: CardRect;
  /** The calendar's area without the details panel. */
  area: CardRect;
  /** Height of the card's content at the card's width. */
  contentHeight: number;
  /**
   * The side the open card took (r13-u2: its content changed – a note typed, „Erledigt“): it keeps that side and never jumps;
   * below it takes at most the room down to the margin (the content scrolls), beside it is moved vertically into the area.
   * R14-GF6-B2: a side beside the event is kept only where the card still lies wholly inside the area there (else chosen anew).
   */
  keep?: CardSide;
  /**
   * R14-GF6-B3 (N214-7 „wieso man … überhaupt scrollen muss“): the side is kept only where the whole content fits there – else the
   * card chooses anew (below, right, left, middle) instead of shrinking into a scrolling card (natively: the keyboard came).
   */
  keepWhole?: boolean;
  /**
   * Nachbesserung r14-kl (R14-KL-G1, G2): what the content will still gain without the card choosing anew – the reading title that
   * hides while the item's title is written in the block (the mouse's click) and comes back with the first press in the card. The
   * place is chosen for `contentHeight + grow`; the card then grows into it (above the event: upwards, its foot stays at the event).
   */
  grow?: number;
}

/** Widest card, margin to the area's edge and gap to the event (Auftrag U2, requirement 3). */
export const DETAIL_CARD = { maxWidth: 360, margin: 8, gap: 4 } as const;

/** The card's border (cardStyles.card), counted into its content's height natively. */
export const DETAIL_CARD_BORDER = 1;

/**
 * R14-GF6-G3: the band at the window's foot the card leaves free – the undo toast stands there (Toast: 24 px above the safe area,
 * 44 px high and its 1-px edges, measured 47; ToastCard); the card's own margin keeps it 8 px clear. Kept free always (not only
 * while a toast shows): the card never jumps when one comes or goes, and at the touch it clears the floating pair in the corner
 * too (20 + 56 = 76 < 72 + 8).
 */
export const DETAIL_CARD_FOOT = 24 + 48;

/**
 * R14-GF6-G4: the end grip's circle (12 px) on the time edge of a block whose title is open at the touch – the card below keeps this
 * far from the circle's centre (half the circle and 6 px of air, in the 4-px grid from the sheet: 12 px), so it stands free.
 */
export const END_DOT_CLEARANCE = 12;

/**
 * R14-GF6-G4: how far below an event's time edge the card stands while the touch's end grip shows there – clear of the circle
 * (END_DOT_CLEARANCE) and of the middle of the grip's 44-px target, which lies `targetCentre` px below the edge (the press there
 * must reach the grip, not the card), with 4 px of air.
 */
export function endGripClearance(targetCentre: number): number {
  return Math.max(END_DOT_CLEARANCE, Math.ceil(targetCentre) + 4);
}

/**
 * r14-gf6 (Auftrag runde14-1.0.1 GF6 requirement 4): the area without what the on-screen keyboard covers from below – the card is
 * placed where it can be seen while a title or the note is written (natively: the window's height and the keyboard's). R14-GF6-G3:
 * `keyboard` is any band covered from below (the keyboard, or the toast's foot band where it is taller).
 */
export function areaAboveKeyboard(area: CardRect, windowHeight: number, keyboard: number): CardRect {
  if (!(keyboard > 0)) return area;
  return { ...area, height: Math.max(0, Math.min(area.height, windowHeight - keyboard - area.y)) };
}

/**
 * r14-gf6 (N214-7 „wieso man in so einer nicht befüllten Kalendereintrag überhaupt scrollen muss“, Robin's picture 6): the card's
 * content height natively – its head's frame and its body's content (the scroll view's content size) with the border; never the
 * card's own frame, which the last max height clamps (it could only shrink: a new item's card measured while its sheet hid the
 * title row, then had to scroll with room below).
 */
export function nativeCardContentHeight(head: number, body: number): number {
  return head + body + 2 * DETAIL_CARD_BORDER;
}

/** Width of the card in an area this wide. */
export function detailCardWidth(areaWidth: number): number {
  return Math.max(0, Math.min(DETAIL_CARD.maxWidth, areaWidth - 2 * DETAIL_CARD.margin));
}

/** Highest the card may be in an area this tall (the content scrolls beyond). */
export function detailCardMaxHeight(areaHeight: number): number {
  return Math.max(0, areaHeight - 2 * DETAIL_CARD.margin);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * r13-kd3 (Auftrag runde13-los-m KD3, requirement 6): what the card stands at – the event's rectangle, with the sheet of its open
 * title (r13-k1: it grows below the block, over what follows) as one rectangle; without a sheet the event alone.
 */
export function anchorWithSheet(event: CardRect, sheet?: CardRect | null, endClearance = 0): CardRect {
  const r =
    !sheet || !(sheet.width > 0) || !(sheet.height > 0)
      ? event
      : (() => {
          const x = Math.min(event.x, sheet.x);
          const y = Math.min(event.y, sheet.y);
          return { x, y, width: Math.max(event.x + event.width, sheet.x + sheet.width) - x, height: Math.max(event.y + event.height, sheet.y + sheet.height) - y };
        })();
  if (!(endClearance > 0)) return r;
  // R14-GF6-G4: the touch's end grip sits on the event's time edge (its bottom) – the card below keeps `endClearance` from it
  // (endGripClearance); a sheet reaching further down keeps its own 4-px gap
  const free = event.y + event.height + endClearance - DETAIL_CARD.gap;
  return r.y + r.height >= free ? r : { ...r, height: free - r.y };
}

/** The sheet's place beside its block: `left` from the block's left edge (≤ 0), `width` ≥ the block's. */
export interface SheetSpread {
  left: number;
  width: number;
}

/** Distance the sheet keeps from the day's edges. */
const SHEET_EDGE = 2;

// Sammelrunde Los 1.0.1 (R14-GF6-B7): `sheetSpread` (r13-kd3, the open title's sheet reaching out over the neighbouring days) is
// gone – since R14-GF6-G1/B1 a day too narrow writes the title in the card's head or the details (titleWritePlace), never over
// the neighbours; the way stood dead in the code.

export interface SheetInDayInput {
  /** The block's width and the width its title wraps in beside borders, padding, checkbox and grip. */
  width: number;
  textWidth: number;
  /** The width the title should have while it is written. */
  minText: number;
  /** Below this the day cannot hold a readable title (most words would break): `fits` is false. */
  floor: number;
  /** Room in the block's own day left and right of it (to the day's edges). */
  roomLeft: number;
  roomRight: number;
  /** What the text gains where the checkbox leaves the sheet (0: no checkbox, or nothing to gain). */
  checkReserve?: number;
}

export interface SheetInDay extends SheetSpread {
  /** The checkbox leaves the sheet while the title is written – its reserve went to the text. */
  freeCheck: boolean;
  /** The width the title wraps in on that sheet (inside the day). */
  text: number;
  /** The title wraps in at least `floor` inside the day; false: the day is too narrow (titleWritePlace: the card or the panel). */
  fits: boolean;
}

/**
 * r14-gf6 (Robin N214-5 „die neue Aufgabe ist komplett verpackt irgendwie im Vortag“, his pictures 1 and 7: on his iPad across the
 * sheet of a new item reached 33 pt into the day before, though the day held 131 pt for its title): the sheet of the open title
 * stays in the block's OWN day. It takes the free room of the day beside the block (the hour grid's lanes; right first, what the
 * right cannot hold the left gives) until the title has `minText`; where that is not enough, the checkbox leaves the sheet while the
 * title is written (`freeCheck`, „Erledigt“ stays in the card). `fits` says whether the title then has at least `floor`;
 * R14-GF6-G1/B1: where it does not, the title is not written in the day at all (titleWritePlace).
 */
export function sheetInDay({ width, textWidth, minText, floor, roomLeft, roomRight, checkReserve = 0 }: SheetInDayInput): SheetInDay {
  const reach = (text: number) => {
    const want = Math.max(0, minText - text);
    const right = Math.min(want, Math.max(0, roomRight - SHEET_EDGE));
    const left = Math.min(want - right, Math.max(0, roomLeft - SHEET_EDGE));
    return { left: left > 0 ? -left : 0, width: width + left + right, text: text + left + right };
  };
  const kept = reach(textWidth);
  if (kept.text >= minText || !(checkReserve > 0)) return { left: kept.left, width: kept.width, freeCheck: false, text: kept.text, fits: kept.text >= floor };
  const freed = reach(textWidth + checkReserve);
  return { left: freed.left, width: freed.width, freeCheck: true, text: freed.text, fits: freed.text >= floor };
}

/** Where an open title is written (titleWritePlace). */
export type TitleWritePlace = 'block' | 'card' | 'panel';

export interface TitleWritePlaceInput {
  /** The title's sheet in its own day (sheetInDay; null: no room known – the mouse, a neighbouring page). */
  inDay: Pick<SheetInDay, 'fits' | 'text'> | null;
  /** The widest word of the title as the field draws it (px) – it must fit a line whole. */
  widestWord: number;
  /** The detail card shows the item (from 768 px, the panel closed); otherwise the details do (the open panel, below 768 px the page). */
  card: boolean;
}

/**
 * R14-GF6-G1, G2, B1 (Robin N214-5 „die neue Aufgabe ist komplett verpackt irgendwie im Vortag“, N218 „Bitte da von Haus aus robust
 * arbeiten“): where the title of an item opened at the touch is written. In its block, where its own day gives the field the
 * readability floor (`inDay.fits`, 120 px: GEMEINSAM „Lesbarkeit und Touch“) and every word of the title a line of its own – never
 * over the day before, never a word broken without a hyphen (a text field draws no syllable breaks). Else in the card's head, which
 * stands right below it (as Apple's calendar on the iPad), or in the details' title – the open panel, below 768 px the details page
 * (the phone writes there, as a new item on the phone does); the block stays a marked block in its column. Decided when the title
 * opens: what is typed then never moves the field. (Until R14-GF6-B7 a fourth way `spread` let the sheet reach over the neighbours
 * „on the phone“ – titleHostsNow never left it: the page is the details there.)
 */
export function titleWritePlace({ inDay, widestWord, card }: TitleWritePlaceInput): TitleWritePlace {
  if (!inDay || (inDay.fits && widestWord <= inDay.text)) return 'block';
  return card ? 'card' : 'panel';
}

/** The part of `a` inside `b` (null: none). */
function intersect(a: CardRect, b: CardRect): CardRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const btm = Math.min(a.y + a.height, b.y + b.height);
  return r > x && btm > y ? { x, y, width: r - x, height: btm - y } : null;
}

/**
 * Below, beside (right, left), above or in the middle – the first where the whole card fits into the area (R14-KL-G1: with its
 * sections and the title still to come, `grow`). `height` is the card's cap there (its whole height; where it fits nowhere, the
 * area's – the content scrolls only then). Above the event its foot stands at the event: `y` and the cap are for the content it
 * has now, so it grows upwards when the title comes back (the kept side, the next call).
 */
export function detailCardPlacement({ anchor, area, contentHeight, keep, keepWhole = false, grow = 0 }: CardPlacementInput): CardPlacement {
  const { margin, gap } = DETAIL_CARD;
  const width = detailCardWidth(area.width);
  const cap = detailCardMaxHeight(area.height);
  const now = Math.min(Math.max(0, contentHeight), cap);
  // the whole card: what it shows now and what it will still show without choosing anew
  const height = Math.min(Math.max(0, contentHeight) + Math.max(0, grow), cap);
  const left = area.x + margin;
  const right = area.x + area.width - margin;
  const top = area.y + margin;
  const bottom = area.y + area.height - margin;
  const center = {
    side: 'center' as const,
    x: area.x + (area.width - width) / 2,
    y: area.y + (area.height - height) / 2,
    width,
    height,
  };
  // what of the event can be seen (a block cut by the scroll edge counts with its visible part)
  const seen = intersect(anchor, area);
  if (!seen) return center;
  const columnX = clamp(seen.x, left, right - width);
  const belowY = seen.y + seen.height + gap;
  const below = (h: number) => ({ side: 'below' as const, x: columnX, y: belowY, width, height: h });
  // R14-KL-G1 (the 768-px window, the iPad's day view: the middle covered other events while the column above was free): above the
  // event in its column, the foot `gap` above it; its cap is what it shows now – the title coming back places it anew, upwards
  const foot = Math.min(seen.y - gap, bottom);
  const above = { side: 'above' as const, x: columnX, y: foot - now, width, height: now };
  const aboveFits = foot - height >= top;
  const sideY = clamp(seen.y, top, bottom - height);
  if (keep === 'below' && belowY < bottom && (!keepWhole || belowY + height <= bottom)) return below(Math.min(height, bottom - belowY));
  if (keep === 'right' || keep === 'left') {
    const x = keep === 'right' ? seen.x + seen.width + gap : seen.x - gap - width;
    // R14-GF6-B2: only where the card lies wholly in the area on that side (another item's side never carries over)
    if (x >= left - 0.5 && x + width <= right + 0.5) return { side: keep, x, y: sideY, width, height };
  }
  if (keep === 'above' && aboveFits) return above;
  if (keep === 'center') return center;
  if (belowY + height <= bottom) return below(height);
  const rightX = seen.x + seen.width + gap;
  if (rightX + width <= right) return { side: 'right', x: rightX, y: sideY, width, height };
  const leftX = seen.x - gap - width;
  if (leftX >= left) return { side: 'left', x: leftX, y: sideY, width, height };
  if (aboveFits) return above;
  return center;
}
