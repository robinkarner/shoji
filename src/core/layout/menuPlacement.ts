// Lage eines Menüs im Fenster (Runde 11, KAL-08): das Element-Menü öffnet am Zeiger (Rechtsklick am Kasterl) oder unter einem
// Knopf (Details „⋯“). Am Zeiger steht es rechts unter dem Punkt, ragt es unten hinaus, darüber. Unter einem Knopf steht es
// rechtsbündig mit ihm; passt es unten nicht, steht es darüber; passt beides nicht, so tief wie möglich – immer im Bildschirm,
// nie über den Rand. Reines TypeScript, deterministisch.
// r14-mf (E24): a menu of a button on an element (the pinboard card's „⋯“) or of holding it at the touch stands under, over or
// beside the element, never on it (placeMenuAtElement, placeMenuInRoom with `element`); in its room (ElementRoom) under the head
// bar and, where it fits, above the page's bottom bars – its submenus keep the head bar free too (placeSubmenu `roomTop`).

/** Abstand des Menüs zum Fensterrand. */
export const MENU_EDGE = 8;
/** Abstand zwischen Knopf und Menü. */
export const MENU_GAP = 4;

interface MenuSize {
  width: number;
  height: number;
}

/** Rechteck im Fenster (wie getBoundingClientRect bzw. measureInWindow). */
export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MenuSpot {
  left: number;
  top: number;
  /**
   * Wo das Menü gelandet ist: unter bzw. über dem Anker, oder an den unteren Rand geklemmt (passt weder darunter noch darüber).
   * 'over': it fits neither below nor above and lies over its button with the chosen row on the button's middle (`focus`).
   * 'left' / 'right': beside its element (placeMenuAtElement, r14-mf).
   */
  side: 'below' | 'above' | 'clamped' | 'over' | 'left' | 'right';
}

/** A row of a menu, measured from the menu's top edge (the chosen row of a list menu – the item's own week). */
export interface MenuFocusRow {
  top: number;
  height: number;
}

/** Linke Kante im Fenster: so weit wie möglich am Wunsch, aber nicht über den rechten oder linken Rand. */
export function clampLeft(left: number, width: number, viewportWidth: number, edge: number): number {
  return Math.max(edge, Math.min(left, viewportWidth - width - edge));
}

/**
 * Oberkante, falls weder darunter noch darüber Platz ist: so tief wie möglich, oben nie über den Rand. A menu that fits the
 * window only without both edges (the account menu on a phone held sideways, 383 of 390 px: R13-K4-B1) shares the room that is
 * left above and below instead of sticking out at the bottom; one taller than the window keeps the top edge as before.
 */
function clampTop(height: number, viewportHeight: number, edge: number): number {
  const room = viewportHeight - height;
  if (room >= 2 * edge) return room - edge;
  return room >= 0 ? room / 2 : edge;
}

/**
 * Menü am Zeiger (Rechtsklick): oben links am Punkt; ragt es unten aus dem Fenster, endet es am Punkt (steht darüber); ist auch
 * dort kein Platz, so tief wie möglich. Waagrecht an die Ränder geklemmt.
 */
export function placeMenuAtPoint(point: { x: number; y: number }, menu: MenuSize, viewport: MenuSize, edge: number = MENU_EDGE): MenuSpot {
  const left = clampLeft(point.x, menu.width, viewport.width, edge);
  if (point.y + menu.height + edge <= viewport.height) return { left, top: Math.max(edge, point.y), side: 'below' };
  const above = point.y - menu.height;
  if (above >= edge) return { left, top: above, side: 'above' };
  return { left, top: clampTop(menu.height, viewport.height, edge), side: 'clamped' };
}

/**
 * Which edge of its button a menu under it shares: 'end' (the right one – the menu grows to the left, the button sits mostly at a
 * row's right end) or 'start' (Nachbesserung r14-dz, R14-DZ-G5: a choice in a row of the details' form, „45 min ˅“ – its list
 * starts at the choice's left edge and grows to the right, as a pop-up button's list; it never reaches over the names left of it).
 */
export type MenuAlign = 'end' | 'start';

/** The menu's left edge at its button by `align`, kept in the window. */
function anchorLeft(anchor: AnchorRect, width: number, viewportWidth: number, edge: number, align: MenuAlign): number {
  return clampLeft(align === 'start' ? anchor.x : anchor.x + anchor.width - width, width, viewportWidth, edge);
}

/**
 * Menü unter einem Knopf: rechtsbündig mit dem Knopf (das Menü wächst nach links, der Knopf sitzt meist am rechten Rand einer
 * Zeile), mit `align` 'start' linksbündig, `gap` darunter. Passt es unten nicht, steht es `gap` über dem Knopf; passt beides nicht, so tief wie möglich.
 * With `focus` (FS8-DETAILS-LEISTE-B3: a list with a chosen row, the week list of the details' stepper) a menu that fits neither
 * below nor above lies over its button like a pop-up button's list: the chosen row on the button's vertical middle, the whole
 * menu kept in the window – instead of clamped to the bottom with the chosen row far from the finger.
 */
export function placeMenuAtAnchor(anchor: AnchorRect, menu: MenuSize, viewport: MenuSize, gap: number = MENU_GAP, edge: number = MENU_EDGE, focus?: MenuFocusRow, align: MenuAlign = 'end'): MenuSpot {
  const left = anchorLeft(anchor, menu.width, viewport.width, edge, align);
  const below = anchor.y + anchor.height + gap;
  if (below + menu.height + edge <= viewport.height) return { left, top: below, side: 'below' };
  const above = anchor.y - gap - menu.height;
  if (above >= edge) return { left, top: above, side: 'above' };
  const lowest = clampTop(menu.height, viewport.height, edge);
  if (focus) {
    const centred = anchor.y + anchor.height / 2 - (focus.top + focus.height / 2);
    return { left, top: Math.max(Math.min(edge, lowest), Math.min(centred, lowest)), side: 'over' };
  }
  return { left, top: lowest, side: 'clamped' };
}

/** Where a menu at an element stands (placeMenuAtElement): under, over, left or right of it, or clamped into the window. */
export type ElementSide = 'below' | 'above' | 'left' | 'right' | 'clamped';

/**
 * r14-mf Nachbesserung (R14-MF-G1, R14-MF-G2, R14-MF-B1; Robin N222 „nicht robust in jedem Format“): the room of a menu at an
 * element, window px. `top`: the content's top – the head bar's bottom edge; the menu keeps `edge` below it, so the bar stays free
 * in every width. `free`: the top of the bars at the content's bottom (the pinboard's tools island) – a menu that fits above them
 * stays above them, one that does not reaches down to the window's bottom edge.
 */
export interface ElementRoom {
  top: number;
  free: number;
}

/** The room of a menu at an element over the area `area` (window px) whose bottom bars reach `reach` px up from its bottom edge. */
export function menuRoomOf(area: AnchorRect, reach: number): ElementRoom {
  return { top: area.y, free: area.y + area.height - Math.max(0, reach) };
}

/** A place at the element where the menu fits whole between `lo` (its highest top) and `hi` (its lowest bottom), else null. */
function wholeAtElement(element: AnchorRect, menu: MenuSize, width: number, lo: number, hi: number, gap: number, edge: number): { left: number; top: number; side: ElementSide } | null {
  const flush = clampLeft(element.x + element.width - menu.width, menu.width, width, edge);
  // an element wholly under the head bar is not seen: the menu may stand at the room's top then
  const below = Math.max(lo, element.y + element.height + gap);
  if (below + menu.height <= hi) return { left: flush, top: below, side: 'below' };
  if (menu.height > hi - lo) return null;
  const above = element.y - gap - menu.height;
  // over it; an element reaching under the room's bottom (the tools island, the window's edge): the menu ends at that bottom
  if (above >= lo) return { left: flush, top: Math.min(above, hi - menu.height), side: 'above' };
  const roomLeft = element.x - gap - edge;
  const roomRight = width - edge - (element.x + element.width + gap);
  if (Math.max(roomLeft, roomRight) < menu.width) return null;
  // R14-MF-G2 (the mock-up): centred on the element's part in the room – a tall menu centred on a card high on the page no longer
  // rises into the head bar, the room keeps it below it
  const seenTop = Math.max(lo, element.y);
  const seenBottom = Math.min(hi, element.y + element.height);
  const middle = seenBottom > seenTop ? (seenTop + seenBottom) / 2 : element.y + element.height / 2;
  const top = Math.max(lo, Math.min(middle - menu.height / 2, hi - menu.height));
  return roomLeft >= roomRight ? { left: element.x - gap - menu.width, top, side: 'left' } : { left: element.x + element.width + gap, top, side: 'right' };
}

/**
 * r14-mf (E24, Auftrag runde14-1.0.2-teil-c Paket MF; Robin N222 „nicht robust in jedem Format“): a menu opened at an element – by a
 * button on it (the pinboard card's „⋯“) or by holding it at the touch (Paket MT) – stands first under the element (`gap` below
 * it), else over it, else beside it on the side with more room, never on it. Under and over: its right edge flush with the
 * element's (where the „⋯“ sits), kept in the window; beside: centred on the element (the mock-up, R14-MF-G2), kept in the room.
 * With `room` (Nachbesserung, R14-MF-G1/-B1) the head bar stays free – the menu keeps `edge` below `room.top` – and the order is
 * tried first in the room above the bottom bars (`room.free`), then down to the window's bottom edge. Only where none of them holds
 * it whole is it clamped (at least `edge` from every edge of the room) – on the side of the element with more room above or below,
 * so it covers as little of it as it can. A right click keeps placeMenuAtPoint, a button in the details or a bar placeMenuAtAnchor.
 */
export function placeMenuAtElement(element: AnchorRect, menu: MenuSize, viewport: MenuSize, gap: number = MENU_GAP, edge: number = MENU_EDGE, room?: ElementRoom): { left: number; top: number; side: ElementSide } {
  const roomTop = Math.max(0, Math.min(room?.top ?? 0, viewport.height));
  const lo = roomTop + edge;
  const floors = room && room.free < viewport.height ? [room.free, viewport.height] : [viewport.height];
  for (const floor of floors) {
    const spot = wholeAtElement(element, menu, viewport.width, lo, floor - edge, gap, edge);
    if (spot) return spot;
  }
  const flush = clampLeft(element.x + element.width - menu.width, menu.width, viewport.width, edge);
  const lowest = viewport.height - edge - menu.height;
  const roomBelow = viewport.height - edge - (element.y + element.height + gap);
  const roomAbove = element.y - gap - lo;
  // more room above the element: as high as it goes, else as low as it goes – it reaches as little into the element as it can
  return { left: flush, top: roomBelow < roomAbove && lowest >= lo ? lo : roomTop + clampTop(menu.height, viewport.height - roomTop, edge), side: 'clamped' };
}

/**
 * r14-mf: the element a menu must not cover – the element grown by `ring` on every side (the pinboard card's ring of choice) and
 * the button that opened it (the card's „⋯“ stands above its corner): the smallest rectangle that holds both.
 */
export function elementWithButton(element: AnchorRect, button: AnchorRect, ring = 0): AnchorRect {
  const x = Math.min(element.x - ring, button.x);
  const y = Math.min(element.y - ring, button.y);
  const right = Math.max(element.x + element.width + ring, button.x + button.width);
  const bottom = Math.max(element.y + element.height + ring, button.y + button.height);
  return { x, y, width: right - x, height: bottom - y };
}

/** The safe area on each side of the window (notch, home indicator; react-native-safe-area-context), px. */
export interface SafeSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_SAFE: SafeSides = { top: 0, right: 0, bottom: 0, left: 0 };

/** Least room below a bar's button that keeps a menu there (`below`): three touch rows. */
export const MENU_BELOW_MIN = 3 * 44;

/** Where a menu stands and how high it is: its own height, or the room it got (its rows then scroll inside it). */
export interface MenuInRoom extends MenuSpot {
  height: number;
}

/** r14-kw: a menu's rows, measured from its top edge, and its frame below the last one (border and padding), px. */
export interface MenuRows {
  rows: readonly MenuFocusRow[];
  foot: number;
}

/** How much of the last row in sight a cut menu shows (r14-kw: 40 to 60 % of it). */
export const MENU_CUT_SHOWN = { least: 0.4, most: 0.6 } as const;

/**
 * r14-kw (R14-MF-B3, Auftrag runde14-1.1-marke-1 Paket KW requirement 4): the height of a menu that only gets `room` px – it ends in the
 * middle of a row, so it shows that it goes on (its rows scroll). The largest such height within the room: R14-KW-B4 – any share of
 * the last row from 40 to 60 %, not exactly half (a row that missed half by a few px cost almost a whole row); a menu whose first
 * row does not fit at 40 % keeps the room.
 */
export function cutMenuHeight(room: number, { rows, foot }: MenuRows): number {
  let height: number | undefined;
  for (const r of rows) {
    const least = r.top + r.height * MENU_CUT_SHOWN.least + foot;
    const h = Math.min(room, r.top + r.height * MENU_CUT_SHOWN.most + foot);
    if (h >= least && (height === undefined || h > height)) height = h;
  }
  return height ?? room;
}

/**
 * r14-fo (R14-FO-G2; Anf. 5 „keine Bedienfläche unter Kerbe oder Home-Strich“, G4): a menu placed in the room the window leaves
 * inside its safe area – at 844 × 390 the notch takes 47 px left and right and the home indicator 21 px below; with no safe area
 * (the desktop, the iPad) every place is the one of placeMenuAtPoint / placeMenuAtAnchor. A menu higher than that room (the menu
 * „Ansicht“ of the calendar across, 394 px) is cut to it and its rows scroll – before, it began at the top edge, covered its own
 * button and its last row lay under the bottom edge. `below` (the menus of the bar): the menu stays under its button and gets the
 * room down to the bottom edge when it does not fit there whole – as long as that room holds MENU_BELOW_MIN.
 * r14-kw: with its `rows` a cut menu ends in the middle of a row (cutMenuHeight); above its element it keeps its foot at it.
 */
export function placeMenuInRoom(
  anchor: { point: { x: number; y: number } } | { button: AnchorRect; gap?: number; below?: boolean; align?: MenuAlign } | { element: AnchorRect; gap?: number; room?: ElementRoom },
  menu: MenuSize,
  viewport: MenuSize,
  o: { edge?: number; focus?: MenuFocusRow; safe?: SafeSides; whole?: boolean; rows?: MenuRows } = {},
): MenuInRoom {
  const edge = o.edge ?? MENU_EDGE;
  const safe = o.safe ?? NO_SAFE;
  const room = { width: Math.max(0, viewport.width - safe.left - safe.right), height: Math.max(0, viewport.height - safe.top - safe.bottom) };
  const out = (spot: MenuSpot, given: number): MenuInRoom => {
    const height = o.rows && given < menu.height ? cutMenuHeight(given, o.rows) : given;
    const top = spot.side === 'above' ? spot.top + given - height : spot.top;
    return { left: spot.left + safe.left, top: top + safe.top, side: spot.side, height };
  };
  const tallest = Math.max(0, room.height - 2 * edge);
  if ('element' in anchor) {
    const area = anchor.room && { top: Math.max(0, anchor.room.top - safe.top), free: anchor.room.free - safe.top };
    return placeAtElementInRoom({ ...anchor.element, x: anchor.element.x - safe.left, y: anchor.element.y - safe.top }, anchor.gap ?? MENU_GAP, menu, room, edge, out, area, o.whole);
  }
  if ('point' in anchor) {
    const point = { x: anchor.point.x - safe.left, y: anchor.point.y - safe.top };
    if (menu.height > room.height) return out({ left: clampLeft(point.x, menu.width, room.width, edge), top: edge, side: 'clamped' }, tallest);
    return out(placeMenuAtPoint(point, menu, room, edge), menu.height);
  }
  const button = { ...anchor.button, x: anchor.button.x - safe.left, y: anchor.button.y - safe.top };
  const gap = anchor.gap ?? MENU_GAP;
  const below = button.y + button.height + gap;
  const roomBelow = room.height - edge - below;
  const align = anchor.align ?? 'end';
  const left = anchorLeft(button, menu.width, room.width, edge, align);
  if (anchor.below && menu.height > roomBelow && roomBelow >= MENU_BELOW_MIN) return out({ left, top: below, side: 'below' }, roomBelow);
  if (menu.height > room.height) return out({ left, top: edge, side: 'clamped' }, tallest);
  return out(placeMenuAtAnchor(button, menu, room, gap, edge, o.focus, align), menu.height);
}

/**
 * r14-mf (E24 „nie auf dem Element“; requirement 3 „die gewählte Karte bleibt sichtbar“): a menu at an element in the room of the
 * safe area. Where it fits whole: placeMenuAtElement. Where it fits nowhere whole (taller than the room beside or around the element,
 * a long card menu at the touch), it is cut and its rows scroll instead of lying on the element: beside it on the side with room for
 * its width (the window's height less both edges), else in the larger room under or over it, as long as that room holds
 * MENU_BELOW_MIN (three touch rows). Only below that it is clamped. With `area` (R14-MF-G1) the room begins under the head bar: a
 * cut menu reaches from `area.top` + `edge` down to the window's bottom edge, the bar stays free.
 * `whole` (Sammelrunde Los 1.0.2-D, R14-MA1-G3: the phone, where no menu fits beside its element): a menu the room could hold is
 * never cut – it moves up from under its element until it is whole, over the element where it must (its head names the element).
 */
function placeAtElementInRoom(element: AnchorRect, gap: number, menu: MenuSize, room: MenuSize, edge: number, out: (spot: MenuSpot, height: number) => MenuInRoom, area?: ElementRoom, whole = false): MenuInRoom {
  const spot = placeMenuAtElement(element, menu, room, gap, edge, area);
  if (spot.side !== 'clamped') return out(spot, menu.height);
  const lo = Math.max(0, Math.min(area?.top ?? 0, room.height)) + edge;
  const tallest = Math.max(0, room.height - edge - lo);
  if (whole && menu.height <= tallest) {
    // above the bottom bars where it fits there, else down to the window's bottom edge
    const floor = area && menu.height <= Math.min(area.free, room.height) - edge - lo ? Math.min(area.free, room.height) : room.height;
    const under = element.y + element.height + gap;
    return out({ left: spot.left, top: Math.max(lo, Math.min(under, floor - edge - menu.height)), side: 'clamped' }, menu.height);
  }
  // Sammelrunde Los 1.0.2-C (R14-MF-B3): a cut menu ends `edge` above the bottom bars (the tools island) as long as that leaves it
  // MENU_BELOW_MIN – it scrolls anyway, a row less keeps the tools whole; else at the window's bottom edge as before
  const free = area ? Math.min(area.free, room.height) : room.height;
  const endFrom = (top: number) => (free - edge - top >= MENU_BELOW_MIN ? free - edge : room.height - edge);
  const roomLeft = element.x - gap - edge;
  const roomRight = room.width - edge - (element.x + element.width + gap);
  if (menu.height > tallest && Math.max(roomLeft, roomRight) >= menu.width) {
    const height = Math.max(0, endFrom(lo) - lo);
    return out(roomLeft >= roomRight ? { left: element.x - gap - menu.width, top: lo, side: 'left' } : { left: element.x + element.width + gap, top: lo, side: 'right' }, height);
  }
  const below = Math.max(lo, element.y + element.height + gap);
  const roomBelow = endFrom(below) - below;
  const roomAbove = element.y - gap - lo;
  if (Math.max(roomBelow, roomAbove) >= MENU_BELOW_MIN) {
    return roomBelow >= roomAbove ? out({ left: spot.left, top: below, side: 'below' }, roomBelow) : out({ left: spot.left, top: lo, side: 'above' }, roomAbove);
  }
  if (menu.height > room.height - (lo - edge)) return out({ left: spot.left, top: lo, side: 'clamped' }, tallest);
  return out(spot, menu.height);
}

/**
 * r14-fo (R14-FO-B1; Anf. 5): a sheet of the phone (the date, a time range, a column's parts) across the window's width less
 * `inset` on each side – inside the safe area: at 844 × 390 the notch takes 47 px left and right, so the sheet begins at 55 px;
 * upright the sides are 0 and the sheet is the one of before.
 */
export function sheetSpan(viewportWidth: number, inset: number, safe: Pick<SafeSides, 'left' | 'right'> = NO_SAFE): { left: number; width: number } {
  const left = inset + safe.left;
  return { left, width: Math.max(0, viewportWidth - left - inset - safe.right) };
}

/** How far a submenu overlaps its menu (it reads as attached to the row, not as a second menu). */
export const SUBMENU_OVERLAP = 4;

/**
 * Sammelrunde Los 1.0.1 (R14-GF17-G1; Robin N222 „nicht robust in jedem Format“): the width of a submenu whose rows need `need` px
 * to stand whole – at least `min` (the menus' 288), at most `max` and never wider than the free room on the wider side of its menu
 * (the row `row`, the menu's left edge `menuLeft`): it grows into room that is there and covers no more of its menu than before;
 * only beyond that a name ends in „…“.
 */
export function submenuWidthFor(need: number, row: AnchorRect, menuLeft: number, viewportWidth: number, o: { min: number; max: number; inset: number; edge?: number }): number {
  if (need <= o.min) return o.min;
  const edge = o.edge ?? MENU_EDGE;
  const freeRight = viewportWidth - edge - (row.x + row.width - SUBMENU_OVERLAP + o.inset);
  const freeLeft = menuLeft + SUBMENU_OVERLAP - edge;
  return Math.round(Math.max(o.min, Math.min(need, o.max, Math.max(freeRight, freeLeft))));
}

/**
 * Submenu of a menu row (r12c/p15a, ContextMenu; „Verschieben nach …“ in Paket 18): beside the row on the right, its first row
 * level with the parent row (`inset` = the menu's own padding above its first row). No room on the right: on the left of the
 * menu (`menuLeft`). Vertically like a menu at a point: below, else ending at the row, else as low as possible.
 * Nested submenus (r12c/p18) continue in the direction of their parent: `preferLeft` (the parent stands on the left of its menu)
 * tries the left first, so a cascade runs to one side instead of jumping back over the menus it came from.
 * Room on neither side and `menuTop` given (P18-B4, the phone): `inPlace` – the submenu stands where its menu stands.
 * r14-mf (E24, requirement 4 (b) „bei 820t klappt nichts abwechselnd links und rechts auf“): with `stayOnSide` (a nested submenu of
 * a menu at an element) a submenu without room on its parent's side stands in its menu's place too, instead of turning back over
 * the menu it came from.
 */
export function placeSubmenu(
  row: AnchorRect,
  menuLeft: number,
  sub: MenuSize,
  viewport: MenuSize,
  inset: number,
  edge: number = MENU_EDGE,
  preferLeft = false,
  menuTop?: number,
  stayOnSide = false,
  roomTop = 0,
): MenuSpot & { flipped: boolean; inPlace: boolean } {
  const right = row.x + row.width - SUBMENU_OVERLAP + inset;
  const rightFits = right + sub.width + edge <= viewport.width;
  const leftFits = menuLeft - sub.width + SUBMENU_OVERLAP >= edge;
  const turnsBack = stayOnSide && !(preferLeft ? leftFits : rightFits);
  // r14-mf Nachbesserung (R14-MF-G1): `roomTop` – the submenus of a menu at an element keep the head bar free as their menu does
  // (`edge` below it); 0 = the window's top as before
  const lo = roomTop + edge;
  const lowest = (h: number) => roomTop + clampTop(h, viewport.height - roomTop, edge);
  // P18-B4: room on neither side (a phone) – with the menu's top known the submenu takes the menu's own place (its left and
  // top) instead of covering a part of it; the host hides the menu behind it and gives the submenu a row back
  if (menuTop !== undefined && ((!rightFits && !leftFits) || turnsBack)) {
    const left = clampLeft(menuLeft, sub.width, viewport.width, edge);
    if (menuTop + sub.height + edge <= viewport.height) return { left, top: Math.max(lo, menuTop), side: 'below', flipped: preferLeft, inPlace: true };
    return { left, top: lowest(sub.height), side: 'clamped', flipped: preferLeft, inPlace: true };
  }
  const flipped = preferLeft ? leftFits || !rightFits : !rightFits;
  const left = clampLeft(flipped ? menuLeft - sub.width + SUBMENU_OVERLAP : right, sub.width, viewport.width, edge);
  const top = row.y - inset;
  if (top + sub.height + edge <= viewport.height) return { left, top: Math.max(lo, top), side: 'below', flipped, inPlace: false };
  const above = row.y + row.height + inset - sub.height;
  if (above >= lo) return { left, top: above, side: 'above', flipped, inPlace: false };
  return { left, top: lowest(sub.height), side: 'clamped', flipped, inPlace: false };
}
